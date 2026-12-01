# Architecture note

## The product slice I chose

The brief covers editing, upload, sharing and persistence. The real risk in a shared-document tool is not missing features. It's **people losing work or seeing things they shouldn't**. So I put the depth into:

1. **Trustworthy saving.** Autosave with a visible state, Ctrl/⌘+S, retry when offline, a warning before closing with unsaved edits, and **optimistic concurrency** so two editors can never silently overwrite each other.
2. **Correct access control.** One authorization checkpoint, three clear roles, no information leaks, and permission changes that take effect live.
3. **An import path that keeps structure.** Real `.docx` / `.md` files come in with headings, emphasis and lists intact, and all imported HTML is sanitized.

I kept everything else deliberately thin (see *Deliberate cuts*).

## Shape of the system

```
Browser (React + TipTap)  ──JSON/cookie──▶  Express API (TypeScript)  ──SQL──▶  Postgres
  autosave, conflict UI,                      zod validation,                     PGlite (embedded) locally
  presence polling                            requireRole() on every doc route,   and in tests; hosted
                                              sanitize on every write             Postgres in production
```

**One deployable unit.** Express serves `/api/*` and the built SPA, so reviewers get one URL with no CORS setup and same-site cookies.

### Persistence: Postgres everywhere, zero setup locally

- `db.ts` exposes a single `Db` interface (`query`, `transaction`) with two adapters: **PGlite** (Postgres compiled to WASM) and **node-postgres**.
- Locally and in tests, PGlite runs in-process, so `npm install && npm run dev` just works and tests use a real Postgres engine, not mocks or SQLite.
- In production, `DATABASE_URL` points at hosted Postgres. Same SQL dialect, so there's no "works locally, breaks in prod" gap. A test suite runs the production adapter over the real wire protocol.
- *Rejected:* SQLite on the host's disk. Free hosts have ephemeral filesystems, so data would vanish on redeploy or sleep, and reviewers couldn't trust persistence.

Schema: `users`, `sessions`, `documents (owner_id, title, content_html, version, updated_by)`, `document_shares (document_id, user_id, role ∈ {viewer, editor})`. Ownership is a column, not a share row, so a document can never be left without an owner.

### Document format: sanitized HTML

The editor emits HTML, and imports (mammoth for `.docx`, marked for `.md`) produce HTML. Storing HTML keeps both paths identical and makes export trivial. Every write goes through an **allow-list sanitizer** matching exactly what the editor can render (scripts, event handlers and styles other than `text-align` are stripped). TipTap re-parses content through its schema on load as a second layer.
*Rejected:* storing ProseMirror JSON. It's cleaner for future real-time collaboration, but converting imported HTML to JSON on the server needs a DOM, which adds complexity with no benefit for this slice.

### Concurrency: version compare-and-swap

Each document has a `version`. A content save sends `baseVersion` and runs `UPDATE … WHERE id = $1 AND version = $2`. If no row matches, someone else saved first, and the API returns **409** with who changed it. The client keeps the user's text and offers **Load their version** or **Keep mine & overwrite**. Renames don't bump the version, so they never cause conflicts.

### Access control

`requireRole(db, docId, userId, minRole)` is the only gate, and every document route calls it first.
- No access → **404**, not 403, so document ids can't be probed.
- Insufficient role → **403** with a human-readable reason.
- Owner: everything. Editor: edit content and title. Viewer: read and export. Collaborators can remove themselves.
- Document ids are 72-bit random, so links aren't guessable.

### Presence and live updates without websockets

While a doc is open, the client sends a heartbeat every 4s. The response returns who else is here, the current `version`, the title and **the caller's current role**. That one call provides presence avatars, automatic refresh when you're idle and someone else saved, and live role changes. Presence is stored in a small Postgres table (rows are ephemeral and expire after 15s), so it stays correct on serverless hosts where requests hit different instances.
*Tradeoff:* polling every 4s is simple but not instant; at larger scale this would become websockets plus Redis or `LISTEN/NOTIFY`.

### Auth

Seeded demo accounts with real password checks (scrypt). Sessions are random tokens stored **hashed** in Postgres and set as `httpOnly`, `SameSite=Lax` cookies (`Secure` in production). SameSite=Lax plus JSON-only mutation endpoints covers CSRF at this scale. Login errors never reveal whether an email exists.

### Validation and errors

`zod` validates every request body, and a central error handler turns validation, upload (size/type), conflict and unexpected errors into a consistent `{ error: { code, message } }` shape. The client turns those into inline messages or toasts. Upload limits: 4 MB and one file, checked by extension and content (binary text and corrupt `.docx` are rejected with 415/422).

### Frontend

React + Vite + TipTap v3. The save state machine lives in refs (`versionRef`, `savingRef`, `pendingRef`, `conflictRef`) so callbacks registered once (editor events, intervals) never see stale state, and saves are serialized: one request in flight, with a follow-up queued if the user kept typing. The editor route is lazy-loaded, which cut the initial JS from 230 KB to 91 KB gzipped. The layout is responsive down to phone width.

## Deliberate cuts

| Cut | Why |
|---|---|
| Real-time co-editing (CRDT/OT, live cursors) | The biggest single cost in the brief. Conflict detection plus presence and idle sync gives safe multi-user editing for a fraction of the effort. |
| Sign-up and password reset | Seeded accounts with one-click login make sharing faster to review. The auth model (hashed sessions, scrypt) is real, so sign-up is a small addition. |
| Comments, suggestions, version history | Strong next features, but each one is only as good as the save model underneath, so I built that first. |
| Images and tables in documents | They need upload storage and schema work. Text structure covers the brief's formatting requirements. |
| Email invites and link sharing ("anyone with the link") | Sharing goes to existing teammates, which fits an internal tool. |

## What I'd build next (2–4 hours)

1. **Version history:** snapshot on save (throttled), list and restore. The `version` column is already in place.
2. **Comments** anchored to text ranges, with a sidebar.
3. **Real-time co-editing** with Yjs + websockets (TipTap has first-class support), keeping today's conflict path as a fallback.
4. Rate-limit login, add sign-up, and add Playwright to CI.
