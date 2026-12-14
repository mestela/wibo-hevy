# Deploying Your Own WIBO Web App (Vercel + Google Sheets)

Total time: ~5 minutes. Cost: \$0 on Vercel Hobby + Google Cloud free tier.

---

## Step 1: Google Cloud (Service Account + Email-Only Sign-In)
1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a project (e.g. `wibo-app`).
2. **Enable the Sheets API:** **APIs & Services → Library** → search **Google Sheets API** → click **Enable**. *(Don't skip this — without it, login works but every Sheet read/write returns 500.)*
3. **Create the bot Service Account:**
   * Go to **IAM & Admin → Service Accounts → Create Service Account** (name it `wibo-bot`) → **Done**.
   * Click into `wibo-bot@...` → **Keys → Add Key → Create new key → JSON** (downloads a `.json` file).
4. **Create the Email-Only Google Sign-In Client ID:**
   * Go to **Google Auth Platform → Overview** (click **Get started** if first time: App name `WIBO`, External, your email).
   * Go to **Clients → Create client**:
     * Application type: **Web application**
     * **Authorized JavaScript origins:** `https://<your-project>.vercel.app` *(exact origin, no trailing slash — update if you add a custom domain later)*.
   * Copy the **Client ID** (`...apps.googleusercontent.com`).
5. **Allow your clients to sign in:**
   * On **Google Auth Platform → Audience**, leave it in **Testing** mode (no Branding form or Google review needed!) and add client Gmail addresses under **Test users** (up to 100 users).
   * *(If you later attach a custom domain like `app.wiboperformance.com` and exceed 100 clients, fill out minimal Branding and click **Publish app**.)*

---

## Step 2: Share Each Client's Google Sheet With the Bot
1. Open the client's WIBOPERFORMANCE Google Sheet → click **Share**.
2. Add your Service Account email (`wibo-bot@<project>.iam.gserviceaccount.com`) as **Editor**.
3. Copy the spreadsheet ID (the long string between `/d/` and `/edit` in the URL).

---

## Step 3: Deploy on Vercel (Free Hobby Tier)
1. Fork/clone this repo to your GitHub account.
2. In [Vercel](https://vercel.com), connect your GitHub account (`vercel.com/account/login-connections`) and **Import** the repo.
   * Framework Preset: **Other** (no build command, no output directory).
   * Under **Settings → Deployment Protection**, ensure Vercel Authentication is set to **Preview deployments only** (not Production).
3. Add these **Environment Variables** under **Project → Settings → Environment Variables** (Production, Preview, Development):
   * `GOOGLE_SERVICE_ACCOUNT_JSON` *(Sensitive)* — paste the full contents of the downloaded `.json` key file.
   * `GOOGLE_CLIENT_ID` *(Plain)* — paste the `...apps.googleusercontent.com` Client ID.
   * `SESSION_SECRET` *(Sensitive)* — any random 64-char hex string.
   * `CLIENTS_JSON` *(Sensitive)* — JSON mapping each client's email (lowercase) to their Sheet ID:
     ```json
     {"client@gmail.com":"1AbCdEfGhIjKlMnOpQrStUvWxYz"}
     ```
4. Redeploy (or push a commit). Your app is live at:
   * `https://<your-project>.vercel.app/dial` *(one-thumb Dial view)*
   * `https://<your-project>.vercel.app/` *(compact List view)*

---

## Step 4: Install on Client iPhones / Androids
* **iPhone:** Open the link in **Safari** → tap **`···` → Share** → scroll down (**View More** if needed) → **Add to Home Screen** (ensure **"Open as Web App"** is ON) → **Add**.
* **Android:** Open in **Chrome** → tap the **Install app** prompt (or `⋮` → **Add to Home Screen**).
* Open the icon → tap **Sign in → Sign in with Google**. Stays logged in for 90 days!
