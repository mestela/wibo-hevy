# WIBO Mobile Web Frontend — Trainer & Claude Handoff Brief

This repository (`https://github.com/mestela/wibo-hevy`, live demo at `https://mestela.github.io/wibo-hevy/`) is a mobile-first, Hevy-style web frontend built directly on top of the **WIBOPERFORMANCE** Google Sheets workout engine.

## Core Design Principle
**Google Sheets stays 100% the brain and single source of truth.**
None of the coaching logic (`Calc`, `Setup`, `Library`, autoregulated targets, warm-ups, swap load scaling, or `Home` progress dots) is duplicated in JavaScript. The web app simply reads evaluated cells from the Sheet and writes **strictly** to the client's input cells so every formula keeps working untouched.

---

## Architecture (Zero Backend, Zero Per-Client Setup)
* **Frontend:** Single self-contained `index.html` (vanilla HTML/CSS/JS, zero build step, zero npm dependencies) + `manifest.json` + `icon.svg` for fullscreen iPhone "Add to Home Screen" PWA support.
* **Auth & Sync (Recommended):** **Sign in with Google** (Google Identity Services) talking directly to the **Google Sheets API v4** from the browser (`scope: https://www.googleapis.com/auth/spreadsheets`).
  * No backend server, no Apps Script per client, and no shared multi-client database.
  * Security is enforced natively by each client's Google Sheet sharing permissions.
  * **Trainer one-time setup (~2 min, free):** Create a Google Cloud project → enable **Google Sheets API** → set OAuth Audience to External (Testing mode, add client emails as Test users, up to 100) → create a Web OAuth Client ID with the hosted domain as an Authorized JavaScript origin → hardcode `DEFAULT_GOOGLE_CLIENT_ID` in `index.html`.
  * **Client onboarding:** Send each client one bookmarkable link:
    `https://<your-domain>/?sheet=<THEIR_SPREADSHEET_ID>`
    They open it in Safari → **Add to Home Screen** → tap **Sign in with Google** at the start of a workout.
* **Offline resilience:** If gym Wi-Fi drops or the 1-hour Google token expires mid-session, writes queue in `localStorage` and flush automatically once online / re-authenticated.
* **Fallback option:** `Code.gs` (Google Apps Script bridge) is also included in the repo if an Apps Script deployment is ever preferred.

---

## WIBOPERFORMANCE Spreadsheet Contract (Exact Cell Map)
Every `Week 1..Week 14` tab uses a fixed grid. **Never overwrite formula cells** except `Reps` (`Col E`) when the client explicitly logs a different rep count.

### `Home` tab (`Home!A1:J28`)
* `J1`: Active week number
* `B7:B20`: Week labels (`▶` prefix marks current week)
* `F7:F20`: Session completion dots (`●` / `○`)
* `I7:I20`: Week numbers (`1..14`)
* `B23:B28` & `E23:E28`: Heaviest lift highlights

### `Lists` tab (`Lists!A1:I25`)
* 25 rows (5 days × 5 exercise slots, index `dayIndex * 5 + slotIndex`).
* Columns `B..I`: Ranked exercise swap alternatives for that slot.

### `Week N` tabs (`Week 1` .. `Week 14`)
* `B15`: Week title & phase
* **5 Days** starting at Row `17`, fixed stride `56` rows (`17, 73, 129, 185, 241`).
* Inside each day (`dayRow`):
  * **5 Exercise Slots** starting at `dayRow + 1`, fixed stride `10` rows (`slotRow`):
    * `B{slotRow}`: Active exercise name *(read-only formula)*
    * `F{slotRow}`: **Swap exercise** *(client write — write alternative name, or `"Swap exercise"` to revert; re-read week after write so `Calc`/`Library` target weights & cues update)*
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
    * `E{dayRow + 51}`: **Date trained** *(auto-stamped `YYYY-MM-DD` with `USER_ENTERED` on first logged set if blank)*
    * `E{dayRow + 52}`: **Note for your coach**
    * `E{dayRow + 53}`: **Pain today (`0–10`)**
    * `F{dayRow + 53}`: **Pain location (`where?`)**
    * `E{dayRow + 54}`: **Worse during an exercise?**

---

## Current Features in `index.html`
* Native iOS dark & light modes (auto-follows `prefers-color-scheme`, manual override `System / Light / Dark` in Settings).
* Compact 2-row header (`Week ⌄` sheet trigger, live sets & volume total, rest timer, refresh, settings) + underlined `Day 1–4` tabs.
* Tap target weight to auto-fill `kg`; numeric/decimal mobile keypads; RPE bottom sheet highlighting coach's Aim with plain-English reps-in-reserve hints; row color feedback matching the Sheet's green/amber/red distance-from-aim rules.
* Auto-starting floating rest timer (`-15s / +15s / Skip` + Web Audio chime / vibrate).
* Swap exercise sheet backed by `Lists!A1:I25` with live target recalculation.
* Auto-refresh on app resume (`visibilitychange`) + manual refresh button.

---

## Guardrails for Continuing With Claude
1. **Keep it a single static `index.html`** (no React/Vite build chain) so it stays trivially hostable on GitHub Pages / Netlify / Cloudflare Pages and easy to edit in one file.
2. **Preserve the narrow write contract** — never write to `Calc`, `Setup`, `Library`, or formula cells on `Week N` (except `Col E` reps when edited). Always use `valueInputOption: "USER_ENTERED"` so Sheets stores real numbers and dates.
3. **Keep the UI restrained and utility-first** (avoid "AI UI" clutter): flat full-bleed sections with hairline dividers, no card-inside-card boxing, no emojis in controls/headings, no gradients/glassmorphism, no pulsing telemetry dots, and plain functional copy with zero architecture jargon.
4. **Good next upgrades to consider:**
   * Strip hardcoded `DEMO_WEEKS` once `DEFAULT_GOOGLE_CLIENT_ID` is set.
   * Barbell plate calculator sheet on barbell lifts.
   * Quick `-2.5 / +2.5 kg` stepper or "copy previous set weight" shortcut.
   * Read the `History` / `Summary` tab into the Program sheet for multi-block progress charts.
   * Handle `Break` weeks (`Setup!D40 = "Break"`) with a clean rest-week screen.
