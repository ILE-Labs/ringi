// Attack tests for the V3 prototype local server. Run: node --test attack-tests.js
// Shown with the harness. Requests are raw HTTP so that Host and Origin can be set freely
// (a browser would set them itself; an attacker's page controls only what a browser lets it).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { startServer, DEFAULT_PORT } = require('./server.js');

function req(port, { method = 'GET', path = '/', headers = {}, body, host = '127.0.0.1' } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host, port, method, path, headers, setHost: false, agent: false }, (res) => {
      let b = ''; res.on('data', (d) => (b += d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b }));
    });
    r.on('error', reject); if (body) r.write(body); r.end();
  });
}
const lines = [];
async function launch(extra = {}) {
  const s = await startServer(Object.assign({ port: 0, log: (l) => lines.push(l) }, extra));
  const o = s.origin;
  // legitimate user flow: open the launch URL, get the cookie, read the token from the page
  const l = await req(s.port, { path: new URL(s.launchUrl()).pathname + new URL(s.launchUrl()).search, headers: { Host: `127.0.0.1:${s.port}` } });
  assert.equal(l.status, 302);
  const cookie = l.headers['set-cookie'][0].split(';')[0];
  const page = await req(s.port, { path: '/', headers: { Host: `127.0.0.1:${s.port}`, Cookie: cookie } });
  const token = /name="ringi-token" content="([0-9a-f]+)"/.exec(page.body)[1];
  const H = (extra = {}) => Object.assign({ Host: `127.0.0.1:${s.port}`, Cookie: cookie, 'X-Ringi-Token': token }, extra);
  return { s, o, cookie, token, H };
}

// A stand-in for "some other program already uses the default port". It tracks sockets so it can be torn down.
function squatOn(port, handler) {
  const socks = new Set();
  const srv = (handler ? http.createServer(handler) : net.createServer());
  srv.on('connection', (c) => { socks.add(c); c.on('close', () => socks.delete(c)); });
  return new Promise((resolve) => srv.listen({ port, host: '127.0.0.1' }, () => resolve({ close: () => { for (const c of socks) c.destroy(); srv.close(); } })));
}
const JSONH = { 'Content-Type': 'application/json' };

test('0. baseline: the legitimate flow works (so the denials below mean something)', async () => {
  const { s, o, H } = await launch();
  const g = await req(s.port, { path: '/api/state', headers: H() });
  assert.equal(g.status, 200);
  const p = await req(s.port, { method: 'POST', path: '/api/propose', headers: H({ ...JSONH, Origin: o }), body: '{"x":1}' });
  assert.equal(p.status, 201);
  await s.close();
});

test('1. binds to 127.0.0.1 only', async () => {
  const { s } = await launch();
  assert.deepEqual({ a: s.server.address().address, f: s.server.address().family }, { a: '127.0.0.1', f: 'IPv4' });
  await s.close();
});

test('2. unreachable on every non-loopback interface address of this machine', async () => {
  const { s } = await launch();
  const addrs = [];
  for (const [name, list] of Object.entries(os.networkInterfaces()))
    for (const a of list) if (!a.internal && a.family === 'IPv4') addrs.push([name, a.address]);
  const results = [];
  for (const [name, addr] of addrs) {
    const r = await new Promise((resolve) => {
      const c = net.connect({ host: addr, port: s.port, timeout: 1500 });
      c.on('connect', () => { c.destroy(); resolve('CONNECTED'); });
      c.on('error', (e) => resolve(e.code)); c.on('timeout', () => { c.destroy(); resolve('TIMEOUT'); });
    });
    results.push({ name, addr, result: r });
  }
  console.log('non-loopback interfaces tried:', JSON.stringify(results));
  for (const r of results) assert.notEqual(r.result, 'CONNECTED', `${r.name} ${r.addr} accepted a connection`);
  // IPv6 loopback and the wildcard are not bound either
  const v6 = await new Promise((resolve) => { const c = net.connect({ host: '::1', port: s.port, timeout: 1500 }); c.on('connect', () => { c.destroy(); resolve('CONNECTED'); }); c.on('error', (e) => resolve(e.code)); c.on('timeout', () => resolve('TIMEOUT')); });
  console.log('::1 ->', v6); assert.notEqual(v6, 'CONNECTED');
  await s.close();
});

test('3. OS view: the listening socket is 127.0.0.1:<port> and nothing else', async (t) => {
  const { s } = await launch();
  let out = '';
  try {
    out = process.platform === 'win32'
      ? execFileSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' })
      : execFileSync('ss', ['-ltn'], { encoding: 'utf8' });
  } catch (e) { t.skip('no netstat/ss: ' + e.message); await s.close(); return; }
  const mine = out.split(/\r?\n/).filter((l) => l.includes(`:${s.port} `) && /LISTEN/i.test(l));
  console.log('netstat lines for the port:', JSON.stringify(mine));
  assert.ok(mine.length >= 1);
  // local address is the column right after the protocol; the 0.0.0.0:0 after it is the empty remote end of any listener
  const locals = mine.map((l) => l.trim().split(/\s+/)[process.platform === "win32" ? 1 : 3]);
  console.log("local addresses:", JSON.stringify(locals));
  for (const a of locals) assert.equal(a, `127.0.0.1:${s.port}`);
  await s.close();
});

test('4. DNS rebinding: the page runs on attacker.example but the connection reaches 127.0.0.1', async () => {
  // A rebinding page sends Host: <its own name>. Even with a valid cookie and token (the strongest case) it is refused.
  const { s, cookie, token } = await launch();
  const hosts = [
    `attacker.example:${s.port}`, 'attacker.example', `127.0.0.1.attacker.example:${s.port}`,
    `localhost:${s.port}`, `LOCALHOST:${s.port}`, `127.0.0.1:${s.port + 1}`, '127.0.0.1', `127.0.0.1.:${s.port}`,
    `[::1]:${s.port}`, `0.0.0.0:${s.port}`, `127.0.0.1:${s.port}@attacker.example`, `attacker.example#127.0.0.1:${s.port}`,
    `127.0.0.1:${s.port}, attacker.example`, '',
  ];
  const seen = [];
  for (const h of hosts) {
    const r = await req(s.port, { path: '/api/state', headers: { Host: h, Cookie: cookie, 'X-Ringi-Token': token } });
    seen.push([h, r.status]);
    assert.equal(r.status, 421, `Host ${JSON.stringify(h)} got ${r.status}`);
  }
  console.log('rebinding Host values refused:', hosts.length);
  // Upper-case form of the right host still matches (Host is case-insensitive in HTTP)
  const ok = await req(s.port, { path: '/api/state', headers: { Host: `127.0.0.1:${s.port}`.toUpperCase(), Cookie: cookie, 'X-Ringi-Token': token } });
  assert.equal(ok.status, 200);
  await s.close();
});

test('4b. duplicate Host headers and a missing Host (HTTP/1.0) are refused', async () => {
  const { s, cookie, token } = await launch();
  const raw = (txt) => new Promise((resolve) => { const c = net.connect(s.port, '127.0.0.1'); let b = ''; c.on('data', (d) => (b += d)); c.on('close', () => resolve(b)); c.on('error', () => resolve(b)); c.write(txt); setTimeout(() => c.destroy(), 800); });
  const dup = await raw(`GET /api/state HTTP/1.1\r\nHost: 127.0.0.1:${s.port}\r\nHost: attacker.example\r\nCookie: ${cookie}\r\nX-Ringi-Token: ${token}\r\n\r\n`);
  const none = await raw(`GET /api/state HTTP/1.0\r\nCookie: ${cookie}\r\nX-Ringi-Token: ${token}\r\n\r\n`);
  console.log('dup host first line:', dup.split('\r\n')[0], '| no host first line:', none.split('\r\n')[0]);
  assert.doesNotMatch(dup.split('\r\n')[0], /200/);
  assert.doesNotMatch(none.split('\r\n')[0], /200/);
  await s.close();
});

test('5. cross-origin request: a page on another origin calls the API', async () => {
  const { s, o, cookie, token, H } = await launch();
  const evil = 'https://evil.example';
  // 5a. POST with a foreign Origin, valid cookie and token (cookie would be sent by a browser only for SameSite=Lax/None; worst case assumed)
  const a = await req(s.port, { method: 'POST', path: '/api/propose', headers: H({ ...JSONH, Origin: evil }), body: '{}' });
  assert.equal(a.status, 403);
  // 5b. Origin: null (sandboxed iframe, data: URL, redirect chains)
  const b = await req(s.port, { method: 'POST', path: '/api/propose', headers: H({ ...JSONH, Origin: 'null' }), body: '{}' });
  assert.equal(b.status, 403);
  // 5c. no Origin at all on a state-changing request
  const c = await req(s.port, { method: 'POST', path: '/api/propose', headers: H({ ...JSONH }), body: '{}' });
  assert.equal(c.status, 403);
  // 5d. look-alike origins
  for (const bad of [`http://127.0.0.1:${s.port}.evil.example`, `http://localhost:${s.port}`, `https://127.0.0.1:${s.port}`, `http://127.0.0.1:${s.port + 1}`, `${o}/`]) {
    const r = await req(s.port, { method: 'POST', path: '/api/propose', headers: H({ ...JSONH, Origin: bad }), body: '{}' });
    assert.equal(r.status, 403, bad);
  }
  // 5e. browser metadata says cross-site
  const e = await req(s.port, { path: '/api/state', headers: H({ 'Sec-Fetch-Site': 'cross-site' }) });
  assert.equal(e.status, 403);
  const e2 = await req(s.port, { path: '/api/state', headers: H({ 'Sec-Fetch-Site': 'same-site' }) });
  assert.equal(e2.status, 403);
  // 5f. CORS preflight is refused and no Access-Control header is ever returned
  const f = await req(s.port, { method: 'OPTIONS', path: '/api/propose', headers: { Host: `127.0.0.1:${s.port}`, Origin: evil, 'Access-Control-Request-Method': 'POST' } });
  assert.equal(f.status, 403);
  const ok = await req(s.port, { path: '/api/state', headers: H() });
  for (const r of [a, b, c, e, f, ok]) assert.ok(!Object.keys(r.headers).some((k) => k.startsWith('access-control-')));
  // 5g. a no-cors GET from another origin carries no token: refused
  const g = await req(s.port, { path: '/api/state', headers: { Host: `127.0.0.1:${s.port}`, Origin: evil } });
  assert.equal(g.status, 401);
  // nothing was stored by any of the refused posts
  assert.equal(s.state.proposals.length, 0);
  await s.close();
});

test('6. CSRF form post (what a hidden <form> on another site can send)', async () => {
  const { s, o, H } = await launch();
  const forms = [
    { ct: 'application/x-www-form-urlencoded', body: 'to=ckb1attacker&amount=1000' },
    { ct: 'multipart/form-data; boundary=x', body: '--x\r\nContent-Disposition: form-data; name="a"\r\n\r\n1\r\n--x--' },
    { ct: 'text/plain', body: '{"to":"ckb1attacker"}' },                      // the classic JSON-in-text/plain trick
  ];
  for (const f of forms) {
    // as sent by a browser from evil.example: cross-site Origin, cookie attached if the browser allowed it, but no custom header possible
    const a = await req(s.port, { method: 'POST', path: '/api/propose', headers: { Host: `127.0.0.1:${s.port}`, Origin: 'https://evil.example', 'Content-Type': f.ct, Cookie: 'ringi_session=' + [...s.state.sessions][0] }, body: f.body });
    assert.equal(a.status, 403, 'foreign origin: ' + f.ct);
    // even with the correct Origin (same-origin form), a form content type with the token is refused: JSON only
    const b = await req(s.port, { method: 'POST', path: '/api/propose', headers: H({ 'Content-Type': f.ct, Origin: o }), body: f.body });
    assert.equal(b.status, 415, 'same origin form type: ' + f.ct);
    // same origin, form type, token missing (a form cannot set X-Ringi-Token)
    const c = await req(s.port, { method: 'POST', path: '/api/propose', headers: { Host: `127.0.0.1:${s.port}`, Origin: o, 'Content-Type': f.ct, Cookie: 'ringi_session=' + [...s.state.sessions][0] }, body: f.body });
    assert.equal(c.status, 401, 'no token: ' + f.ct);
  }
  assert.equal(s.state.proposals.length, 0);
  await s.close();
});

test('7. token: wrong, empty, from a previous launch, one-time launch code, cookie flags', async () => {
  const a = await launch(); const b = await launch();
  assert.notEqual(a.token, b.token, 'a new token at each launch');
  for (const t of ['', 'x', a.token.slice(0, -1) + (a.token.endsWith('0') ? '1' : '0'), b.token]) {
    const r = await req(a.s.port, { path: '/api/state', headers: a.H({ 'X-Ringi-Token': t }) });
    assert.equal(r.status, 401, 'token ' + t.slice(0, 6));
  }
  // launch code works once
  const u = new URL(a.s.launchUrl());
  const p = { path: u.pathname + u.search, headers: { Host: `127.0.0.1:${a.s.port}` } };
  const first = await req(a.s.port, p); const second = await req(a.s.port, p);
  assert.equal(first.status, 302); assert.equal(second.status, 401);
  assert.match(first.headers['set-cookie'][0], /HttpOnly/); assert.match(first.headers['set-cookie'][0], /SameSite=Strict/);
  // no session, no page
  const noCookie = await req(a.s.port, { path: '/', headers: { Host: `127.0.0.1:${a.s.port}` } });
  assert.equal(noCookie.status, 401);
  // the token never appears in the server's log
  for (const l of lines) { assert.ok(!l.includes(a.token)); assert.ok(!l.includes(b.token)); }
  await a.s.close(); await b.s.close();
});

test('8. headers on the page: CSP forbids external loads and framing', async () => {
  const { s, cookie } = await launch();
  const r = await req(s.port, { path: '/', headers: { Host: `127.0.0.1:${s.port}`, Cookie: cookie } });
  assert.match(r.headers['content-security-policy'], /default-src 'none'/);
  assert.match(r.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.match(r.headers['content-security-policy'], /connect-src 'self'/);
  assert.equal(r.headers['x-frame-options'], 'DENY');
  assert.equal(r.headers['cache-control'], 'no-store');
  await s.close();
});

test('9. port: fixed default, fallback when busy, reuse when Ringi already runs', async () => {
  // 9a. default port free: it is used
  const a = await startServer({}); 
  console.log('default requested', DEFAULT_PORT, 'got', a.port);
  assert.equal(a.port, DEFAULT_PORT);
  // 9b. a second launch finds the first and does not start another
  const b = await startServer({});
  assert.equal(b.reused, true); assert.equal(b.port, DEFAULT_PORT);
  await a.close();
  // 9c. default taken by something that is not Ringi: next port in the fixed run
  const squat = await squatOn(DEFAULT_PORT);
  const c = await startServer({});
  console.log('default busy (not Ringi): got', c.port);
  assert.equal(c.port, DEFAULT_PORT + 1); assert.equal(c.reused, false);
  await c.close();
  // 9d. the whole run busy: an OS-assigned port, still 127.0.0.1
  const squats = [squat];
  for (let i = 1; i <= 9; i++) squats.push(await squatOn(DEFAULT_PORT + i));
  const d = await startServer({});
  console.log('default and 9 fallbacks busy: got', d.port);
  assert.ok(d.port !== 0 && !(d.port >= DEFAULT_PORT && d.port <= DEFAULT_PORT + 9)); assert.equal(d.server.address().address, '127.0.0.1');
  await d.close(); for (const q of squats) q.close();
});

test('10. a squatter on the default port that answers like a web server is not mistaken for Ringi', async () => {
  const squat = await squatOn(DEFAULT_PORT, (q, r) => { r.end('<html>not ringi</html>'); });
  const s = await startServer({});
  assert.equal(s.reused, false); assert.equal(s.port, DEFAULT_PORT + 1);
  await s.close(); squat.close();
});

test.after(() => {
  setImmediate(() => console.log('open handles after the run:', process._getActiveHandles().map((h) => h.constructor.name + (h.localPort ? ':' + h.localPort : '') + (h.remotePort ? '->' + h.remotePort : ''))));
});
