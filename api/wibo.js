import crypto from "node:crypto";

const SHEETS_API_BASE = "https://sheets.googleapis.com/v4/spreadsheets";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets";

const SESSION_COOKIE = "wibo_session";
const SESSION_MAX_AGE = 60 * 60 * 24 * 90; // 90 days

// Fixed WIBOPERFORMANCE grid geometry
const DAY_START_ROW = 17;
const DAY_STRIDE = 56;
const MAX_DAYS = 5;
const SLOTS_PER_DAY = 5;
const SLOT_STRIDE = 10;
const MAX_SETS = 6;

/* -------------------------------------------------------------------------- */
/*  ENV & CLIENT MAP                                                          */
/* -------------------------------------------------------------------------- */

function getClientsMap() {
  const raw = process.env.CLIENTS_JSON || "{}";
  try {
    const parsed = JSON.parse(raw);
    const out = {};
    for (const [email, sheetId] of Object.entries(parsed)) {
      out[email.trim().toLowerCase()] = extractSheetId(sheetId);
    }
    return out;
  } catch (err) {
    console.error("Invalid CLIENTS_JSON:", err);
    return {};
  }
}

function extractSheetId(input) {
  if (!input) return "";
  const m = String(input).trim().match(/\/d\/([a-zA-Z0-9-_]+)/);
  return m ? m[1] : String(input).trim();
}

function getServiceAccount() {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    // Supports either raw JSON or base64-encoded JSON in env var
    const text = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    const sa = JSON.parse(text);
    if (sa.private_key) sa.private_key = sa.private_key.replace(/\\n/g, "\n");
    return sa;
  } catch (err) {
    console.error("Invalid GOOGLE_SERVICE_ACCOUNT_JSON:", err);
    return null;
  }
}

function getSessionSecret() {
  return process.env.SESSION_SECRET || "dev-fallback-change-me";
}

/* -------------------------------------------------------------------------- */
/*  SIGNED 90-DAY HTTPONLY SESSION COOKIE                                     */
/* -------------------------------------------------------------------------- */

function b64url(buf) {
  return Buffer.from(buf).toString("base64url");
}

function signSession(email) {
  const payload = b64url(JSON.stringify({
    email: email.toLowerCase(),
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE
  }));
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

function readSession(request) {
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader
    .split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(SESSION_COOKIE + "="));
  if (!match) return null;

  const token = decodeURIComponent(match.slice(SESSION_COOKIE.length + 1));
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;

  const expected = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload)
    .digest("base64url");

  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data.email || !data.exp || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch {
    return null;
  }
}

function sessionCookieHeader(value, maxAge = SESSION_MAX_AGE) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`
  ];
  if (process.env.VERCEL === "1") parts.push("Secure");
  return parts.join("; ");
}

/* -------------------------------------------------------------------------- */
/*  GOOGLE SERVICE ACCOUNT JWT -> ACCESS TOKEN (ZERO NPM DEPS)                */
/* -------------------------------------------------------------------------- */

let cachedSaToken = "";
let cachedSaTokenExp = 0;
let inflightSaTokenPromise = null;

async function getGoogleAccessToken() {
  const now = Math.floor(Date.now() / 1000);
  if (cachedSaToken && now < cachedSaTokenExp - 300) {
    return cachedSaToken;
  }
  if (inflightSaTokenPromise) return inflightSaTokenPromise;

  inflightSaTokenPromise = (async () => {
    const sa = getServiceAccount();
    if (!sa || !sa.client_email || !sa.private_key) {
      throw new Error("Server missing GOOGLE_SERVICE_ACCOUNT_JSON");
    }

    const iat = Math.floor(Date.now() / 1000);
    const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claim = b64url(JSON.stringify({
      iss: sa.client_email,
      scope: SHEETS_SCOPE,
      aud: GOOGLE_TOKEN_URL,
      iat,
      exp: iat + 3600
    }));

    const unsigned = `${header}.${claim}`;
    const signer = crypto.createSign("RSA-SHA256");
    signer.update(unsigned);
    const signature = signer.sign(sa.private_key, "base64url");
    const assertion = `${unsigned}.${signature}`;

    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion
      })
    });
    const json = await res.json();
    if (!res.ok || !json.access_token) {
      throw new Error(json.error_description || json.error || "Service account token exchange failed");
    }
    cachedSaToken = json.access_token;
    cachedSaTokenExp = iat + Number(json.expires_in || 3600);
    return cachedSaToken;
  })().finally(() => {
    inflightSaTokenPromise = null;
  });

  return inflightSaTokenPromise;
}

async function sheetsFetch(sheetId, path, options = {}) {
  const accessToken = await getGoogleAccessToken();
  const res = await fetch(`${SHEETS_API_BASE}/${encodeURIComponent(sheetId)}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const json = await res.json();
  if (!res.ok) {
    const msg = (json.error && json.error.message) || `Google Sheets error ${res.status}`;
    throw new Error(msg);
  }
  return json;
}

/* -------------------------------------------------------------------------- */
/*  GOOGLE ID TOKEN VERIFICATION (EMAIL IDENTITY ONLY — NO SHEETS SCOPES!)    */
/* -------------------------------------------------------------------------- */

async function verifyGoogleIdToken(idToken) {
  const clientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
  if (!clientId) throw new Error("Server missing GOOGLE_CLIENT_ID");

  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
  const info = await res.json();
  if (!res.ok) throw new Error(info.error_description || "Invalid Google sign-in token");
  if (info.aud !== clientId) throw new Error("Token audience mismatch");
  if (info.email_verified !== "true" && info.email_verified !== true) {
    throw new Error("Google email not verified");
  }
  return String(info.email).trim().toLowerCase();
}

/* -------------------------------------------------------------------------- */
/*  WIBOPERFORMANCE SHEET READ / WRITE                                        */
/* -------------------------------------------------------------------------- */

function cell(grid, r, c) {
  return grid && grid[r] && grid[r][c] != null ? String(grid[r][c]) : "";
}

function isoTodaySydney() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney" }).format(new Date());
}

async function readHome(sheetId) {
  const q = new URLSearchParams({ valueRenderOption: "FORMATTED_VALUE" });
  q.append("ranges", "Home!A1:J28");
  const json = await sheetsFetch(sheetId, "/values:batchGet?" + q.toString());
  const disp = (json.valueRanges && json.valueRanges[0] && json.valueRanges[0].values) || [];

  const brand = cell(disp, 0, 1) || "WIBOPERFORMANCE";
  const greeting = cell(disp, 2, 1);
  const activeWeek = Number(cell(disp, 0, 9)) || 1;
  const statusBanner = cell(disp, 4, 1);
  const sessionsSummary = cell(disp, 5, 4);

  const weeks = [];
  for (let r = 6; r <= 19; r++) {
    const label = cell(disp, r, 1).trim();
    const dots = cell(disp, r, 5).trim();
    const weekNum = Number(cell(disp, r, 8)) || r - 5;
    if (!label) continue;
    weeks.push({
      week: weekNum,
      label: label.replace(/^▶\s*/, ""),
      dots,
      doneCount: (dots.match(/●/g) || []).length,
      totalCount: (dots.match(/[●○]/g) || []).length,
      isCurrent: label.includes("▶")
    });
  }

  const highlights = [];
  for (let r = 22; r <= 27; r++) {
    const exercise = cell(disp, r, 1).trim();
    const value = cell(disp, r, 4).trim();
    if (exercise) highlights.push({ exercise, value });
  }

  return { brand, greeting, activeWeek, statusBanner, sessionsSummary, weeks, highlights };
}

async function readWeek(sheetId, weekNum) {
  const sheetName = `'Week ${Number(weekNum)}'`;
  const lastRow = DAY_START_ROW + MAX_DAYS * DAY_STRIDE;

  const qDisp = new URLSearchParams({ valueRenderOption: "FORMATTED_VALUE" });
  qDisp.append("ranges", `${sheetName}!A1:H${lastRow}`);
  qDisp.append("ranges", "Lists!A1:I25");

  const qForm = new URLSearchParams({ valueRenderOption: "FORMULA" });
  qForm.append("ranges", `${sheetName}!E1:E${lastRow}`);

  const [dispJson, formJson] = await Promise.all([
    sheetsFetch(sheetId, "/values:batchGet?" + qDisp.toString()),
    sheetsFetch(sheetId, "/values:batchGet?" + qForm.toString())
  ]);

  const disp = (dispJson.valueRanges && dispJson.valueRanges[0] && dispJson.valueRanges[0].values) || [];
  const swapLists = (dispJson.valueRanges && dispJson.valueRanges[1] && dispJson.valueRanges[1].values) || [];
  const repsFormulas = (formJson.valueRanges && formJson.valueRanges[0] && formJson.valueRanges[0].values) || [];

  const title = cell(disp, 14, 1).trim() || `Week ${weekNum}`;
  const days = [];

  for (let d = 0; d < MAX_DAYS; d++) {
    const dayRow = DAY_START_ROW + d * DAY_STRIDE;
    const dayName = cell(disp, dayRow - 1, 1).trim();
    if (!dayName) continue;

    const exercises = [];
    for (let s = 0; s < SLOTS_PER_DAY; s++) {
      const slotRow = dayRow + 1 + s * SLOT_STRIDE;
      const exName = cell(disp, slotRow - 1, 1).trim();
      if (!exName) continue;

      const swapVal = cell(disp, slotRow - 1, 5).trim();
      const note = cell(disp, slotRow, 1).trim();
      const repsLabel = (cell(disp, slotRow + 1, 4).trim() || "Reps").replace(/\n/g, " ");

      const listRow = swapLists[d * SLOTS_PER_DAY + s] || [];
      const swapOptions = listRow
        .slice(1)
        .map((v) => String(v || "").trim())
        .filter((v) => v && v !== "Swap exercise");

      const sets = [];
      for (let i = 0; i < MAX_SETS; i++) {
        const setRow = slotRow + 3 + i;
        const setLabel = cell(disp, setRow - 1, 1).trim();
        if (!setLabel) continue;

        const lastTime = (cell(disp, setRow - 1, 2).trim() || "–").replace(/\n/g, " ");
        const target = cell(disp, setRow - 1, 3).trim().replace(/\n/g, " ");
        const repsDisp = cell(disp, setRow - 1, 4).trim();
        const repsHasFormula = cell(repsFormulas, setRow - 1, 0).startsWith("=");
        const aim = cell(disp, setRow - 1, 5).trim();
        const kgDisp = cell(disp, setRow - 1, 6).trim();
        const rpeDisp = cell(disp, setRow - 1, 7).trim();

        sets.push({
          row: setRow,
          setLabel,
          lastTime,
          target,
          reps: repsDisp,
          repsCustom: !repsHasFormula && repsDisp !== "",
          aim,
          kg: kgDisp,
          rpe: rpeDisp
        });
      }

      exercises.push({
        slot: s,
        slotRow,
        name: exName,
        swapped: swapVal !== "" && swapVal !== "Swap exercise",
        swapOptions,
        note,
        repsLabel,
        isBodyweight: sets.length > 0 && /body\s*weight/i.test(sets[0].target),
        sets
      });
    }

    const dateRow = dayRow + 51;
    days.push({
      dayIndex: d,
      dayRow,
      name: dayName,
      exercises,
      checkin: {
        dateRow,
        date: cell(disp, dateRow - 1, 4).trim(),
        note: cell(disp, dayRow + 51, 4).trim(),
        painScore: cell(disp, dayRow + 52, 4).trim(),
        painWhere: cell(disp, dayRow + 52, 5).trim(),
        worseExercise: cell(disp, dayRow + 53, 4).trim()
      }
    });
  }

  return { week: Number(weekNum), title, days };
}

async function writeSet(sheetId, payload) {
  const sheetName = `'Week ${Number(payload.week)}'`;
  const row = Number(payload.row);
  if (!row || row < 21 || row > 300) throw new Error("Invalid set row");

  const data = [];
  if (payload.kg !== undefined) {
    const v = payload.kg === "" || payload.kg === null ? "" : Number(payload.kg);
    data.push({ range: `${sheetName}!G${row}`, values: [[Number.isNaN(v) ? "" : v]] });
  }
  if (payload.rpe !== undefined) {
    const v = payload.rpe === "" || payload.rpe === null
      ? ""
      : payload.rpe === "N/A"
        ? "N/A"
        : Number(payload.rpe);
    data.push({ range: `${sheetName}!H${row}`, values: [[v]] });
  }
  if (payload.repsChanged && payload.reps !== undefined && payload.reps !== "") {
    const r = Number(payload.reps);
    data.push({ range: `${sheetName}!E${row}`, values: [[Number.isNaN(r) ? payload.reps : r]] });
  }
  if (payload.stampDate && payload.dateRow) {
    data.push({ range: `${sheetName}!E${Number(payload.dateRow)}`, values: [[isoTodaySydney()]] });
  }

  await sheetsFetch(sheetId, "/values:batchUpdate", {
    method: "POST",
    body: JSON.stringify({ valueInputOption: "USER_ENTERED", data })
  });
  return { ok: true };
}

async function writeSwap(sheetId, payload) {
  const sheetName = `'Week ${Number(payload.week)}'`;
  const slotRow = Number(payload.slotRow);
  if (!slotRow || slotRow < 18 || slotRow > 290) throw new Error("Invalid slotRow");

  const val = payload.exercise && payload.exercise !== "Swap exercise"
    ? String(payload.exercise)
    : "Swap exercise";
  const range = encodeURIComponent(`${sheetName}!F${slotRow}`);
  await sheetsFetch(sheetId, `/values/${range}?valueInputOption=USER_ENTERED`, {
    method: "PUT",
    body: JSON.stringify({ values: [[val]] })
  });
  return readWeek(sheetId, Number(payload.week));
}

async function writeCheckin(sheetId, payload) {
  const sheetName = `'Week ${Number(payload.week)}'`;
  const dayRow = DAY_START_ROW + Number(payload.dayIndex) * DAY_STRIDE;
  const data = [
    { range: `${sheetName}!E${dayRow + 51}`, values: [[payload.date || ""]] },
    { range: `${sheetName}!E${dayRow + 52}`, values: [[payload.note || ""]] },
    { range: `${sheetName}!E${dayRow + 53}`, values: [[payload.painScore === "" ? "" : Number(payload.painScore)]] },
    { range: `${sheetName}!F${dayRow + 53}`, values: [[payload.painWhere || ""]] },
    { range: `${sheetName}!E${dayRow + 54}`, values: [[payload.worseExercise || ""]] }
  ];
  await sheetsFetch(sheetId, "/values:batchUpdate", {
    method: "POST",
    body: JSON.stringify({ valueInputOption: "USER_ENTERED", data })
  });
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/*  ROUTE HANDLERS (Web API GET / POST)                                       */
/* -------------------------------------------------------------------------- */

function requireClientSheet(request) {
  const session = readSession(request);
  if (!session) {
    const err = new Error("Not signed in");
    err.status = 401;
    throw err;
  }
  const clients = getClientsMap();
  const sheetId = clients[session.email];
  if (!sheetId) {
    const err = new Error(`No workout sheet linked to ${session.email}`);
    err.status = 403;
    throw err;
  }
  return { email: session.email, sheetId };
}

export async function GET(request) {
  try {
    const url = new URL(request.url);
    const action = url.searchParams.get("action") || "config";

    if (action === "config") {
      const session = readSession(request);
      const clients = getClientsMap();
      const sa = getServiceAccount();
      return Response.json({
        ok: true,
        data: {
          backend: true,
          googleClientId: (process.env.GOOGLE_CLIENT_ID || "").trim(),
          hasServiceAccount: Boolean(sa && sa.client_email),
          serviceAccountEmail: sa ? sa.client_email : "",
          hasPinAuth: Boolean(process.env.DEMO_PIN),
          user: session ? { email: session.email, hasSheet: Boolean(clients[session.email]) } : null
        }
      });
    }

    const { sheetId } = requireClientSheet(request);

    if (action === "home") {
      return Response.json({ ok: true, data: await readHome(sheetId) });
    }
    if (action === "week") {
      const n = Number(url.searchParams.get("n") || 1);
      return Response.json({ ok: true, data: await readWeek(sheetId, n) });
    }
    return Response.json({ ok: false, error: `Unknown action: ${action}` }, { status: 400 });
  } catch (err) {
    console.error("GET /api/wibo error:", err);
    return Response.json({ ok: false, error: err.message }, { status: err.status || 500 });
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const action = body.action;

    if (action === "authGoogle") {
      const email = await verifyGoogleIdToken(body.idToken);
      const clients = getClientsMap();
      if (!clients[email]) {
        return Response.json(
          { ok: false, error: `${email} is not registered with a workout sheet yet.` },
          { status: 403 }
        );
      }
      const token = signSession(email);
      return Response.json(
        { ok: true, data: { email } },
        { headers: { "Set-Cookie": sessionCookieHeader(token) } }
      );
    }

    if (action === "authPin") {
      const expectedPin = process.env.DEMO_PIN;
      if (!expectedPin) {
        return Response.json({ ok: false, error: "PIN login is disabled" }, { status: 403 });
      }
      const email = String(body.email || "").trim().toLowerCase();
      const pin = String(body.pin || "").trim();
      const clients = getClientsMap();
      if (pin !== expectedPin || !clients[email]) {
        return Response.json({ ok: false, error: "Invalid email or passcode" }, { status: 401 });
      }
      const token = signSession(email);
      return Response.json(
        { ok: true, data: { email } },
        { headers: { "Set-Cookie": sessionCookieHeader(token) } }
      );
    }

    if (action === "logout") {
      return Response.json(
        { ok: true },
        { headers: { "Set-Cookie": sessionCookieHeader("", 0) } }
      );
    }

    const { sheetId } = requireClientSheet(request);

    if (action === "saveSet") {
      return Response.json({ ok: true, data: await writeSet(sheetId, body) });
    }
    if (action === "swapExercise") {
      return Response.json({ ok: true, data: await writeSwap(sheetId, body) });
    }
    if (action === "saveCheckin") {
      return Response.json({ ok: true, data: await writeCheckin(sheetId, body) });
    }

    return Response.json({ ok: false, error: `Unknown action: ${action}` }, { status: 400 });
  } catch (err) {
    console.error("POST /api/wibo error:", err);
    return Response.json({ ok: false, error: err.message }, { status: err.status || 500 });
  }
}
