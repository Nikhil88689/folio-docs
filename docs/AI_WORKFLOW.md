# AI workflow note

## Tools

- **Claude Code** (Anthropic, Claude Opus model) as an agentic pair programmer in VS Code. It wrote most of the code and ran builds, tests and browser checks, with me directing scope and reviewing the results.
- **Playwright (Python)** with real Chrome to verify the UI end to end, and screenshots to review the visual result.

## Where AI materially sped things up

- **Scaffolding and boilerplate:** the Express app, typed API client, zod schemas, CSS system and React components took minutes instead of hours. That left time for the parts that need judgment: the save/conflict model and access control.
- **Test writing:** the integration tests for permission flows (owner / editor / viewer / no access) and import edge cases were quick to produce and then tighten.
- **Unfamiliar APIs:** TipTap v3 changed several APIs from v2. Instead of trusting memory, the AI read the installed type definitions (`useEditorState`, `@tiptap/extensions`, StarterKit options) before writing editor code.
- **Verification at scale:** a two-user Playwright script (Alice and Bob in separate browser sessions) checked sharing, live role changes, presence, live sync and the conflict banner on every iteration, which would be slow to repeat by hand.

## AI output I changed or rejected

| What was generated | What happened | Why |
|---|---|---|
| A test assertion written as `.expect(404).catch(() => {})` for "viewer can't delete" | Rejected in review and replaced with a strict `.expect(403)` | Swallowing the failure made the test unable to fail, and 404 was the wrong expectation (a viewer knows the doc exists). |
| `editor.setEditable(...)` used with defaults | Fixed to `setEditable(x, false)` | Screenshot review showed **"Editing…"** on a freshly opened doc. TipTap v3 emits an update event on that call, which triggered a pointless autosave cycle. |
| Postgres SSL rule "SSL unless localhost" | Replaced with an explicit rule (public host → SSL, private/internal host → no SSL), a `DATABASE_SSL` override and a unit test | The first version would have broken Render's internal database URLs (`dpg-xxxx-a`) at deploy time. |
| Embedded-database startup code | Fixed to create the data folder first | The first time the app ran from a clean folder (`npm run dev`), it crashed: PGlite won't create nested directories. Earlier runs had used folders that already existed, so the bug only showed up when actually launching the app the way a reviewer would. |
| Postgres connection pool with no `error` listener | Added a listener, plus a test that kills the database under a live pool | Serverless Postgres (Neon) drops idle connections, and without a listener Node crashes the server. I confirmed the test **fails without the fix** ("Connection terminated unexpectedly") before keeping it. |
| Serverless function shipped as plain `tsc` output | Rejected for an esbuild bundle, plus a CI guard | The first Vercel deploy crashed on load with an opaque `FUNCTION_INVOCATION_FAILED`. I made the entry point catch load errors and report them, which showed `sanitize-html` (CommonJS) `require()`-ing the ESM-only `htmlparser2` 12. That only works on Node 22.12+, and local and CI runs used newer Node, so only a real deploy could surface it. The first fix, pinning `engines` to `>=22.12`, **did not work** on Vercel. I reproduced the failure locally with `node --no-experimental-require-module`, then bundled the function with esbuild so the CJS/ESM mix is resolved at build time on any runtime. CI now loads the bundle under that same flag, so this regression fails the build instead of the live site. |
| Mobile document header | Reworked | An automated overflow check at 390px showed the header pushing the avatar off-screen. |
| Storing documents on SQLite on local disk | Rejected for Postgres + embedded PGlite | Free hosts have ephemeral disks, so persistence would have broken in the live demo. |
| Storing ProseMirror JSON | Rejected for sanitized HTML | Imports produce HTML on the server, and converting to JSON there needs a DOM. HTML keeps one path and makes export trivial. |
| A single 725 KB JavaScript bundle | Editor route lazy-loaded | Initial load dropped from 230 KB to 91 KB gzipped, so the login and home screens don't download the editor. |

## How I verified correctness, UX and reliability

1. **Automated tests (18):** API integration tests against a real Postgres engine (PGlite), covering permissions, 409 conflicts, sanitization (`<script>` and `onerror` stripped), validation, and `.md` / `.txt` / `.docx` / corrupt / unsupported imports. A second suite runs the **production `node-postgres` adapter over the Postgres wire protocol**, so the deployed configuration is tested and not just the local one, including recovery when a serverless database drops idle connections.
2. **Two-user browser E2E** in real Chrome (`e2e/two_user_flow.py`): create → format → reload and check every mark/list persisted → privacy (Bob gets "can't open") → share as viewer → read-only editor → presence → live upgrade to editor → Bob edits and Alice receives it → simultaneous edits trigger the conflict banner → import → bad file rejected → mobile layout has no horizontal overflow.
3. **Manual edge cases with curl:** a real `.docx` built from raw OOXML, a corrupt `.docx` (422), a 6 MB file (413), wrong password (generic 401).
4. **Visual review:** screenshots at desktop and 390px width, checked for layout, hierarchy and state clarity (save indicator, role badges, banners). Issues found this way were fixed and re-tested.
5. **Strict TypeScript** on both server and client, plus a CI workflow that runs typecheck, tests and build.

The rule I followed: **AI output is a draft until a test, a type check or a screenshot proves it.**
