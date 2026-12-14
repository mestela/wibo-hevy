# WIBO Mobile Web App — Trainer & Claude Handoff Guide

This document captures everything built so far, every platform gotcha we ran into and solved, the exact spreadsheet cell contract, and a concrete roadmap for continuing this project with Claude.

---

## 1. Architecture Overview (Why It's Built This Way)

We tested several ways to put a mobile web UI on top of Google Sheets (Apps Script Web Apps, browser-direct Google Sheets OAuth, and serverless proxying) and landed on **Option 1: a thin Vercel serverless proxy + Google Service Account + email-only "Sign in with Google"**:

```
Client iPhone/Android (PWA: dial.html / index.html)
        │  1. Email-only "Sign in with Google" (zero Sheets scopes, zero app review)
        │  2. Receives 90-day HttpOnly signed session cookie
        ▼
Vercel Serverless Function (/api/wibo.js — pure Node.js, zero npm deps)
        │  3. Verifies cookie -> looks up email -> single sheetId (CLIENTS_JSON)
        │  4. Signs Service Account JWT (node:crypto) -> Google Sheets API v4
        ▼
Client's Private WIBOPERFORMANCE Google Sheet (shared with wibo-bot@... as Editor)
```

### Why this beat the alternatives
* **Zero setup for clients:** Clients never see Sheet URLs, OAuth Client IDs, or Apps Script permissions — they just open the URL and tap **Sign in with Google** once every 90 days.
* **No scary Google permissions or app verification:** Because clients only authenticate their email identity (NOT Google Sheets scopes), Google never shows the *"wants to edit all your Google Sheets"* warning and never requires a Google OAuth security audit.
* **Strict per-client isolation:** Every client keeps their own separate Google Sheet. The server enforces `verifiedEmail -> theirSheetId` only; clients can never see or query another client's Sheet ID.
* **Zero rewrite of Sam's Sheet engine:** All 492 columns of `Calc`, `Setup`, `Library` (579 exercises + ranked swaps), warm-up formulas, and autoregulated target weights continue running inside Google Sheets untouched.
* **Zero build pipeline:** Plain static HTML/CSS/JS + one 500-line Node.js function (`api/wibo.js`) using only built-in `node:crypto` and `fetch`. No React, no Vite, no `node_modules`.

---

## 2. Exact WIBOPERFORMANCE Spreadsheet Contract

**Golden rule for Claude:** Never write to `Calc`, `Setup`, `Library`, or any formula cell on `Week 1..14` — the **only** formula cell ever overwritten is `Col E` (`Reps`) and **only** when the client explicitly logs a different rep count than prescribed. Always write with `valueInputOption: "USER_ENTERED"` so Google Sheets stores real numbers and dates.

### `Home` tab (`Home!A1:J28`)
* `J1`: Active week number
* `B7:B20`: Week labels (`▶` prefix marks active week)
* `F7:F20`: Session completion dots (`●` / `○`)
* `I7:I20`: Week numbers (`1..14`)
* `B23:B28` & `E23:E28`: Heaviest lift highlights

### `Lists` tab (`Lists!A1:I25`)
* 25 rows (5 days × 5 exercise slots; row index = `dayIndex * 5 + slotIndex`).
* Columns `B..I`: Ranked exercise swap alternatives for each slot.

### `Week N` tabs (`Week 1` .. `Week 14`)
* `B15`: Week title & phase
* **5 Days** starting at Row `17`, fixed stride `56` rows (`17, 73, 129, 185, 241`).
* Inside each day (`dayRow`):
  * **5 Exercise Slots** starting at `dayRow + 1`, fixed stride `10` rows (`slotRow`):
    * `B{slotRow}`: Active exercise name *(read-only formula)*
    * `F{slotRow}`: **Swap exercise** *(client write — write alternative name, or `"Swap exercise"` to revert; re-read week after write so `Calc`/`Library` recalculate target load & notes)*
    * `B{slotRow + 1}`: Tempo / coach note / warm-up *(read-only formula)*
    * `E{slotRow + 2}`: Measure label (`Reps`, `Secs`, etc.)
    * **Up to 6 Set Rows** at `slotRow + 3 .. slotRow + 8`:
      * `B`: Set label (`1`, `2`, `1 L`, `1 R` — *read-only formula*)
      * `C`: Last time *(read-only formula)*
      * `D`: Target load *(read-only formula)*
      * `E`: **Reps** *(formula by default — ONLY write if client explicitly changes reps)*
      * `F`: Aim RPE *(read-only formula)*
      * `G`: **Your kg** *(client write, `USER_ENTERED` numeric)*
      * `H`: **How hard / RPE** *(client write: `5`–`10` in `0.5` steps, `"N/A"`, or `""`)*
  * **End-of-day check-in:**
    * `E{dayRow + 51}`: **Date trained** *(auto-stamped `YYYY-MM-DD` in `Australia/Sydney` via `USER_ENTERED` on first logged set if blank)*
    * `E{dayRow + 52}`: **Note for your coach**
    * `E{dayRow + 53}`: **Pain today (`0–10`)**
    * `F{dayRow + 53}`: **Pain location (`where?`)**
    * `E{dayRow + 54}`: **Worse during an exercise?**

---

## 3. Setup & Every Real Gotcha We Hit (Save Yourself Hours!)

### A. Vercel Setup (Free Hobby Tier)
1. **Connect GitHub first:** In a brand-new Vercel account, link GitHub at `https://vercel.com/account/login-connections` (or via **Project → Settings → Git → Connect Git Repository**) before deploying. Once linked, every `git push` to `main` auto-deploys in ~5 seconds.
2. **Domain:** The default free `https://<project-name>.vercel.app` domain works out of the box (no paid domain needed to start!). Whenever you're ready, you can attach a custom domain like `app.wiboperformance.com` in **Vercel → Settings → Domains** (one DNS CNAME record).
3. **Deployment Protection:** Make sure **Vercel Authentication / SSO Protection** is set to **Preview deployments only** (not Production), so clients can reach the production URL without needing a Vercel account.
4. **Environment Variables (Production + Preview + Development):**
   * `GOOGLE_SERVICE_ACCOUNT_JSON` *(Sensitive)* — Full JSON key downloaded from GCP Service Account. `api/wibo.js` accepts raw JSON or base64 and fixes escaped `\n` in `private_key`.
   * `GOOGLE_CLIENT_ID` *(Plain)* — Web OAuth Client ID (`...apps.googleusercontent.com`) for email-only sign-in.
   * `CLIENTS_JSON` *(Encrypted)* — JSON map of lowercase client email → Sheet ID (or full Sheet URL), e.g.:
     ```json
     {"client1@gmail.com": "1ABC...", "client2@gmail.com": "1XYZ..."}
     ```
     *(You can map multiple emails for the same person to the same Sheet ID.)*
   * `SESSION_SECRET` *(Encrypted)* — 32-byte random hex string (`node -e 'console.log(crypto.randomBytes(32).toString("hex"))'`) used to sign the 90-day `HttpOnly` cookie.
   * `DEMO_PIN` *(Optional, omit in production)* — If set, enables an email + passcode fallback login in the sign-in sheet.
5. **Redeploy after changing env vars:** Vercel snapshots env vars at deploy time — trigger a redeploy (or push a commit) after adding/editing env vars.

### B. Google Cloud Setup Gotchas We Hit
1. **Enable the Google Sheets API!** Creating a Service Account and OAuth Client does *not* automatically enable the Sheets API. If you skip this, Google Sign-In works fine, and then every read/write returns 500 (`Google Sheets API has not been used in project ...`). Go to **APIs & Services → Library → Google Sheets API → Enable**.
2. **Share every client's Sheet with the Service Account email** (`wibo-bot@<project>.iam.gserviceaccount.com`) as **Editor**.
3. **OAuth Audience (`Testing` vs `Published`) — the `400` / `500` login trap:**
   * On a brand-new GCP project, **Google Auth Platform → Audience** defaults to **Testing** mode. Any email not listed under **Test users** gets a `400`/`500`/`403` directly from Google's popup before ever reaching `/api/wibo`.
   * **Fastest path on `*.vercel.app`:** Leave Audience in **Testing** mode and add client emails under **Audience → Test users** (supports up to **100 users**, requires **zero** Branding form, Privacy Policy, or Authorized Domain setup — important because Google's Branding screen rejects shared domains like `vercel.app`!).
   * **Publishing later (for >100 clients):** Once hosted on your own custom domain (e.g. `app.wiboperformance.com`), fill out minimal Branding (App name, support email, home/privacy URL on your domain, authorized domain, developer email) and click **Publish app**. Because we only request email identity (no restricted Sheets scopes), it publishes with no Google security audit.
4. **Authorized JavaScript origins:** Must be the exact origin with **no trailing slash** (e.g. `https://wibo-hevy.vercel.app`). Google can take 2–5 minutes after saving an origin to propagate.

### C. iOS PWA & Mobile UX Gotchas We Solved
1. **Adding a PWA to the iPhone Home Screen (iOS 18 / iOS 26):**
   * Must be opened in **actual Safari** (not an in-app browser from Messages/WhatsApp/Mail — tap the Safari compass icon first).
   * In Safari: tap **`···` → Share** (or the Share square-with-up-arrow icon) → scroll down (tap **View More** if collapsed) → **Add to Home Screen** → make sure **"Open as Web App"** is ON → **Add**.
   * On Android Chrome: automatic **Install app** prompt (or menu → Add to Home Screen) creates a native-feeling WebAPK.
2. **Dynamic Island top blur/fade:**
   * Do **NOT** use `apple-mobile-web-app-status-bar-style="black-translucent"` with `viewport-fit=cover` — iOS slides the header into the Dynamic Island blur zone.
   * Use `apple-mobile-web-app-status-bar-style="default"`, omit `viewport-fit=cover`, dynamically update `<meta name="theme-color">` (`#000000` dark / `#ffffff` light), and add `padding-top: calc(env(safe-area-inset-top) + 12px)`.
   * *Note:* iOS caches status-bar meta tags when the Home Screen icon is created; delete & re-add the icon after changing them.
3. **Preserving `/dial` when Added to Home Screen:**
   * `manifest.json` intentionally **omits `start_url`** so if a client adds to Home Screen from `/dial`, iOS launches straight into `/dial` instead of redirecting to `/`.
4. **Disabling iOS double-tap-to-zoom:**
   * iOS Safari ignores `user-scalable=no`. Set CSS `touch-action: manipulation;` on `html, body, button, input, select, textarea, a` so rapid `− / +` taps never trigger zoom.
5. **Inertial Weight Dial centering bug:**
   * Never position a 6,000px tick strip using `left: 50%` inside a wide track (`50%` resolves against the 6,000px track and pushes all ticks 3,000px offscreen!). Use flex half-viewport pads (`flex: 0 0 50%` + explicit `scroller.clientWidth / 2`) flanking the fixed-width tick strip so `scrollLeft = kg * 24` centers every weight dead-on the needle.
6. **Perceived speed & honest loading UI:**
   * `dial.html` and `index.html` share a `localStorage` cache (`wibo_cache_v1`) so switching **List ↔ Dial** or reopening the app renders immediately with zero blank screen, while syncing fresh Sheet data in the background behind a slim 2px real-step progress bar.
   * Cold loads display an honest step log (`Checking session` → `Reading program & weeks` → `Downloading Week N`) with real elapsed `ms` and `days · exercises · sets` counts — no fake spinners.
   * `api/wibo.js` caches and deduplicates the Service Account OAuth token in module scope (50-min TTL) so parallel `readWeek` requests don't mint duplicate JWTs.
7. **Dial vs List ergonomics:**
   * Both views auto-save edits immediately (350ms debounce on continuous ruler/stepper edits).
   * Editing an already-logged set in Dial mode stays on that set (never jumps away or triggers rest timer); only newly logging an unlogged set starts the rest timer and advances to the next unlogged set.
   * List mode uses tactile bottom-sheet Weight Dial & Reps Stepper pickers so the iOS numeric keyboard never pops up.
   * Both views include a top-bar **Undo (`↶`)** button (coalescing rapid nudges within 2.5s) that restores values and writes them back to Google Sheets.

---

## 4. UI / UX Design Guardrails for Claude

Keep the UI restrained, native, and calm (avoid "AI UI" clutter):
* Flat full-bleed sections separated by 1px hairlines (`#000` dark / `#fff` light, following `prefers-color-scheme` with manual `System / Light / Dark` override).
* **No** card-inside-card boxing, **no** gradients or backdrop-blur glassmorphism, **no** emojis in UI controls/headings, **no** pulsing status dots or permanent `"Synced"` badges (only show a notice bar when user action is actually needed), and **no** backend/architecture jargon in user-facing copy.

---

## 5. High-Value Ideas & Next Steps for Sam

1. **Replace `CLIENTS_JSON` env var with a private "Client Directory" Google Sheet (huge QoL win for Sam!):**
   * Instead of editing a Vercel env var and redeploying every time you onboard a new client, create one private 2-column Google Sheet (`Email | Sheet URL`), share it with `wibo-bot@...` (Viewer), and store its ID in one env var `DIRECTORY_SHEET_ID`.
   * Have `api/wibo.js` read that directory (caching it in memory for 5 minutes). Now onboarding a new client is literally just: duplicate template Sheet → share with `wibo-bot@...` → paste 1 row into your Directory Sheet. Never touch Vercel again!
2. **Host on your own domain (`app.wiboperformance.com`) — or stick with `.vercel.app`:**
   * Staying on a clean `wibo-gym.vercel.app` URL is completely free and works indefinitely.
   * Connecting your own domain (`app.wiboperformance.com`) in Vercel is also free (1 CNAME record), looks polished to clients, and lets you **Publish** the Google OAuth app cleanly if you ever grow past 100 Test users.
3. **Strip the hardcoded `DEMO_WEEKS` sample data** from `index.html` and `dial.html` once your production Vercel deployment is live (so no real client weights sit in public repo source).
4. **Optional native iOS / Android wrapper (if you ever want TestFlight / Play Store / real iPhone Taptic Engine clicks):**
   * Safari on iOS doesn't expose the iPhone's Taptic Engine (`navigator.vibrate` only works on Android). Wrapping this exact HTML in **Capacitor** unlocks crisp native iPhone Taptic ticks on every `0.5 kg` detent of the weight dial + lock-screen rest-timer notifications.
   * **iOS distribution (\$99/yr Apple Developer):** **TestFlight** (public link, up to 10,000 testers, builds expire every 90 days — automate rebuilds with GitHub Actions) or **Apple Unlisted App** (private link, never expires).
   * **Android distribution:** **Google Play Internal Testing** (\$25 one-time fee, up to 100 testers by Gmail, zero review wait, never expires), or free direct APK / TWA.
5. **Nice-to-have workout features:**
   * Read the `History` / `Summary` tab for multi-block strength charts in the Program sheet.
   * Dedicated rest-week screen when `Setup!D40 === "Break"`.
   * Barbell plate calculator modal on barbell lifts (e.g. `52.5 kg = bar + 15 + 1.25 per side`).
   * Make `/dial` the default `/` route (and move List to `/list`) if most clients prefer Dial mode.
   * Web Push notifications (supported on iOS 16.4+ installed PWAs) to nudge clients when a new block is ready.

---

## 6. Prompt to Hand Straight to Claude

```text
I want to take over and continue building this mobile-first workout web app on top of my WIBOPERFORMANCE Google Sheets system.

Please read README.md, HANDOFF.md, SETUP.md, api/wibo.js, dial.html, and index.html in this repo first:
https://github.com/mestela/wibo-hevy

Non-negotiable constraints:
1. Google Sheets stays 100% the brain and single source of truth — follow the exact cell map in HANDOFF.md, never duplicate Calc/Setup/Library math in JS, and only write narrow client input cells using valueInputOption: "USER_ENTERED".
2. Keep the Option 1 architecture (Vercel serverless proxy in api/wibo.js + Google Service Account + email-only "Sign in with Google" -> 90-day HttpOnly cookie). Keep zero npm dependencies and zero build step.
3. Respect all iOS PWA & mobile UX guardrails documented in HANDOFF.md (touch-action: manipulation, status-bar-style="default", flex-centered drum ruler, shared localStorage cache, real-step loading stats, immediate auto-save, stay-on-set edit behavior, Undo, and restrained flat native UI with zero emojis or AI-UI clutter).

Start by helping me [fork this repo to my GitHub & deploy my own Vercel instance / switch CLIENTS_JSON to a Client Directory Google Sheet / customize branding / add X feature].
```
