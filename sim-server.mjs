// Serves the 3D simulator (sim/) and a tiny "who is online" endpoint, with no dependencies.
// Run: node sim-server.mjs [port]   then open http://127.0.0.1:8765
//
// POST /presence        body {id, key, nick, hue, st:{...what this viewer sees}} → {peers:[...everyone else live]}
// POST /presence/leave  body {id, key} → 204 (sent by navigator.sendBeacon when a tab closes)
// The id is public (everyone sees it, it is what you follow). The key is the tab's own secret: the first post with an
// id fixes its key, and only that key can update or remove it. It is never sent to anyone.
// Each browser posts a few times a second while its view moves and every couple of seconds when idle, so one
// request both reports its own view and fetches everyone else's. Nothing is stored on disk.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'sim');
const PORT = +(process.argv[2] || process.env.PORT || 8765);
const STALE = 90000; // ms without a post = gone. Browsers let a background tab post only about once a minute; a closed tab says so itself
const MAX = 80; // viewers kept at once
const MAX_EACH = 12; // of them from one address, so one computer cannot fill the list
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };

const peers = new Map(); // id → { id, key, from, nick, hue, st, t, since }
const sweep = () => { const now = Date.now(); for (const [id, p] of peers) if (now - p.t > STALE) peers.delete(id); };
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').slice(0, n);

const num = (v, lo, hi, d = 0) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const nums = (a, n, lo, hi) => (Array.isArray(a) && a.length === n && a.every(Number.isFinite) ? a.map((v) => num(v, lo, hi)) : null);
// what a viewer sees, field by field: only the known ones, each of the right type and size, reach the other viewers
function cleanState(s) {
  if (!s || typeof s !== 'object') return {};
  const st = {}, c = nums(s.c, 6, -200, 200), w = nums(s.w, 2, 0, 50);
  if (c) st.c = c; if (w) st.w = w;
  for (const k of ['g', 'f', 'a', 'l', 'x', 'h', 'e', 'at']) if (Number.isFinite(s[k])) st[k] = Math.round(num(s[k], 0, 99));
  if (Number.isFinite(s.va)) st.va = num(s.va, 0, 10);
  for (const [k, n] of [['v', 600], ['cu', 1200], ['p', 60], ['tab', 20], ['fol', 40]]) if (typeof s[k] === 'string') st[k] = clean(s[k], n);
  if (Array.isArray(s.fx)) st.fx = s.fx.slice(-40).filter((e) => e && Number.isFinite(e.n) && typeof e.k === 'string' && Array.isArray(e.a)).map((e) => ({ n: e.n, k: e.k.slice(0, 4),
    a: e.a.slice(0, 12).map((v) => (Number.isFinite(v) ? v : typeof v === 'string' ? v.slice(0, 900) : Array.isArray(v) ? v.slice(0, 4).map((x) => num(x, -1e3, 1e3)) : 0)) }));
  return st;
}
// one address: behind a Cloudflare tunnel every request comes from this machine, so its header names the visitor;
// an IPv6 visitor owns a whole /64
function from(req) {
  const a = String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '').slice(0, 45);
  return a.includes(':') && !a.includes('.') ? a.split(':').slice(0, 4).join(':') : a;
}

function body(req, limit = 8192) {
  return new Promise((res, rej) => {
    let b = ''; req.setEncoding('utf8');
    req.on('data', (c) => { b += c; if (b.length > limit) { rej(new Error('too big')); req.destroy(); } });
    req.on('end', () => res(b)); req.on('error', rej);
  });
}
function send(res, code, obj) {
  const s = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(s) });
  res.end(s);
}

async function presence(req, res) {
  let m; try { m = JSON.parse(await body(req)); } catch { return send(res, 400, { error: 'bad body' }); }
  const id = clean(m?.id, 40), key = typeof m?.key === 'string' ? m.key.slice(0, 80) : '';
  if (!id || key.length < 16) return send(res, 400, { error: 'no id or key' });
  sweep();
  const was = peers.get(id), ip = from(req);
  if (was && was.key !== key) return send(res, 403, { error: 'not your id' });
  if (!was && (peers.size >= MAX || [...peers.values()].filter((x) => x.from === ip).length >= MAX_EACH)) return send(res, 503, { error: 'full' });
  const p = { id, key, from: ip, nick: clean(m.nick, 32) || 'Guest', hue: num(+m.hue, 0, 360), st: cleanState(m.st), t: Date.now(), since: was?.since || Date.now() };
  peers.set(id, p);
  const now = Date.now(), list = [...peers.values()];
  send(res, 200, {
    now,
    // who follows whom, so a viewer can be told "2 people are watching your view"
    peers: list.filter((x) => x.id !== id).map((x) => ({ id: x.id, nick: x.nick, hue: x.hue, st: x.st, age: now - x.t, since: x.since })),
    watchers: list.filter((x) => x.st?.fol === id).map((x) => x.id),
  });
}

function serveFile(req, res) {
  let rel; try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(ROOT, path.normalize(rel));
  if (!file.startsWith(ROOT + path.sep) || /(^|[/\\])\./.test(path.relative(ROOT, file))) { res.writeHead(404); return res.end('not found'); }
  fs.stat(file, (err, s) => {
    if (err || !s.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not found'); }
    const lm = s.mtime.toUTCString(), tag = `"${s.size.toString(36)}-${Math.floor(s.mtimeMs).toString(36)}"`;
    // always revalidate: edits show up on the next load, and an unchanged file costs one 304
    const h = { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Last-Modified': lm, ETag: tag, 'Cache-Control': 'no-cache' };
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, h); return res.end(); }
    res.writeHead(200, { ...h, 'Content-Length': s.size });
    if (req.method === 'HEAD') return res.end();
    pipeline(fs.createReadStream(file), res, (e) => { if (e && e.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.log(`${new Date().toISOString()} ${rel}: ${e.code || e.message}`); }); // a failed read ends this one answer, not the server
  });
}

const server = http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  try {
    if (url === '/presence' && req.method === 'POST') return await presence(req, res);
    if (url === '/presence/leave' && req.method === 'POST') { 
      let m; try { m = JSON.parse(await body(req, 400)); } catch { m = null; }
      const p = peers.get(clean(m?.id, 40)); if (p && p.key === m.key) peers.delete(p.id);
      res.writeHead(204); return res.end();
    }
    if (req.method === 'GET' || req.method === 'HEAD') return serveFile(req, res);
    res.writeHead(405); res.end();
  } catch { if (!res.headersSent) { res.writeHead(400); } res.end(); }
});
server.keepAliveTimeout = 65000;
server.listen(PORT, '127.0.0.1', () => console.log(`Open Mangal 3D on http://127.0.0.1:${PORT} (static ${ROOT} + /presence)`));
setInterval(() => { const n = peers.size; sweep(); if (peers.size !== n) console.log(`${new Date().toISOString()} online: ${[...peers.values()].map((p) => p.nick).join(', ') || 'nobody'}`); }, 5000);
