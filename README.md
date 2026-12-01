# Folio — a lightweight collaborative document editor

A focused, full-stack slice of a Google Docs–style tool: rich-text documents with autosave, file import, and owner/editor/viewer sharing, backed by Postgres.

**Live demo:** **https://folio-docs-five.vercel.app** · **Walkthrough video:** **https://www.loom.com/share/a3fc70c99b3247b98eed143791eac3c4**

| Demo account | Email | Password |
|---|---|---|
| Alice Chen (Product Lead) | `alice@folio.test` | `demo1234` |
| Bob Martins (Engineer) | `bob@folio.test` | `demo1234` |
| Carol Diaz (Designer) | `carol@folio.test` | `demo1234` |

The login screen has one-click buttons for each account. **To test sharing, open the app as Alice in one window and as Bob in an incognito/private window.**

> Hosted free on Vercel + Neon. The first request after a quiet spell can take a few seconds while the database wakes up.

![Home](docs/screenshots/02-home.png)

---

## What you can do

| Area | What works |
|---|---|
| **Documents** | Create, rename (inline title or from the card menu), edit, delete. Autosaves ~1s after you stop typing; **Ctrl/⌘+S** saves immediately. A save indicator shows *Saving… / Saved / Not saved — retrying*. |
| **Rich text** | Bold, italic, underline, strikethrough, inline code, links, Heading 1–3, bulleted & numbered lists, quotes, dividers, text alignment, undo/redo. Markdown shortcuts work too (`# `, `- `, `1. `, `> `). |
| **File import** | **`.txt`, `.md`, `.docx` (max 4 MB).** Drop a file anywhere on the home screen (or click *Import a file*) to turn it into a **new document**, or use *⋮ → Import file into document* to insert it **at the cursor** of an open document. Headings, bold/italic and lists are preserved. Other types are rejected with a clear message. Sample files are in [`samples/`](samples). |
| **Sharing** | Every document has one **owner**. The owner shares by email as **Can edit** or **Can view**, changes roles, or revokes access. Home has **All / Owned by me / Shared with me** tabs; shared docs are badged with the owner and your role. Viewers get a read-only editor. Collaborators can leave a doc. |
| **Collaboration signals** | Avatars show **who else has the doc open**. Changes from others are pulled in automatically while you're idle, role changes apply live (e.g. upgrade Bob to editor and his editor unlocks within seconds), and if two people edit at once the second save gets a **conflict banner** instead of silently overwriting. |
| **Export** | Download as Markdown or HTML, or Print / Save as PDF (print styles show only the page). |
| **Persistence** | Postgres. Documents, formatting (sanitized HTML), shares and sessions survive refreshes and restarts. |

## Run locally

Requirements: **Node.js 22.12+** (tested on 22 and 24). Nothing else — no database install.

```bash
npm install
npm run dev          # API on :3000 + Vite on :5173 → open http://localhost:5173
```

Without `DATABASE_URL`, the server uses **embedded Postgres (PGlite)** stored in `./.data/` and seeds the demo accounts on first boot. Delete `.data/` to reset.

Production-style run (one process serves the API and the built app):

```bash
npm run build
npm start            # http://localhost:3000
```

To use a real Postgres instead: `DATABASE_URL=postgres://… npm start` (see [`.env.example`](.env.example)).

### Tests

```bash
npm test             # 18 API/integration tests (Vitest + Supertest, real Postgres engine, no mocks)
npm run typecheck    # strict TypeScript, server + client
```

The tests cover permissions end to end (owner / editor / viewer / no access), version-conflict detection, HTML sanitization, input validation, `.md` / `.txt` / `.docx` import, bad and corrupt uploads, and the production `node-postgres` adapter over the real Postgres wire protocol, including reconnecting after the database drops connections.

There is also a two-user browser test (Alice and Bob in separate Chrome sessions) covering the main flows: `pip install playwright && python e2e/two_user_flow.py http://localhost:3000 e2e/shots`.

> **Windows tip:** if `npm test` says *"Vitest failed to find the runner"*, your terminal opened the folder with a lowercase drive letter (`c:\…`). `cd C:\path\to\project` (uppercase) and run it again. This is a known Vitest issue on Windows.

## Deploy

The live demo runs entirely on free tiers with no credit card: **Vercel** (hosting) + **Neon** (serverless Postgres).

1. **Database:** create a free project at [neon.com](https://neon.com) and copy its connection string (`postgresql://…neon.tech/…?sslmode=require`).
2. **App:** [vercel.com/new](https://vercel.com/new) → import this GitHub repo. [`vercel.json`](vercel.json) already holds the build settings; before deploying, add the environment variables `DATABASE_URL` (the Neon string) and `DEMO_MODE=true`.
3. On the first request the app creates its tables and seeds the demo accounts.

How it maps to serverless: Vercel serves the built React app from its CDN and routes `/api/*` to one function ([`api/index.js`](api/index.js) → `server/src/vercel.ts`, bundled with esbuild so it loads on any Node runtime) that reuses the same Express app. Presence is kept in Postgres, not memory, so it is correct across function instances. Request bodies are capped at 4.5 MB on Vercel, hence the 4 MB upload limit. Neon pauses idle compute, and the connection pool handles the dropped connections (covered by a test).

**Anywhere else:** the [`Dockerfile`](Dockerfile) builds a single image; set `DATABASE_URL` (Neon and Supabase free tiers work), or mount a volume at `/app/.data` to use embedded Postgres.

## Project layout

```
server/src/
  index.ts           boot: pick DB, migrate, seed, serve
  vercel.ts          serverless entry (used by api/index.js)
  app.ts             Express app factory (used by tests too)
  db.ts              Db interface + PGlite and node-postgres adapters + schema
  access.ts          getRole / requireRole: the single authorization checkpoint
  auth.ts            scrypt passwords, hashed session tokens, cookie middleware
  routes/            auth, documents (CRUD, import, shares, presence), users
  lib/               HTML sanitizer, file → HTML conversion, ids
  presence.ts        "who's here" tracker (Postgres-backed)
server/test/         API + Postgres adapter tests
client/src/
  pages/             LoginPage, HomePage, DocumentPage (editor, autosave, conflicts)
  components/        Toolbar, ShareDialog, UI primitives
  api.ts             typed fetch client with consistent error handling
docs/                architecture note, AI workflow note, screenshots
```

## More detail

- [Architecture note](docs/ARCHITECTURE.md): what I prioritized, the tradeoffs, and what's next
- [AI workflow note](docs/AI_WORKFLOW.md)
- [Submission checklist](SUBMISSION.md)
