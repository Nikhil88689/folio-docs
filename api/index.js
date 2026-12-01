// Vercel serverless function entry. The real code lives in server/src/vercel.ts and is bundled
// by esbuild into dist/vercel/handler.mjs (npm run build:vercel; see vercel.json for routing).
// Loaded lazily so a failure to load is reported as a JSON error instead of an opaque crash.
let handlerPromise;

export default async function handler(req, res) {
  try {
    handlerPromise ??= import('../dist/vercel/handler.mjs').then((m) => m.default);
    const fn = await handlerPromise;
    return fn(req, res);
  } catch (err) {
    handlerPromise = undefined;
    console.error('[folio] failed to load server', err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    // Details go to the function logs only; the client gets a generic message.
    res.end(JSON.stringify({ error: { code: 'boot_failed', message: 'The server failed to start. Please try again shortly.' } }));
  }
}
