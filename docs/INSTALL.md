# Office BOX – Installation & Running Guide (localhost)

This guide gets Office BOX running on your own computer in about 5 minutes. It covers Windows, macOS and Linux. You also run the same app on your phone.

---

## 1. Prerequisites

| Tool | Version | Needed for | Check |
|------|---------|-----------|-------|
| **Node.js** | **22.13 or newer** (LTS 22 or 24 recommended) | Running the app (uses the built-in `node:sqlite` database) | `node -v` |
| **npm** | comes with Node.js | Installing packages | `npm -v` |
| **Git** | any recent | Downloading the code | `git --version` |
| Python 3.10+ *(optional)* | – | Only to re-render the kitchen/walkthrough videos | `python --version` |

> No database server, Docker or cloud account is required. The database is a single SQLite file that the app creates automatically.

### Install Node.js
- **Windows:** download the LTS installer from <https://nodejs.org>, or run `winget install OpenJS.NodeJS.LTS`.
- **macOS:** `brew install node@22`, or use the installer from nodejs.org.
- **Linux (Ubuntu/Debian):** use [nvm](https://github.com/nvm-sh/nvm): `nvm install 22 && nvm use 22`.

---

## 2. Get the code

```bash
git clone https://github.com/pankaj99com/OB.git
cd OB/app
```

## 3. Install dependencies

```bash
npm install
```

This installs three runtime packages: `express`, `qrcode` and `jsqr`. Expect it to take about 10 seconds.

> **Windows PowerShell error "running scripts is disabled"?** Use `npm.cmd install` instead, or run the commands from **Command Prompt**. You can also allow scripts for your user only with `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

## 4. Start the app

```bash
npm start
```

You should see:

```
Office BOX running on http://localhost:3000
```

Open **<http://localhost:3000>** in Chrome, Edge, Firefox or Safari.

On the first start, the app creates `app/data/officebox.db` and fills it with demo data. That includes 24 dishes, demo members, dieticians, a kitchen lead, delivery partners, sample lab reports, payments and today's orders.

To stop the app, press **Ctrl + C** in the terminal.

## 5. Log in with the demo accounts

Every demo account uses the password **`demo123`**. You can also click a demo button on the login page.

| Role | Email | Try this |
|------|-------|----------|
| Member (subscriber) | `rahul@demo.in` | Home → **Track & watch kitchen video**, upload a lab report, chat with the dietician |
| Member (pay per meal) | `arjun@demo.in` | Menu → **Pay & book** → Plan & Payments → subscribe → receipts |
| Member (peanut allergy) | `sneha@demo.in` | See peanut dishes blocked on the menu |
| Dietician | `priya@officebox.in` | Open Rahul → review reports, approve/block dishes, generate a plan |
| Dietician (other team) | `kavya@officebox.in` | Open member `OB-2471` → access is denied and the attempt is logged |
| Kitchen lead | `kitchen@officebox.in` | Start batch → QA → **Scan station** (try *Wrong box*) → dispatch → print labels |
| Delivery partner | `driver@officebox.in` | Go on duty → **Scan box & deliver** with OTP **4821** |
| Admin | `admin@officebox.in` | Revenue, **Pricing** editor, payments, SMS/WhatsApp log, audit trail |

## 6. Run the automated tests

```bash
npm test
```

Expected result: **`# tests 20  # pass 20  # fail 0`**. The tests use a temporary database, so your demo data is not touched.

---

## 7. Open it on your phone (same Wi-Fi)

1. Find your computer's IP address:
   - **Windows:** run `ipconfig` and look for `IPv4 Address`, for example `192.168.1.25`.
   - **macOS/Linux:** run `ipconfig getifaddr en0` or `hostname -I`.
2. On the phone, open `http://192.168.1.25:3000`.
3. Install it as an app:
   - **Android (Chrome):** menu → *Install app*.
   - **iPhone (Safari):** *Share* → *Add to Home Screen*.
4. If the page doesn't load, allow **Node.js** through the firewall. On Windows, choose *Private networks*.

> **Camera features need HTTPS.** QR scanning and batch-video recording use the camera, and phone browsers only allow the camera on `https://` or `localhost`. For quick phone testing, use a tunnel:
> ```bash
> npx localtunnel --port 3000        # or: cloudflared tunnel --url http://localhost:3000
> ```
> Then open the `https://…` URL it prints. Everywhere else, you can type the box ID manually instead of scanning.

---

## 8. Configuration (optional)

Everything works out of the box in **demo mode**: payments use a simulated checkout, and SMS and WhatsApp messages are recorded in the app only. To use real providers, create `app/.env` from the template:

```bash
cp .env.example .env        # Windows: copy .env.example .env
```

| Variable | Purpose | Default |
|----------|---------|---------|
| `PORT` | HTTP port | `3000` |
| `APP_URL` | Public URL used in SMS/WhatsApp links | `http://localhost:3000` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Live Razorpay checkout (use `rzp_test_…` keys first) | demo checkout |
| `RAZORPAY_WEBHOOK_SECRET` | Verifies `POST /api/payments/webhook` | webhook disabled |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Twilio account | demo log |
| `TWILIO_SMS_FROM` | SMS sender number or DLT sender ID | – |
| `TWILIO_WHATSAPP_FROM` | e.g. `whatsapp:+14155238886` (sandbox) | – |
| `OB_DB` | Path of the SQLite file | `app/data/officebox.db` |
| `OB_MEDIA` | Folder for batch videos and lab-report uploads | `app/media` |

`npm start` loads `.env` automatically. Restart after any change. **Admin → Overview** shows whether each integration is **LIVE** or **DEMO**.

> Never commit `.env`. It is already listed in `.gitignore`.

---

## 9. Common tasks

| Task | Command |
|------|---------|
| Start | `npm start` |
| Use another port | `PORT=4000 npm start` (PowerShell: `$env:PORT=4000; npm start`) |
| Run tests | `npm test` |
| See the project story + live change history | Open <http://localhost:3000/story> |
| List commits not yet in the changelog | `npm run changelog` (add `-- --write` to append them under `[Unreleased]`) |
| **Reset demo data** | Stop the app, delete `app/data/` and `app/media/uploads/`, then `npm start` again |
| Change prices | Log in as admin → **Pricing** (or edit `DEFAULT_SETTINGS` / `DISH` in `db.js` before the first start) |
| Replace a food photo | Overwrite the file with the same name in `app/public/img/dishes/` |
| Replace a kitchen video | Kitchen console → batch → **Record** or **Upload** (MP4/WebM) |

### Re-render the videos (optional)

```bash
pip install pillow numpy imageio-ffmpeg playwright edge-tts
python -m playwright install chromium
python video-src/render_videos.py                 # kitchen batch videos  -> app/media/videos/
cd video-src/walkthrough
python capture.py   # needs the app running on port 3100 (see the top of capture.py)
python voice.py     # Indian-English narration (en-IN-PrabhatNeural, needs internet)
python render.py    # -> Office_BOX_Journeys_Walkthrough.mp4
```

---

## 10. Troubleshooting

| Problem | Fix |
|---------|-----|
| `Error: No such built-in module: node:sqlite` | Your Node is too old. Install **22.13+** and check with `node -v`. |
| `ExperimentalWarning: SQLite is an experimental feature` | Harmless. `npm start` already hides it. |
| `EADDRINUSE: address already in use :::3000` | Another app is using port 3000. Stop it or use `PORT=4000 npm start`. |
| `npm` blocked in PowerShell | Use `npm.cmd …` or Command Prompt (see step 3). |
| Login page loads but shows a spinner | Do a hard refresh (Ctrl+Shift+R). The service worker may be serving an old cached copy. |
| Phone can't open the site | Check you're on the same Wi-Fi, use the PC's IP (not `localhost`), and allow Node.js through the firewall. |
| Camera / QR scan doesn't start | Use HTTPS (a tunnel) or `localhost`, and allow camera permission. You can always type the box ID instead. |
| "Payment could not be verified" | Live Razorpay keys don't match, or you're using test keys with a live order. Check `.env` and restart. |
| SMS/WhatsApp status `failed` | See the error column in **Admin → SMS & WhatsApp**. Common causes: the number isn't verified on a Twilio trial, the WhatsApp sandbox hasn't been joined, or India DLT isn't registered. |
| Want a clean slate | Delete `app/data/` and `app/media/uploads/`, then restart. |

Next: read the **[Project documentation](./PROJECT.md)** for the architecture, technology stack, data model and API.
