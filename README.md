# WIBO Workout — Mobile Web UI for Google Sheets

A fast, thumb-friendly mobile web app (PWA) built directly on top of the **WIBOPERFORMANCE** Google Sheets workout engine.

* **Live demo:** https://wibo-hevy.vercel.app/dial *(Dial view)* · https://wibo-hevy.vercel.app/ *(List view)*
* **Two views, one backend:**
  * **Dial view (`/dial`):** One-set-at-a-time focus mode with a recessed inertial weight ruler, big reps stepper, continuous thumb-scrub RPE track, immediate auto-save, rest timer, and exercise swap.
  * **List view (`/`):** Compact Hevy-style full-day table with zero-keyboard tactile weight dial & reps stepper sheets, RPE grid, and rest timer.
* **Google Sheets stays 100% the brain:** None of `Calc`, `Setup`, or `Library` is rewritten in code. The app reads evaluated cells and writes strictly to client input cells (`Your kg`, `How hard`, `Reps` when changed, `Swap exercise`, and the 4 end-of-day check-in rows).
* **Simple client login:** Clients open one URL, tap **Sign in with Google**, and stay signed in for 90 days. A tiny zero-dependency Vercel serverless function (`api/wibo.js`) verifies their email and reads/writes **only** their assigned Google Sheet via a Google Service Account.

## Docs in this repo
* **[HANDOFF.md](./HANDOFF.md)** — Complete architecture guide, exact WIBOPERFORMANCE cell map, every Vercel/Google/iOS gotcha we ran into, and a ready-to-paste prompt for Claude to continue development.
* **[SETUP.md](./SETUP.md)** — Step-by-step deployment checklist for spinning up your own Vercel + Google Service Account instance.

## Files
* `dial.html` — One-thumb tactile Dial view (single self-contained file, zero build step)
* `index.html` — Compact List view (single self-contained file, zero build step)
* `api/wibo.js` — Zero-dependency Node.js Vercel Function (Google Sign-In verification, 90-day `HttpOnly` session cookies, Google Service Account Sheets proxy)
* `manifest.json` & `icon.svg` — iOS/Android "Add to Home Screen" PWA metadata
* `vercel.json` & `package.json` — Clean URLs (`/dial`) + Node ESM config
* `Code.gs` — Optional standalone Google Apps Script bridge (legacy fallback if not using Vercel)
