// Local preview without a Vercel account: serves the page and the /api functions.
// Uses an in-memory list unless the Upstash env vars are set.  Run: npm run dev
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";

process.env.MEMORY_STORE ??= "1";
const root = new URL("..", import.meta.url).pathname;
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" };
const routes = { "/api/items": "../api/items.js", "/api/lists": "../api/lists.js" };

http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (routes[u.pathname]) {
    const { default: handler } = await import(routes[u.pathname]);
    let raw = ""; for await (const c of req) raw += c;
    req.query = Object.fromEntries(u.searchParams);
    try { req.body = raw ? JSON.parse(raw) : undefined; } catch { req.body = undefined; }
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (o) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(o)); return res; };
    return handler(req, res);
  }
  // same rewrite as vercel.json: /l/<id> serves the page
  const file = u.pathname === "/" || u.pathname.startsWith("/l/") ? "index.html" : u.pathname.slice(1);
  if (!(file in { "index.html": 1, "app.js": 1, "style.css": 1 })) { res.statusCode = 404; return res.end("Not found"); }
  res.setHeader("Content-Type", types[extname(file)]);
  res.end(await readFile(join(root, file)));
}).listen(process.env.PORT || 3000, () => console.log("http://localhost:" + (process.env.PORT || 3000)));
