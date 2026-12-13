# WIBO Hevy-Style Web App (Google Sheets Backend)

A mobile-first, Hevy-inspired web UI built directly on top of the **WIBOPERFORMANCE** Google Sheet.

Every formula in `Calc`, `Setup`, `Library`, and `Week 1..14` stays untouched—the Sheet still does all autoregulation, target-weight math, warm-ups, and swap load scaling. This app only reads evaluated cells and writes to your exact input cells (`Your kg`, `How hard`, `Reps` if changed, `Swap exercise`, and end-of-day check-in).

---

## Try It Right Now (Demo Mode)

Just double-click `index.html` (or serve it locally). It opens pre-loaded with **Week 1** and **Week 2** so you can test the iPhone feel, RPE picker, rest timer, and exercise swap sheet immediately.

---

## Connect to Your Google Sheet (2 Minutes)

### Step 1: Add the Apps Script bridge to the Sheet
1. Open the Google Sheet → **Extensions → Apps Script**.
2. Replace everything in `Code.gs` with the contents of [`Code.gs`](./Code.gs).
3. Click **Deploy → New deployment**:
   - Type: **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
4. Click **Deploy**, authorize once, and copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).

### Step 2: Pick how you want to host the frontend

#### Option A — Best iPhone experience (Fullscreen PWA, no Google banner)
1. Drag the folder containing `index.html` onto **[Netlify Drop](https://app.netlify.com/drop)** (or push to GitHub Pages / Cloudflare Pages).
2. Open the Netlify URL on your iPhone in **Safari**.
3. Tap **⚙︎** in the top-right → paste your **Web app URL** → **Save & Connect**.
4. Tap Safari's **Share → Add to Home Screen**. It now opens fullscreen like Hevy.

*(Tip: Once you like it, paste the Web app URL into `DEFAULT_API_URL` inside `index.html` so you never have to enter it again.)*

#### Option B — Zero external hosting (everything lives inside Google Sheets)
1. In Apps Script, click **+** → **HTML**, name it `Index` (capital `I`), and paste `index.html` into it.
2. Click **Deploy → Manage deployments → Edit → New version → Deploy**.
3. Open the Web app URL directly on your phone.

---

## Maintaining With Claude or Gemini
Because the entire app is just **two self-contained files** (`Code.gs` and `index.html`) with no build step or frameworks, your trainer can paste `index.html` into Claude or Gemini and ask for tweaks like:
- *"Add a plate calculator modal next to barbell exercises"*
- *"Show an exercise history sparkline when I tap an exercise title"*
- *"Make the default rest timer 2 minutes for main lifts and 60s for accessories"*
