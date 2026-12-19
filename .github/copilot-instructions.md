# Copilot instructions – Office BOX

## Track every change
- Every change to this repository (code, docs, media, configuration) **must** add a short, user-facing bullet to `CHANGELOG.md` under `## [Unreleased]`, in the matching `### Added` / `### Changed` / `### Fixed` / `### Removed` / `### Security` group (Keep a Changelog format).
- When the user asks for a release, rename `[Unreleased]` to the next SemVer version with today's date (`## [0.7.0] - YYYY-MM-DD`), add a one-line italic summary (`_…_`) under the heading, and start a fresh empty `[Unreleased]` section.
- `app/public/story.html` (`/story`) renders `CHANGELOG.md` live, so keep the headings in that format. Do not hand-edit the change list in the HTML.
- Before committing, run `npm run changelog` in `app/` to see commits not yet recorded.

## Project conventions
- App lives in `app/` (Node.js 22.13+, Express 4, built-in `node:sqlite`, vanilla-JS PWA in `app/public/`). See `docs/PROJECT.md`.
- Run `npm test` in `app/` after any change to `server.js`, `db.js` or `integrations.js`. All tests must pass.
- Brand colours: teal `#008080`, dark teal `#004F55`, orange `#F28C28`.
- Never commit `.env`, `app/data/`, `app/media/uploads/` or files over 100 MB.
- Commit as the repository owner (`pankaj99com`), with the `Co-authored-by: Copilot` trailer.
