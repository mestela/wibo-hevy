/**
 * WIBO Hevy-Style Web App — Google Apps Script Bridge
 *
 * Tailored to the WIBOPERFORMANCE Google Sheet layout:
 *  - Tabs: Home, Week 1..Week 14, Lists, Setup, Calc, Library
 *  - Fixed grid per Week tab:
 *      Row 15 Col B : Week title ("Week 2 of 10 · 14 Dec · Building")
 *      Row 16 Col B : Safety / rest note
 *      5 Days starting at Row 17, stride = 56 rows (17, 73, 129, 185, 241)
 *      5 Exercise slots per day starting at dayStart + 1, stride = 10 rows
 *      Up to 6 set rows per slot starting at slotStart + 3
 *      End-of-day check-in at dayStart + 51..54
 *
 * Works in TWO modes automatically:
 *  1) JSON API mode (host index.html on Netlify / Cloudflare Pages / GitHub Pages for a true fullscreen iPhone PWA)
 *  2) Built-in HtmlService mode (add an HTML file named "Index" in Apps Script and open the Web App URL directly)
 */

// Optional: set a short secret key here (e.g. "matt-2027") if you want simple URL/header protection.
// Leave empty "" for zero-config personal testing.
const API_KEY = "";

const DAY_START_ROW = 17;
const DAY_STRIDE = 56;
const MAX_DAYS = 5;
const SLOTS_PER_DAY = 5;
const SLOT_STRIDE = 10;
const MAX_SETS = 6;

/* -------------------------------------------------------------------------- */
/*  HTTP ENTRYPOINTS (JSON API + Optional HtmlService)                        */
/* -------------------------------------------------------------------------- */

function doGet(e) {
  const params = (e && e.parameter) || {};

  // If no ?action= is passed and an "Index" HTML file exists in Apps Script, serve the UI directly.
  if (!params.action) {
    try {
      return HtmlService.createHtmlOutputFromFile("Index")
        .setTitle("WIBO Workout")
        .addMetaTag("viewport", "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover")
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    } catch (err) {
      return jsonOut({ ok: true, message: "WIBO Apps Script API is live. Pass ?action=home or ?action=week&n=1" });
    }
  }

  try {
    verifyKey_(params.key);
    if (params.action === "home") {
      return jsonOut({ ok: true, data: getHomeData() });
    }
    if (params.action === "week") {
      const weekNum = Number(params.n || 1);
      return jsonOut({ ok: true, data: getWeekData(weekNum) });
    }
    return jsonOut({ ok: false, error: "Unknown action: " + params.action });
  } catch (err) {
    return jsonOut({ ok: false, error: err.message });
  }
}

function doPost(e) {
  try {
    // Frontend sends Content-Type: text/plain so browsers skip CORS preflight (OPTIONS).
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    verifyKey_(body.key || (e && e.parameter && e.parameter.key));

    let result;
    switch (body.action) {
      case "saveSet":
        result = saveSet(body);
        break;
      case "swapExercise":
        result = swapExercise(body);
        break;
      case "saveCheckin":
        result = saveCheckin(body);
        break;
      default:
        throw new Error("Unknown action: " + body.action);
    }
    return jsonOut({ ok: true, data: result });
  } catch (err) {
    return jsonOut({ ok: false, error: err.message });
  }
}

function verifyKey_(key) {
  if (API_KEY && key !== API_KEY) {
    throw new Error("Invalid API key");
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* -------------------------------------------------------------------------- */
/*  READ FUNCTIONS (also callable directly via google.script.run)             */
/* -------------------------------------------------------------------------- */

function getHomeData() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const home = ss.getSheetByName("Home");
  if (!home) throw new Error("Home sheet not found");

  const disp = home.getRange("A1:J28").getDisplayValues();
  const raw = home.getRange("A1:J28").getValues();

  const brand = disp[0][1] || "WIBOPERFORMANCE";
  const greeting = disp[2][1] || "";
  const activeWeek = Number(raw[0][9]) || 1;
  const statusBanner = disp[4][1] || "";
  const sessionsSummary = disp[5][4] || "";

  const weeks = [];
  for (let r = 6; r <= 19; r++) {
    const label = (disp[r][1] || "").trim();
    const dots = (disp[r][5] || "").trim();
    const weekNum = Number(raw[r][8]) || (r - 5);
    if (!label) continue;
    const isCurrent = label.indexOf("▶") !== -1;
    weeks.push({
      week: weekNum,
      label: label.replace(/^▶\s*/, ""),
      dots: dots,
      doneCount: (dots.match(/●/g) || []).length,
      totalCount: (dots.match(/[●○]/g) || []).length,
      isCurrent: isCurrent
    });
  }

  const highlights = [];
  for (let r = 22; r <= 27; r++) {
    const name = (disp[r][1] || "").trim();
    const val = (disp[r][4] || "").trim();
    if (name) highlights.push({ exercise: name, value: val });
  }

  return {
    brand: brand,
    greeting: greeting,
    activeWeek: activeWeek,
    statusBanner: statusBanner,
    sessionsSummary: sessionsSummary,
    weeks: weeks,
    highlights: highlights
  };
}

function getWeekData(weekNum) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetName = "Week " + weekNum;
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error("Sheet not found: " + sheetName);

  const lastRow = DAY_START_ROW + MAX_DAYS * DAY_STRIDE; // 297
  const range = sheet.getRange(1, 1, lastRow, 8);
  const disp = range.getDisplayValues();
  const vals = range.getValues();
  const formulas = range.getFormulas();

  // Read swap lists (25 rows: 5 days x 5 slots)
  const listsSheet = ss.getSheetByName("Lists");
  const swapLists = listsSheet ? listsSheet.getRange("A1:I25").getDisplayValues() : [];

  const weekTitle = (disp[14][1] || sheetName).trim();
  const safetyNote = (disp[15][1] || "").trim();

  const days = [];
  for (let d = 0; d < MAX_DAYS; d++) {
    const dayRow = DAY_START_ROW + d * DAY_STRIDE; // 1-indexed
    const dayName = (disp[dayRow - 1][1] || "").trim();
    if (!dayName) continue;

    const daySummary = (disp[dayRow - 1][3] || "").trim();
    const exercises = [];

    for (let s = 0; s < SLOTS_PER_DAY; s++) {
      const slotRow = dayRow + 1 + s * SLOT_STRIDE; // 1-indexed
      const exName = (disp[slotRow - 1][1] || "").trim();
      if (!exName) continue;

      const swapVal = (disp[slotRow - 1][5] || "").trim();
      const note = (disp[slotRow][1] || "").trim();
      const repsLabel = (disp[slotRow + 1][4] || "Reps").trim().replace(/\n/g, " ");
      const loadLabel = (disp[slotRow + 1][6] || "Your kg").trim();

      // Swap alternatives from Lists row (d*5 + s)
      const listRow = swapLists[d * SLOTS_PER_DAY + s] || [];
      const swapOptions = listRow
        .slice(1)
        .map(function (v) { return (v || "").trim(); })
        .filter(function (v) { return v && v !== "Swap exercise"; });

      const sets = [];
      for (let i = 0; i < MAX_SETS; i++) {
        const setRow = slotRow + 3 + i; // 1-indexed
        const setLabel = (disp[setRow - 1][1] || "").trim();
        if (!setLabel) continue;

        const lastTime = (disp[setRow - 1][2] || "–").trim().replace(/\n/g, " ");
        const target = (disp[setRow - 1][3] || "").trim().replace(/\n/g, " ");
        const repsDisp = (disp[setRow - 1][4] || "").trim();
        const repsHasFormula = Boolean(formulas[setRow - 1][4]);
        const aim = (disp[setRow - 1][5] || "").trim();
        const kgRaw = vals[setRow - 1][6];
        const kgDisp = (disp[setRow - 1][6] || "").trim();
        const rpeDisp = (disp[setRow - 1][7] || "").trim();

        sets.push({
          row: setRow,
          setLabel: setLabel,
          lastTime: lastTime,
          target: target,
          reps: repsDisp,
          repsCustom: !repsHasFormula && repsDisp !== "",
          aim: aim,
          kg: kgRaw === "" ? "" : kgDisp,
          rpe: rpeDisp
        });
      }

      exercises.push({
        slot: s,
        slotRow: slotRow,
        name: exName,
        swapped: swapVal !== "" && swapVal !== "Swap exercise",
        swapValue: swapVal || "Swap exercise",
        swapOptions: swapOptions,
        note: note,
        repsLabel: repsLabel,
        loadLabel: loadLabel,
        isBodyweight: sets.length > 0 && /body\s*weight/i.test(sets[0].target),
        sets: sets
      });
    }

    const dateRow = dayRow + 51;
    const noteRow = dayRow + 52;
    const painRow = dayRow + 53;
    const worseRow = dayRow + 54;

    days.push({
      dayIndex: d,
      dayRow: dayRow,
      name: dayName,
      summary: daySummary,
      exercises: exercises,
      checkin: {
        dateRow: dateRow,
        date: (disp[dateRow - 1][4] || "").trim(),
        note: (disp[noteRow - 1][4] || "").trim(),
        painScore: (disp[painRow - 1][4] || "").trim(),
        painWhere: (disp[painRow - 1][5] || "").trim(),
        worseExercise: (disp[worseRow - 1][4] || "").trim()
      }
    });
  }

  return {
    week: weekNum,
    title: weekTitle,
    safetyNote: safetyNote,
    days: days
  };
}

/* -------------------------------------------------------------------------- */
/*  WRITE FUNCTIONS (strictly narrow writes — never touch Calc/Setup/Formulas)*/
/* -------------------------------------------------------------------------- */

function saveSet(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("Week " + Number(payload.week));
  if (!sheet) throw new Error("Week sheet not found");

  const row = Number(payload.row);
  if (!row || row < 21 || row > 300) throw new Error("Invalid set row");

  // Column G = Your kg
  if (payload.kg !== undefined) {
    const kgVal = payload.kg === "" || payload.kg === null ? "" : Number(payload.kg);
    sheet.getRange(row, 7).setValue(isNaN(kgVal) ? "" : kgVal);
  }

  // Column H = How hard (RPE: 5..10 in 0.5 steps, "N/A", or "")
  if (payload.rpe !== undefined) {
    const rpe = payload.rpe === "" || payload.rpe === null
      ? ""
      : (payload.rpe === "N/A" ? "N/A" : Number(payload.rpe));
    sheet.getRange(row, 8).setValue(rpe);
  }

  // Column E = Reps — ONLY overwrite if user explicitly changed it from prescribed reps
  if (payload.repsChanged && payload.reps !== undefined && payload.reps !== "") {
    const rNum = Number(payload.reps);
    sheet.getRange(row, 5).setValue(isNaN(rNum) ? payload.reps : rNum);
  }

  // Auto-stamp "Date trained" on the first logged set of a day if blank
  if (payload.dayIndex !== undefined && payload.rpe) {
    const dateRow = DAY_START_ROW + Number(payload.dayIndex) * DAY_STRIDE + 51;
    const dateCell = sheet.getRange(dateRow, 5);
    if (dateCell.getValue() === "") {
      dateCell.setValue(new Date());
    }
  }

  SpreadsheetApp.flush();

  const dayRow = DAY_START_ROW + Number(payload.dayIndex || 0) * DAY_STRIDE;
  return {
    savedRow: row,
    daySummary: sheet.getRange(dayRow, 4).getDisplayValue()
  };
}

function swapExercise(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("Week " + Number(payload.week));
  if (!sheet) throw new Error("Week sheet not found");

  const slotRow = Number(payload.slotRow);
  if (!slotRow || slotRow < 18 || slotRow > 290) throw new Error("Invalid slotRow");

  // Column F = Swap exercise dropdown ("Swap exercise" reverts to prescribed exercise)
  const val = payload.exercise && payload.exercise !== "Swap exercise"
    ? String(payload.exercise)
    : "Swap exercise";
  sheet.getRange(slotRow, 6).setValue(val);

  // Flush so Calc/Library immediately recompute exercise name, target load, and notes
  SpreadsheetApp.flush();

  return getWeekData(Number(payload.week));
}

function saveCheckin(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("Week " + Number(payload.week));
  if (!sheet) throw new Error("Week sheet not found");

  const dayRow = DAY_START_ROW + Number(payload.dayIndex) * DAY_STRIDE;
  const dateRow = dayRow + 51;
  const noteRow = dayRow + 52;
  const painRow = dayRow + 53;
  const worseRow = dayRow + 54;

  if (payload.date !== undefined) {
    sheet.getRange(dateRow, 5).setValue(payload.date === "" ? "" : payload.date);
  }
  if (payload.note !== undefined) {
    sheet.getRange(noteRow, 5).setValue(payload.note);
  }
  if (payload.painScore !== undefined) {
    const p = payload.painScore === "" ? "" : Number(payload.painScore);
    sheet.getRange(painRow, 5).setValue(isNaN(p) ? "" : p);
  }
  if (payload.painWhere !== undefined) {
    sheet.getRange(painRow, 6).setValue(payload.painWhere);
  }
  if (payload.worseExercise !== undefined) {
    sheet.getRange(worseRow, 5).setValue(payload.worseExercise);
  }

  SpreadsheetApp.flush();
  return { ok: true };
}
