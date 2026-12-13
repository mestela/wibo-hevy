# WIBO Hevy-Style Web App (Direct Google Sheets Backend)

A mobile-first, Hevy-inspired web UI built directly on top of the **WIBOPERFORMANCE** Google Sheet.

Every formula in `Calc`, `Setup`, `Library`, and `Week 1..14` stays untouched—the Sheet still does all autoregulation, target-weight math, warm-ups, and swap load scaling. This app reads evaluated cells and writes only to your exact input cells (`Your kg`, `How hard`, `Reps` if changed, `Swap exercise`, and end-of-day check-in).

---

## Recommended Setup: Sign in with Google (Zero Apps Script)

Each client signs in with their own Google account and talks directly to the Google Sheets API. Access is enforced by Google's normal Sheet sharing permissions—no shared client database, no Apps Script per sheet.

### One-Time Setup (Free Google Cloud OAuth Client ID — ~2 minutes)
1. Go to **[Google Cloud Console](https://console.cloud.google.com/)** → create a free project (e.g. `WIBO Gym App`).
2. **Enable the Sheets API:** go to **APIs & Services → Library** → search **Google Sheets API** → click **Enable**.
3. **Configure Audience (OAuth Consent):** go to **Google Auth Platform → Audience** (or *APIs & Services → OAuth consent screen*):
   - Choose **External** (stay in **Testing** mode — no Google review required).
   - Under **Test users**, add your email (and any clients' Google emails, up to 100).
4. **Create Web Client ID:** go to **Google Auth Platform → Clients → Create Client**:
   - Application type: **Web application**
   - **Authorized JavaScript origins:** add `https://mestela.github.io` (or your hosted domain)
   - Click **Create** and copy the **Client ID** (`...apps.googleusercontent.com`).

### Connect Your Phone
1. Open the app (`https://mestela.github.io/wibo-hevy/`), tap **⚙︎**, paste your **Google Sheet URL** and **Client ID**, and tap **Sign in with Google**.
2. *(Optional for trainers)* Hardcode `DEFAULT_GOOGLE_CLIENT_ID` inside `index.html` once, then just send each client a link with their own Sheet ID:
   ```
   https://mestela.github.io/wibo-hevy/?sheet=YOUR_SHEET_ID
   ```
   They tap the link → **Add to Home Screen** → tap **Sign in with Google** at the start of a workout.

---

## Alternative: Apps Script Bridge (`Code.gs`)
If you prefer not to create a Google Cloud Client ID, `Code.gs` is also included and supported via the **Apps Script URL** tab in **⚙︎ Settings**.
