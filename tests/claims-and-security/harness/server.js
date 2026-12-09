// Prototype of Ringi's local server, for stage 4 track V3 (C1, C2).
// Shown with the harness: this is prototype code, not the wallet.
// Node built-ins only. Run the attack tests with:  node --test attack-tests.js
'use strict';
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');

const DEFAULT_PORT = 38472;          // see V3-localhost.md for how the default was chosen
const FALLBACK_COUNT = 9;            // DEFAULT_PORT+1 .. DEFAULT_PORT+9, then an OS-assigned port
const BIND = '127.0.0.1';            // never 0.0.0.0, never ::

function rand(n) { return crypto.randomBytes(n).toString('hex'); }
function safeEq(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function tryListen(server, port) {
  return new Promise((resolve, reject) => {
    const onErr = (e) => { server.removeListener('listening', onOk); reject(e); };
    const onOk = () => { server.removeListener('error', onErr); resolve(server.address().port); };
    server.once('error', onErr); server.once('listening', onOk);
    server.listen({ port, host: BIND, exclusive: true });
  });
}
// Is the thing on this port another Ringi instance? (read-only probe, Host header set correctly)
function probeRingi(port) {
  return new Promise((resolve) => {
    const r = http.request({ host: BIND, port, path: '/.well-known/ringi', method: 'GET',
      headers: { Host: `127.0.0.1:${port}` }, timeout: 800, agent: false }, (res) => {
      let b = ''; res.on('data', (d) => { b += d; if (b.length > 2000) res.destroy(); });
      res.on('end', () => { try { const j = JSON.parse(b); resolve(j && j.app === 'ringi'); } catch { resolve(false); } });
    });
    r.on('error', () => resolve(false)); r.on('timeout', () => { r.destroy(); resolve(false); });
    r.end();
  });
}

async function startServer(opts = {}) {
  const preferred = opts.port === undefined ? DEFAULT_PORT : opts.port;
  const log = opts.log || (() => {});
  const state = {
    apiToken: rand(32),                       // issued at each launch
    launchCodes: new Map(),                   // one-time, 60 s
    sessions: new Set(),
    instance: rand(8),
    failures: 0,
    proposals: [],
  };
  const issueLaunchCode = () => { const c = rand(24); state.launchCodes.set(c, Date.now() + 60_000); return c; };

  let port = null;                            // set after listen
  const allowedHosts = () => new Set([`127.0.0.1:${port}`, ...(opts.extraHosts || []).map((h) => h.toLowerCase())]);
  const origin = () => `http://127.0.0.1:${port}`;

  function send(res, code, body, headers = {}) {
    const h = Object.assign({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      // No Access-Control-Allow-* header is ever sent: browsers then block cross-origin reads.
    }, headers);
    res.writeHead(code, h);
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  }
  const deny = (res, code, why) => { state.failures++; log(`deny ${code} ${why}`); send(res, code, { error: why }); };

  function cookieSession(req) {
    const m = /(?:^|;\s*)ringi_session=([0-9a-f]+)/.exec(req.headers.cookie || '');
    return m && state.sessions.has(m[1]) ? m[1] : null;
  }

  const server = http.createServer((req, res) => {
    // 1. Host allowlist. Exactly one Host header (Node joins duplicates with ", " so they fail the match).
    // Node keeps only the first of two Host headers, so count them in the raw header list.
    const hostCount = req.rawHeaders.filter((v, i) => i % 2 === 0 && v.toLowerCase() === 'host').length;
    const host = String(req.headers.host || '').toLowerCase();
    if (hostCount !== 1 || !allowedHosts().has(host)) return deny(res, 421, 'host not allowed');

    // 2. Browsers tell the server what kind of request this is. Refuse anything not same-origin or user-typed.
    const sfs = req.headers['sec-fetch-site'];
    if (sfs && sfs !== 'same-origin' && sfs !== 'none') return deny(res, 403, 'cross-site request');

    // 3. No CORS: preflights are refused outright.
    if (req.method === 'OPTIONS') return deny(res, 403, 'no cross-origin access');

    const url = new URL(req.url, origin());
    const stateChanging = !['GET', 'HEAD'].includes(req.method);

    // 4. Origin must match exactly on every state-changing request. Missing or "null" is refused.
    if (stateChanging && req.headers.origin !== origin()) return deny(res, 403, 'origin not allowed');

    // Public, read-only, no secrets: lets a second launch find a running instance.
    if (req.method === 'GET' && url.pathname === '/.well-known/ringi') {
      return send(res, 200, { app: 'ringi', instance: state.instance });
    }
    // One-time launch code -> session cookie.
    if (req.method === 'GET' && url.pathname === '/__ringi/launch') {
      const code = url.searchParams.get('code') || '';
      const exp = state.launchCodes.get(code);
      state.launchCodes.delete(code);
      if (!exp || exp < Date.now()) return deny(res, 401, 'launch code invalid or used');
      const sid = rand(24); state.sessions.add(sid);
      return send(res, 302, '', { Location: '/', 'Set-Cookie': `ringi_session=${sid}; HttpOnly; SameSite=Strict; Path=/` });
    }

    // 5. Everything else needs the session cookie ...
    if (!cookieSession(req)) return deny(res, 401, 'no session');

    if (req.method === 'GET' && url.pathname === '/') {
      return send(res, 200,
        `<!doctype html><meta charset=utf-8><meta name="ringi-token" content="${state.apiToken}"><title>Ringi</title>`,
        { 'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" });
    }

    // 6. ... and the per-launch token in a header, on every /api route, reads included.
    if (url.pathname.startsWith('/api/')) {
      if (!safeEq(req.headers['x-ringi-token'] || '', state.apiToken)) return deny(res, 401, 'bad token');
      if (stateChanging && !/^application\/json(;|$)/i.test(req.headers['content-type'] || '')) {
        return deny(res, 415, 'json only');          // blocks form posts and text/plain tricks
      }
      if (req.method === 'GET' && url.pathname === '/api/state') return send(res, 200, { proposals: state.proposals.length });
      if (req.method === 'POST' && url.pathname === '/api/propose') {
        let b = ''; req.on('data', (d) => { b += d; if (b.length > 1e6) req.destroy(); });
        req.on('end', () => { state.proposals.push(b); send(res, 201, { ok: true, n: state.proposals.length }); });
        return;
      }
    }
    return deny(res, 404, 'not found');
  });

  // Port selection: preferred, then a short fixed run above it, then any free port.
  let chosen = null, reused = null;
  const tries = preferred === 0 ? [0] : [preferred, ...Array.from({ length: FALLBACK_COUNT }, (_, i) => preferred + 1 + i), 0];
  for (const p of tries) {
    try { chosen = await tryListen(server, p); break; }
    catch (e) {
      if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e;
      if (p !== 0 && await probeRingi(p)) { reused = p; break; }   // already running: open it instead of starting a second
    }
  }
  if (reused) return { reused: true, port: reused, origin: `http://127.0.0.1:${reused}` };
  port = chosen;
  return {
    reused: false, server, port, origin: origin(), state,
    launchUrl: () => `${origin()}/__ringi/launch?code=${issueLaunchCode()}`,
    close: () => new Promise((r) => server.close(r)),
  };
}

module.exports = { startServer, DEFAULT_PORT, BIND };

if (require.main === module) {
  startServer({ log: (l) => console.error(l) }).then((s) => {
    if (s.reused) { console.log(`Ringi is already running: ${s.origin}`); process.exit(0); }
    console.log(`Open: ${s.launchUrl()}`);   // the API token itself is never printed
  });
}
