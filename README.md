# Office BOX

Dietician-planned, doctor-guided meals delivered in ID-tagged lunch boxes, with a cooking video for every batch, a health portal, payments, SMS/WhatsApp updates and a delivery-partner app.

📘 **[Installation & running guide](./docs/INSTALL.md)** · 🏗️ **[Project documentation – architecture, tech stack, data model, API, security](./docs/PROJECT.md)** · 📖 **[The story](./app/public/story.html)** (open `/story` in the running app) · 📝 **[Changelog](./CHANGELOG.md)**

> **Tracking changes:** every change adds a line to [`CHANGELOG.md`](./CHANGELOG.md) under `[Unreleased]`. The story page shows it live. Run `npm run changelog` in `app/` to list commits not yet recorded.

| Folder | What's inside |
|--------|---------------|
| [docs/](./docs/) | Installation guide and project documentation |
| [app/](./app/) | The working web + mobile (PWA) app – see [app/README.md](./app/README.md) to run it |
| [design/](./design/) | Clickable HTML design mockup (`design/index.html`) and HD screenshots |
| [video-src/](./video-src/) | Scripts that render the kitchen batch videos and the narrated journeys walkthrough |
| `Office_BOX_Journeys_Walkthrough_720p.mp4` | 8-minute narrated walkthrough of every journey |

## Quick start

```powershell
cd app
npm install
npm start        # http://localhost:3000  (demo logins in app/README.md, password demo123)
npm test
```

The full-HD walkthrough (362 MB) is not in the repository because it is over GitHub's 100 MB file limit. Regenerate it with `video-src/walkthrough` (`python voice.py` then `python render.py`).
