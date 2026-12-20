# Changelog

All notable changes to **Office BOX** are recorded here. The [story page](app/public/story.html) (`/story` in the running app) reads this file live, so every new entry appears there automatically.

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) · Versioning: [SemVer](https://semver.org/).
**Rule:** every change adds a bullet under `[Unreleased]`. On release, rename `[Unreleased]` to the new version and date, and start a fresh `[Unreleased]` section.

## [Unreleased]
_Changes not yet released go here._

### Added
- `story.html`: a page telling how Office BOX came to life, with a live change history read from this file (`/story` in the app, plus an "Our story" link on the login page).
- `CHANGELOG.md` and change tracking: `npm run changelog` lists commits not yet recorded here, and `.github/copilot-instructions.md` asks every contributor (and Copilot) to log each change.
- `GET /changelog.md` endpoint serving this file to the story page.

### Changed
- The delivery area stays Whitefield and Varthur, Bengaluru, with Bengaluru as the default location: a delivery partner's GPS fix (or door-scan location) outside that area is no longer rejected but replaced by the kitchen base at Isha Misty Green, so maps and records always show Bengaluru.
- Kitchen location is now Isha Misty Green, Varthur, Bengaluru: it is shown to delivery partners as the pickup point, the demo partner starts there, and any stored partner location outside Whitefield/Varthur (e.g. a stray GPS fix abroad) is reset to it. Rejected GPS updates now show a message to the partner.
- Service area is now Whitefield and Varthur, Bengaluru only: delivery addresses (sign-up and profile) must be in these areas, delivery-partner GPS outside the area is rejected, and demo members/addresses were moved there.
- Meals are now available all 7 days, Sundays included: ordering, the date picker and generated monthly plans no longer skip Sunday (monthly plan default is now 30 lunches).

### Fixed
- Delivery partner app: a box dispatched by the kitchen now always appears under "My Deliveries" (no longer hidden when the order date isn't today) and the list refreshes within about 8 seconds of the dispatch scan.

## [0.6.0] - 2026-12-19
_Documentation & mobile access._

### Added
- `docs/INSTALL.md`: installation and localhost running guide (prerequisites, demo logins, phone/PWA access, configuration, troubleshooting).
- `docs/PROJECT.md`: architecture, technology stack, data model (17 tables), API reference (53 endpoints), security, business rules, deployment path.
- Guidance for making the repository public and for using the app on a phone (same Wi-Fi or an HTTPS tunnel).

### Fixed
- Corrected the phone access address: use the Wi-Fi IP, not the WSL virtual adapter address.

## [0.5.0] - 2026-12-19
_Code published to GitHub._

### Added
- Repository `pankaj99com/OB` with the app, design mockup, video sources and the 720p walkthrough.
- Root `README.md` and `.gitignore`. The 362 MB 1080p video, `node_modules`, the database, uploads and `.env` are excluded.

## [0.4.0] - 2026-12-19
_Narrated walkthrough video._

### Added
- 8-minute walkthrough of every journey (member, payments, dietician, kitchen, delivery partner, admin), narrated in an Indian-English male voice (`en-IN-PrabhatNeural`), with captions, phone mockups and kitchen clips.
- `video-src/walkthrough/` scripts: `capture.py`, `script.py`, `voice.py`, `render.py`.

### Security
- Scanner screens in the video use a simulated camera; captures that showed the real webcam were deleted.

## [0.3.0] - 2026-12-19
_Pricing, real photos, payments, messaging and the delivery-partner app._

### Added
- Pricing: Dietician Monthly Plan ₹11,999 (entire month, 26 lunches), Hybrid ₹12,999, pay-per-meal ₹400–₹600 incl. 5% GST. Admin → Pricing editor (audited).
- Razorpay payments: order creation, Checkout, HMAC signature check, webhook, automatic refunds, GST receipts. Demo checkout when keys are absent.
- Twilio SMS + WhatsApp notifications for 11 events, with member opt-out. Demo log when keys are absent.
- Delivery-partner app: on-duty live GPS, call and navigate, **box scan + OTP** handover, issue reporting. The member sees the partner on a map.
- 24 brand-free dish photos, one per menu item.
- Admin screens: revenue, payments, SMS & WhatsApp log, integration status.

### Changed
- Doorstep delivery moved from the kitchen scan station to the delivery-partner app.
- New members start on pay-per-meal; monthly plans require payment.

### Fixed
- Deliveries can no longer be booked on Sundays (service runs Monday–Saturday).

## [0.2.0] - 2026-12-19
_First working app._

### Added
- Node.js + Express + SQLite app (web + installable PWA) with five roles: member, dietician, kitchen, admin (and later driver).
- Member portal: lab-report upload (file-type checked), trends, dietician chat, menu with rule engine (category, approve/block, veg, allergies), order tracking.
- Kitchen console: batches, QA sign-off (≥ 75 °C), batch video record/upload, QR ID-label printing, pack/dispatch scans that catch wrong boxes.
- Two AI-rendered kitchen videos showing cooking, portioning, ID labelling and a wrong box being caught.
- Role-based access, audit trail, consent capture, 14 API tests for blueprint QA-01…QA-09.

## [0.1.0] - 2026-12-19
_Design._

### Added
- HD design mockup (`design/index.html`) built from *Office BOX – Business Proposal & Service Blueprint v3.0*: website landing page, member health portal and 8 mobile screens, in brand colours teal `#008080`, dark teal `#004F55` and orange `#F28C28`.
- Vector logo badge (lunch box + ID tag).
