# Office BOX – Web & Mobile App

Dietician-planned meals delivered in ID-tagged lunch boxes, with a cooking video for every batch and a health portal.
One codebase runs as a **website** on desktop and as an **installable mobile app (PWA)** on Android and iOS.

## Run it

Requires Node.js 22.13 or newer. No other database or service is needed; the app uses the built-in SQLite.

```powershell
cd app
npm install
npm start          # http://localhost:3000
npm test           # 20 API tests: QA-01 … QA-09 from the blueprint + payments, OTP delivery, driver app
```

**On a phone:** connect it to the same Wi-Fi network and open `http://<your-PC-IP>:3000`. Then choose **Add to Home screen**. Camera features (recording batch videos, scanning QR labels) need HTTPS when the app is not on `localhost`. That is automatic once the app is deployed (for example to Azure App Service).

## Demo logins (password `demo123`)

| Role | Email | What to try |
|------|-------|-------------|
| Member (blood sugar) | rahul@demo.in | Home → **Track & watch kitchen video**, upload a lab report, try ordering a locked dish |
| Member (PCOS, peanut allergy) | sneha@demo.in | Menu blocks peanut dishes; pay-per-meal |
| Member (pay per meal) | arjun@demo.in | Menu → **Pay & book** (checkout) → Plan & Payments → subscribe to the monthly plan → receipts |
| Dietician | priya@officebox.in | Members → open Rahul → approve/block dishes, review reports, generate plan, chat |
| Dietician (other team) | kavya@officebox.in | Open by ID `OB-2471` → access denied and the attempt is logged |
| Kitchen | kitchen@officebox.in | Start batch → QA sign-off → Record/Upload video → Scan station (try **Wrong box**) → Dispatch to a delivery partner → Print labels |
| Delivery partner | driver@officebox.in | Go on duty (live location) → Scan box & deliver with the member's OTP (Rahul's OTP is **4821**) → Report issue |
| Admin | admin@officebox.in | Revenue, **Pricing** editor, Payments + receipts, SMS & WhatsApp log, Audit trail |

## Pricing (editable in Admin → Pricing, all incl. 5% GST)

| Plan | Price | What it covers |
|------|-------|----------------|
| Dietician Monthly Plan | ₹11,999 / month | The entire month: 26 lunches (Mon–Sat) auto-scheduled by the dietician, consults, swaps (≈ ₹462/lunch) |
| Hybrid | ₹12,999 / month | Entire month scheduled + unlimited approved swaps + priority chat (≈ ₹500/lunch) |
| Choose Your Meals | ₹400 – ₹600 / meal | Price per dish (simple veg ₹400, paneer ₹470–500, fish/chicken ₹540–600) |

Deliveries run Monday to Saturday.

## Payments, SMS/WhatsApp and delivery app

Each integration runs **live** when its keys are set, and in **demo mode** otherwise. In demo mode everything still works end to end: payments use a simulated checkout, and messages are logged in the app. Copy [.env.example](./.env.example) to `.env`, fill in the keys, and restart (`npm start` loads `.env`).

- **Razorpay** (UPI, cards, netbanking). The server creates the Razorpay order, the app opens Razorpay Checkout, and the server checks the HMAC signature before confirming. A webhook (`/api/payments/webhook`) confirms payments even if the browser closes. Cancelling a paid meal triggers an automatic refund. Every payment gets a GST receipt.
  - Unpaid pay-per-meal orders never reach the kitchen.
  - Paying for a monthly plan schedules the whole month straight away.
- **Twilio SMS and WhatsApp.** Messages go out for these events: welcome, payment receipt, cooking started (with a kitchen-video link), out for delivery (with partner name, phone and **delivery OTP**), delivered, delivery issues, report reviewed, new recommendation, dietician reply and refund. Members can switch SMS or WhatsApp off. Business-initiated WhatsApp messages outside the 24-hour window need Meta-approved templates. For India SMS, register the sender and templates on DLT.
- **Delivery-partner app** (the same PWA; log in as a driver).
  - The partner goes on duty to share live GPS, which the member sees on a map with a call button.
  - The kitchen assigns the partner at the dispatch scan.
  - To complete a delivery, the partner must scan the **right box** *and* enter the **member's OTP**. The GPS location is recorded.
  - Partners can report issues (for example, reception closed), and the member is notified.
  - Each partner only sees their own deliveries.

## Features mapped to the blueprint

- **Dietician-planned meals.** 24 dishes across 12 condition categories. Rules apply per member: category, dietician approve/block, veg/non-veg and allergies. The monthly plan generator only uses allowed dishes.
- **Three subscription models.** Dietician monthly plan, choose-your-meals, and hybrid (plan plus approved swaps), all with real pricing and payments.
- **Two ID-tagged boxes per member.** Boxes are named `OB-1234-A` and `OB-1234-B`. Labels have a QR code and print in a printer-ready layout.
- **ID scan at packing, dispatch and doorstep.** A box only moves forward if its ID matches the order. Wrong boxes are rejected and logged. The doorstep scan happens in the delivery-partner app; it requires the member's OTP and records the GPS location.
- **Video of every batch.** The kitchen records from the tablet camera or uploads a file. Each member sees the video for the batch their meal came from, and only that one.
- **Health portal.** Members upload lab reports (PDF/JPG/PNG up to 10 MB, checked by file content, so a renamed .exe is rejected) with version history. It also has marker trends, dietician recommendations and secure chat.
- **Governance.** Consent is captured at sign-up. Access is role-based, and dieticians only see their own members. Every report view, plan edit (with before/after values), scan and denial is audited. The medical disclaimer is shown on member screens.

## Food photos

All 24 dish photos in `public/img/dishes/` are brand-free AI-generated images of each dish in the Office BOX teal lunch box. To use real photography, replace a file with one of the same name.

## Kitchen videos

The two sample batch videos (`media/videos/B-1219-03.mp4`, `B-1219-04.mp4`) show the whole chain: the chef cooking, portioning and weighing, then printing and applying ID labels with the member's box ID. The last step is the dispatch scan. The second video shows a **wrong box being caught** before the correct box is packed. Regenerate them with `python ../video-src/render_videos.py`.

The kitchen scenes are AI-generated illustrations for the demo. Replace them with real camera recordings from your kitchen; the **Record** and **Upload** buttons in the kitchen console already support this.

## Project layout

```
app/
  server.js          REST API (auth, menu rules, orders, payments, kitchen, scans, driver app, reports, media, audit)
  integrations.js    Razorpay + Twilio clients (live when keys are set, demo otherwise)
  db.js              SQLite schema + demo seed data
  public/            Front-end SPA + PWA (index.html, js/app.js, css/app.css, sw.js, manifest)
  media/videos/      Batch videos (served only to authorised users)
  media/uploads/     Lab reports (served only to the member, their dietician and admin)
  test/api.test.js   API tests
```
