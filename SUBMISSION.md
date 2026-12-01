# Submission — Folio (AI-Native Full Stack Developer Assignment)

**Candidate:** Nikhil Pratap Singh

| | |
|---|---|
| **Google Drive folder** | https://drive.google.com/drive/folders/10J-8fpQVn5wXyxgl9Yn0cVhW0o4wIUHK?usp=sharing |
| **Source (GitHub)** | https://github.com/Nikhil88689/folio-docs |
| **Live product** | **https://folio-docs-five.vercel.app** (free tier: the first request after a quiet spell can take a few seconds while the database wakes) |
| **Walkthrough video** | **https://www.loom.com/share/a3fc70c99b3247b98eed143791eac3c4** (also in `VIDEO_URL.txt`) |
| **Test accounts** | `alice@folio.test` · `bob@folio.test` · `carol@folio.test`. Password for all: **`demo1234`**. The login page also has one-click buttons. |
| **Fastest sharing test** | Window 1: sign in as Alice. Private window: sign in as Bob. Alice opens a doc → **Share** → `bob@folio.test`. Bob sees it under **Shared with me**. |

## What's included

| Path | Contents |
|---|---|
| `README.md` | Overview, demo accounts, local setup / run / test / deploy instructions |
| `docs/ARCHITECTURE.md` | Architecture note: priorities, tradeoffs, deliberate cuts, next steps |
| `docs/AI_WORKFLOW.md` | AI workflow note: tools, speedups, output changed or rejected, verification |
| `SUBMISSION.md` | This file |
| `VIDEO_URL.txt` | Walkthrough video link |
| `docs/screenshots/` | 11 screenshots of every main flow (desktop and mobile) |
| `server/` | Express + TypeScript API, Postgres data layer, auth, sharing, import |
| `server/test/` | 18 automated tests (Vitest + Supertest, real Postgres engine) |
| `client/` | React + Vite + TipTap frontend |
| `e2e/two_user_flow.py` | Two-user browser end-to-end test (Playwright) |
| `samples/` | Example `.md`, `.txt` and `.docx` files for trying import |
| `vercel.json`, `api/` | Vercel deployment config (the live demo runs on Vercel + Neon, both free) |
| `render.yaml`, `Dockerfile`, `scripts/` | Alternative deploy paths: Render blueprint, container image |
| `.github/workflows/ci.yml` | CI: typecheck, tests, build, and a load check of the serverless bundle |

## Status

### Working end to end
- Create, rename, edit, delete documents. Autosave with a visible state, Ctrl/⌘+S, offline retry, and a warning before closing with unsaved changes.
- Rich text: bold, italic, underline, strikethrough, code, links, H1–H3, bulleted and numbered lists, quotes, dividers, alignment, undo/redo.
- Import `.txt` / `.md` / `.docx` as a new document (drag & drop or picker) or into an open document at the cursor. Unsupported, corrupt and oversized files are rejected with clear messages.
- Sharing: a single owner, invite by email as **Can edit** or **Can view**, change role, revoke, leave. Separate **Owned by me** and **Shared with me** views, with role badges.
- Stretch work: role-based permissions, presence avatars, live sync while idle, version-conflict protection, export to Markdown / HTML / PDF (print).
- Persistence in Postgres, so refreshes and restarts keep everything, formatting included.

### Incomplete or deliberately out of scope
- No real-time character-by-character co-editing. Simultaneous edits are detected and resolved through a conflict prompt instead of merged.
- No sign-up or password reset (seeded accounts only); no comments, version history, images or tables.
- Presence updates by polling (about 4s), not instantly pushed.

### Next 2–4 hours
1. Version history (throttled snapshots with restore), built on the existing `version` column.
2. Comments anchored to text selections.
3. Real-time co-editing with Yjs + websockets, keeping the conflict path as a fallback.
4. Sign-up, login rate limiting, and Playwright in CI.
