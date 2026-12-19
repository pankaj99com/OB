# Office BOX – Project Documentation

> **Eat Right For Your Report. Live Light Every Day.**
> Dietician-planned, doctor-guided meals delivered in ID-tagged lunch boxes, with a cooking video for every batch.

| | |
|---|---|
| **Product** | Office BOX: a health-focused meal subscription service with a member health portal |
| **Channels** | Website (desktop) + installable mobile app (PWA for Android and iOS), from a single codebase |
| **Users** | Members, dieticians, kitchen staff, delivery partners, admin/operations |
| **Status** | Working MVP. Payments and SMS/WhatsApp run in demo mode until provider keys are added. |
| **Repository** | <https://github.com/pankaj99com/OB> |
| **Run it** | See [INSTALL.md](./INSTALL.md) |

---

## 1. Problem & solution

Many working adults manage blood sugar, cholesterol, thyroid, blood pressure, PCOS or fatty liver while juggling busy schedules. Office BOX turns daily food into part of the treatment plan:

| Need | How Office BOX solves it |
|------|--------------------------|
| Food that matches my lab results | The dietician reviews uploaded reports and sets the member's menu category and per-dish rules. Allergies are always enforced. |
| Trust in the kitchen | Every cooking batch is **recorded on video**, linked to ingredient lot, core temperature, portion weight and QA sign-off. |
| The right meal to the right person | Each member gets **two ID-tagged boxes** (`OB-1234-A/B`). Boxes are **QR-scanned at packing, dispatch and doorstep**, and doorstep delivery also needs a **4-digit OTP**. |
| Progress tracking | A health portal with lab reports, marker trends, recommendations and dietician chat |
| Flexible buying | Dietician Monthly Plan, Hybrid plan, or pay per meal |

---

## 2. Architecture

### 2.1 High-level view

```mermaid
flowchart LR
  subgraph Clients["Clients – one PWA, role-based screens"]
    M["📱 Member<br/>web + mobile"]
    DT["🩺 Dietician<br/>web"]
    K["👩‍🍳 Kitchen<br/>tablet"]
    DR["🛵 Delivery partner<br/>mobile"]
    AD["📊 Admin<br/>web"]
  end

  subgraph Server["Node.js server (app/server.js)"]
    API["Express REST API<br/>/api/*"]
    AUTH["Auth & RBAC<br/>session tokens"]
    RULES["Meal-rules engine<br/>category · approve/block · veg · allergies"]
    PAY["Payments<br/>orders · subscriptions · refunds"]
    NOTIF["Notifications<br/>SMS + WhatsApp"]
    MEDIA["Media gateway<br/>auth-gated video & reports"]
    AUDIT["Audit logger"]
  end

  DB[("SQLite<br/>node:sqlite<br/>data/officebox.db")]
  FS[("File storage<br/>media/videos · media/uploads")]
  RZP["Razorpay<br/>UPI · cards · netbanking"]
  TW["Twilio<br/>SMS · WhatsApp"]
  OSM["OpenStreetMap<br/>live map"]

  Clients -- "HTTPS JSON + static files" --> API
  API --> AUTH --> RULES
  API --> PAY --> RZP
  RZP -- "webhook" --> PAY
  API --> NOTIF --> TW
  API --> MEDIA --> FS
  API --> AUDIT
  RULES & PAY & NOTIF & AUDIT --> DB
  M -. "map tiles" .-> OSM
```

### 2.2 Architectural style

| Decision | Choice | Why |
|----------|--------|-----|
| App shape | **Modular monolith**: one Node.js process serving the API and the front end | Simple to run, deploy and debug for an MVP; modules can be split into services later |
| Front end | **Vanilla-JS single-page app + PWA** (no framework, no build step) | Instant start, tiny footprint, installable on phones, works offline for the app shell |
| API | **REST/JSON** under `/api`, role checks on every route | Easy to consume from any future native app |
| Data | **Embedded SQLite** (`node:sqlite`), WAL mode, foreign keys on | Zero setup locally; switch to PostgreSQL/Azure SQL for production scale |
| Files | Local folders behind **auth-gated** endpoints | Videos and lab reports are never public URLs |
| Integrations | Adapter module (`integrations.js`) that runs **LIVE** when keys exist, **DEMO** otherwise | The whole product is testable without accounts or money |

### 2.3 Request lifecycle

```mermaid
sequenceDiagram
  participant B as Browser / PWA
  participant E as Express
  participant A as auth(roles)
  participant H as Route handler
  participant D as SQLite
  participant L as Audit log
  B->>E: GET /api/reports?member=5  (Authorization: Bearer token)
  E->>A: look up session token
  A->>D: SELECT user FROM sessions
  A-->>E: 401 if missing · 403 if role not allowed
  E->>H: req.user
  H->>H: assertMemberAccess(user, member)<br/>member=self · dietician=assigned · admin
  alt not allowed
    H->>L: ACCESS_DENIED
    H-->>B: 403
  else allowed
    H->>D: query
    H->>L: REPORT_VIEW / PLAN_EDIT … (before/after)
    H-->>B: 200 JSON
  end
```

---

## 3. Technology stack

| Layer | Technology | Notes |
|-------|-----------|-------|
| Runtime | **Node.js 22.13+** | Uses built-in `node:sqlite`, `node:test`, `fetch`, `crypto` |
| Web framework | **Express 4** | Routing, JSON/raw body parsing, static files |
| Database | **SQLite** via `node:sqlite` | 17 tables, WAL journaling; schema migrations run automatically at startup (`ensureColumn`) |
| Front end | **HTML5 + CSS3 + vanilla JavaScript (ES2022)** | Hash-router SPA in `public/js/app.js`; responsive layout with a sidebar on desktop and a bottom tab bar on mobile |
| Mobile | **Progressive Web App**: `manifest.webmanifest` + service worker (`sw.js`) | Installable, offline app shell; health data is never cached |
| Fonts / UI | Google **Poppins**, custom design system (teal `#008080`, dark teal `#004F55`, orange `#F28C28`) | Matches the brand guide |
| QR codes | **qrcode** (server-side SVG labels), **jsQR** (in-browser camera decoding) | Box labels encode `OB-1234-A` |
| Camera / video | `getUserMedia`, `MediaRecorder` | Recording batch videos and scanning QR codes from the browser |
| Location & maps | Geolocation API, **OpenStreetMap** embed | Driver live location and the member tracking map |
| Charts | Hand-rolled **SVG** line charts | HbA1c, fasting sugar, LDL trends |
| Payments | **Razorpay** Orders API + Checkout.js + HMAC-SHA256 signature + webhooks + refunds | Demo checkout when no keys are set |
| Messaging | **Twilio** Messages API for SMS and WhatsApp | Demo log when no keys are set |
| Security | `crypto.scrypt` password hashing, random 256-bit session tokens, timing-safe comparisons, magic-byte file checks | See §8 |
| Testing | **node:test** + `fetch` against an in-process server | 20 API tests covering blueprint QA-01…QA-09 plus payments, OTP and the driver app |
| Media tooling *(offline)* | **Python**: Pillow, NumPy, imageio-ffmpeg (FFmpeg/H.264), Playwright, edge-tts (`en-IN-PrabhatNeural`) | Renders the kitchen videos and the narrated walkthrough |
| Imagery | AI-generated, brand-free dish photos and kitchen scenes | To be replaced with real photography before launch |

Runtime dependencies are deliberately minimal: **`express`, `qrcode`, `jsqr`**.

---

## 4. Repository structure

```
OB/
├─ README.md
├─ CHANGELOG.md               ← every change, by version (rendered live on /story)
├─ .github/copilot-instructions.md ← "log every change" rule for contributors & Copilot
├─ docs/
│  ├─ INSTALL.md              ← installation & running guide
│  └─ PROJECT.md              ← this document
├─ app/                       ← the product
│  ├─ server.js               ← REST API, RBAC, rules engine, payments, kitchen, driver, admin
│  ├─ db.js                   ← SQLite schema, migrations, demo seed data, menu + prices
│  ├─ integrations.js         ← Razorpay + Twilio adapters (live/demo)
│  ├─ scripts/changelog.js    ← `npm run changelog`: commits not yet in CHANGELOG.md
│  ├─ package.json            ← scripts: start, test, changelog
│  ├─ .env.example            ← provider keys template
│  ├─ public/                 ← front end (served statically)
│  │  ├─ index.html
│  │  ├─ story.html           ← "how Office BOX came to life" + live change history (/story)
│  │  ├─ js/app.js            ← SPA: all screens for 5 roles
│  │  ├─ css/app.css          ← design system + responsive/mobile + print (labels)
│  │  ├─ sw.js, manifest.webmanifest
│  │  └─ img/                 ← logo, icons, dishes/*.jpg (24 photos)
│  ├─ media/
│  │  ├─ videos/              ← batch videos (auth-gated)
│  │  └─ uploads/             ← lab reports (auth-gated, git-ignored)
│  ├─ data/                   ← SQLite file (created at runtime, git-ignored)
│  └─ test/api.test.js
├─ design/                    ← static HTML design mockup + screenshots
└─ video-src/                 ← kitchen video renderer + walkthrough (capture, voice, render)
```

---

## 5. Roles & journeys

| Role | Main screens | Key capabilities |
|------|-------------|------------------|
| **Member** | Home, Menu, My Meals, Order tracking, Health, Dietician chat, Plan & Payments, SMS & WhatsApp, Profile | Sign up with consent, upload reports, see trends, order within rules, pay or subscribe, watch the batch video, live tracking + OTP, receipts, notification preferences |
| **Dietician** | My Members, Member record (health, menu rules, meals, chat), Notifications | Review reports, add metrics and recommendations, set category, approve/block dishes, generate plans. **Assigned members only.** |
| **Kitchen** | Today's Batches, Scan Station, Print Labels | Start batch (chef + lot), QA sign-off (≥ 75 °C + weight), record/upload video, pack and dispatch scans, assign a delivery partner, print QR labels |
| **Delivery partner** | My Deliveries, Notifications | Go on duty (live GPS), call/navigate, **scan box + OTP** to deliver, report issues |
| **Admin** | Overview, Pricing, Payments, SMS & WhatsApp, Audit Trail | Revenue and KPIs, edit plan/dish prices, view payments and receipts, message log, integration status, full audit |

### 5.1 Order lifecycle (state machine)

```mermaid
stateDiagram-v2
  [*] --> awaiting_payment: pay-per-meal order
  [*] --> placed: subscriber order / plan generated
  awaiting_payment --> placed: payment verified
  awaiting_payment --> cancelled: member cancels
  placed --> cancelled: member cancels (auto-refund if paid)
  placed --> cooking: kitchen starts batch (member notified)
  cooking --> qa_passed: QA ≥ 75 °C + weight
  qa_passed --> packed: ID scan matches (pack)
  packed --> dispatched: ID scan + partner assigned (OTP sent)
  dispatched --> delivered: box scan + correct OTP (GPS saved)
  delivered --> [*]
```

A **wrong box** scan at any stage is rejected, logged in `scans` and `audit`, and never changes the order state. Unpaid orders never appear in the kitchen.

### 5.2 Delivery handover (sequence)

```mermaid
sequenceDiagram
  participant K as Kitchen
  participant S as Server
  participant M as Member
  participant P as Delivery partner
  K->>S: scan OB-2471-A (dispatch, partner=Suresh)
  S->>S: box matches member? status=packed?
  S->>S: generate OTP, status=dispatched
  S-->>M: SMS + WhatsApp: "Out for delivery with Suresh · OTP 4821"
  S-->>P: "New delivery ORD-1042"
  P->>S: live location every 20 s
  M->>S: open order → map + OTP + call button
  P->>S: scan box + OTP at door (+GPS)
  alt wrong box or wrong OTP
    S-->>P: rejected (logged)
  else both correct
    S->>S: status=delivered, location saved
    S-->>M: "Delivered ✓ box OB-2471-A"
  end
```

### 5.3 Payment flow (Razorpay)

```mermaid
sequenceDiagram
  participant U as Member app
  participant S as Server
  participant R as Razorpay
  U->>S: POST /api/orders or /api/subscriptions
  S->>R: create order (amount, receipt)
  S-->>U: checkout {key, order_id, amount}
  U->>R: Checkout.js (UPI / card / netbanking)
  R-->>U: payment_id + signature
  U->>S: POST /api/payments/:id/verify
  S->>S: HMAC-SHA256(order_id|payment_id) == signature?
  S->>S: mark paid → order placed / subscription active + month scheduled
  S-->>U: receipt (GST breakup)
  R-->>S: webhook payment.captured (backup confirmation)
```

---

## 6. Data model

17 tables in SQLite. Core relationships:

```mermaid
erDiagram
  users ||--o{ sessions : has
  users ||--o{ orders : "member places"
  users ||--o{ orders : "driver delivers"
  users ||--o{ lab_reports : uploads
  users ||--o{ metrics : has
  users ||--o{ recommendations : receives
  users ||--o{ messages : chats
  users ||--o{ subscriptions : buys
  users ||--o{ payments : makes
  users ||--o{ notifications : receives
  users ||--o| driver_locations : shares
  users }o--|| users : "assigned dietician"
  menu_items ||--o{ orders : "dish"
  menu_items ||--o{ member_item_rules : "approve/block"
  users ||--o{ member_item_rules : "for member"
  batches ||--o{ orders : "cooked in"
  menu_items ||--o{ batches : "dish"
  orders ||--o{ scans : "ID scans"
  payments ||--o| orders : "pays"
  payments ||--o| subscriptions : "pays"
```

| Table | Purpose | Key columns |
|-------|---------|-------------|
| `users` | All roles in one table | `role`, `member_code` (OB-1234), `conditions`, `allergies`, `category`, `plan_model`, `dietician_id`, `consent_at`, `notify_sms/whatsapp`, scrypt `salt`/`hash` |
| `sessions` | Login tokens | `token` (256-bit random), `user_id` |
| `menu_items` | 24 dishes | `category`, `veg`, `kcal`, `protein`, `fibre`, `tags`, `price`, `image` |
| `member_item_rules` | Dietician approve/block per member | `member_id`, `item_id`, `allowed` |
| `orders` | One lunch per member per day | `code`, `date`, `box_code`, `status`, `batch_id`, `driver_id`, `otp`, `payment_id`, `delivered_location` |
| `batches` | Cooking runs | `code` (B-MMDD-NN), `chef`, `lot`, `core_temp`, `weight_g`, `qa_by`, `video` |
| `scans` | Every ID scan / delivery issue | `stage` (pack/dispatch/deliver/attempt), `scanned`, `result`, `location` |
| `lab_reports` | Uploaded reports | `stored` (random file name), `mime`, `version`, `reviewed_by` |
| `metrics` | HbA1c, LDL, etc. | `name`, `value`, `unit`, `date` |
| `recommendations`, `messages` | Dietician advice and chat | `member_id`, `body` |
| `subscriptions` | Monthly plans | `model`, `amount`, `start_date`, `end_date`, `status` |
| `payments` | Every payment | `purpose` (order/subscription), `amount`, `provider`, `provider_order_id`, `provider_payment_id`, `status`, `refund_id` |
| `notifications` | SMS/WhatsApp log | `channel`, `to_addr` (E.164), `event`, `body`, `status`, `provider_sid` |
| `driver_locations` | Latest GPS per partner | `lat`, `lng`, `at` |
| `settings` | Editable prices | `price_dietician_month`, `price_hybrid_month`, `meals_per_month`, `gst_pct` |
| `audit` | Governance trail | `user_id`, `action`, `entity`, `detail` (before/after JSON), `at` |

---

## 7. API reference (summary)

All endpoints are JSON under `/api`. Authenticate with the `Authorization: Bearer <token>` header (`?t=` is accepted for `<video>`/file links).

| Area | Endpoints | Roles |
|------|-----------|-------|
| Auth | `POST /auth/register` · `POST /auth/login` · `POST /auth/logout` · `GET/PUT /me` · `GET /meta` | public / any |
| Menu & orders | `GET /menu` · `GET/POST /orders` · `GET /orders/:id` · `POST /orders/:id/pay` · `DELETE /orders/:id` | member (dietician/kitchen/driver read with checks) |
| Plans & billing | `PUT /plan` · `POST /plan/generate` · `GET /billing` · `POST /subscriptions` | member |
| Payments | `POST /payments/:id/verify` · `POST /payments/:id/demo-pay` · `POST /payments/webhook` | member / Razorpay (signed) |
| Health | `GET/POST /reports` · `GET /reports/:id/file` · `POST /reports/:id/review` · `GET/POST /metrics` · `GET/POST /recommendations` · `GET/POST /messages` | member, dietician, admin |
| Dietician | `GET /dietician/members` · `GET/PUT /dietician/members/:id` · `PUT …/:id/rules` · `POST …/:id/generate` · `GET /members/lookup` | dietician (admin read) |
| Kitchen | `GET /kitchen/day` · `POST /kitchen/batches` · `POST …/:id/qa` · `POST …/:id/video` · `POST /kitchen/scan` · `GET /kitchen/labels` · `GET /drivers` | kitchen (scan `deliver` = driver) |
| Delivery partner | `GET /driver/deliveries` · `POST /driver/location` · `POST /driver/issue` | driver |
| Media | `GET /media/batch/:id/video` · `GET /media/batch/:id/poster` | kitchen, admin, members/dieticians linked to that batch |
| Notifications | `GET /notifications` | any (own) |
| Admin | `GET /admin/stats` · `GET/PUT /admin/settings` · `GET /admin/payments` · `GET /admin/notifications` · `GET /admin/audit` | admin |

Errors return `{ "error": "human readable message" }` with a meaningful status code: 400 invalid input, 401 not logged in, 402 subscription or payment required, 403 role or ownership denied, 404, 409 conflict, 413 file too large, 415 wrong file type, 422 rule or QA violation, 502 provider error.

---

## 8. Security, privacy & governance

| Control | Implementation |
|---------|---------------|
| Passwords | `scrypt` with a per-user salt; timing-safe comparison |
| Sessions | 256-bit random tokens stored server-side; logout deletes the token |
| Authorization | `auth(...roles)` on every route + `assertMemberAccess()`: members see themselves, dieticians **only assigned members**, admins all. Denials are **audited**. |
| Consent | Registration is refused without explicit health-data consent; `consent_at` is stored |
| Lab-report upload | Max 10 MB; **magic-byte** validation (PDF/PNG/JPEG); EICAR malware test signature rejected; random stored filenames; version history |
| Media access | Videos and reports are streamed only after an ownership check (a member only sees batches containing their meal) |
| Payments | Server-side amounts; Razorpay **HMAC-SHA256** signature verification (timing-safe); signed webhooks; idempotent `markPaid`; no card data touches the server |
| Delivery integrity | Box-ID match at pack, dispatch and doorstep + **OTP** shown only to the member (hidden from kitchen and driver APIs) |
| Audit trail | Logins, report views/reviews, plan edits (before/after), menu rules, scans, mismatches, OTP failures, payments, pricing changes, access denials |
| HTTP headers | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`; `x-powered-by` disabled |
| Secrets | Only via environment variables / `.env` (git-ignored); `.env.example` has no values |
| Medical disclaimer | Shown on member screens and at registration: *dietary support only, not medical treatment* |

---

## 9. Business rules (configurable)

| Rule | Value | Where |
|------|-------|-------|
| Dietician Monthly Plan | ₹11,999 / month (26 lunches Mon–Sat + consults) | Admin → Pricing / `settings` |
| Hybrid Plan | ₹12,999 / month (+ unlimited approved swaps) | Admin → Pricing |
| Pay per meal | ₹400 – ₹600 per dish (incl. 5% GST) | Admin → Pricing / `menu_items.price` |
| Delivery days | Monday – Saturday (no Sunday) | `server.js` `createOrder`, `generatePlan` |
| Booking window | Today up to 30 days ahead; one lunch per day | `createOrder` |
| Plan generation | Only dishes allowed for the member (category, dietician rules, veg, allergies) | `allowedFor()` |
| QA gate | Core temperature ≥ 75 °C and portion weight required | `/kitchen/batches/:id/qa` |
| ID boxes | Two per member: `<member_code>-A` / `-B` | `users.member_code` |
| Notifications | welcome, payment receipt, booked, cooking (video link), dispatched (+OTP), delivered, delivery issue, report reviewed, recommendation, dietician chat, refund | `notify()` calls |

---

## 10. Testing

`npm test` runs 20 end-to-end API tests (`app/test/api.test.js`) against a throw-away database and media folder:

| Area | Covered scenarios |
|------|-------------------|
| Blueprint QA | QA-01 valid upload · QA-02 renamed `.exe` rejected · QA-03 plan respects rules · QA-04 out-of-plan blocked · QA-05/07 ID scans · QA-06 batch ↔ video ↔ QA · QA-08 cross-team denial logged · QA-09 audited before/after |
| Payments | pay-per-meal hidden from kitchen until paid, forged signature rejected, double-pay blocked, subscription schedules the month, refund on cancel, webhook signature |
| Delivery | partner required at dispatch, OTP sent and hidden from kitchen, wrong box / wrong OTP / wrong driver blocked, GPS recorded, live location visible to member |
| Other | consent required, Sunday blocked, role checks, QR labels, admin pricing audited, batch video access control |

---

## 11. Deployment & scaling path

| Stage | Recommendation |
|-------|----------------|
| **Pilot (now)** | One Node.js instance (e.g. **Azure App Service – Linux, Node 22**) + persistent disk for `data/` and `media/`; set `.env` values as App Settings; HTTPS is automatic |
| **Growth** | Move SQLite → **Azure Database for PostgreSQL** or **Azure SQL**; videos and reports → **Azure Blob Storage** (private containers + SAS links); sessions → Redis |
| **Scale** | Multiple instances behind a load balancer; CDN for static assets; background queue (e.g. Azure Service Bus) for notifications and video processing; Application Insights for monitoring |
| **Compliance** | Encrypt at rest (managed DB/Blob encryption), retention policy for batch videos, DPDP Act 2023 consent and deletion requests, FSSAI licence display |

Target non-functionals from the blueprint: **99.5 % monthly uptime**, under **3 s** response at a lunch-time peak of 500 concurrent logins, and maintenance outside meal windows.

---

## 12. Known limitations / next steps

- Payments and SMS/WhatsApp are in **demo mode** until Razorpay and Twilio keys are set. WhatsApp business-initiated messages need **Meta-approved templates**, and India SMS needs **DLT** registration.
- Dish photos and kitchen videos are **AI-generated** and should be replaced with real photography and real batch recordings.
- SQLite and local file storage are suitable for a pilot, not multi-instance production (see §11).
- Not built yet: password reset/OTP login, multi-kitchen and route optimisation, native push notifications, multilingual UI (Hindi and regional), automated lab-report value extraction (OCR).

---

*See also: [Installation & running guide](./INSTALL.md) · [App README](../app/README.md)*
