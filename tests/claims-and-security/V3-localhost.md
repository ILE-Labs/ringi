# V3 C1 and C2: the local server, its attacks, its port, and extension pairing

Run on 2026-12-08, Windows 11, Node v24.11.1 (built-in modules only, no dependencies). Everything here is **shown with the harness**: prototype code in [harness/](harness/), not the wallet. It answers a review question on the local page. **The PRD** is ILE Labs' draft requirements for Ringi's first phase, which aren't published. FR-nn, DR-nn, Q-nn and section numbers such as "PRD 7.1" point into it; where a result depends on one, the text quotes it.

## 1. The answer (localhost)

The review is right that a page served on `127.0.0.1` can be reached by any page open in the member's browser, and that Section 8 of the PRD does not say so. Both points hold, and both are closed by rules that the harness now enforces and attacks:

| Review point | Verdict | What closes it |
| :-- | :-- | :-- |
| Any web page can try requests against `127.0.0.1:<port>`: validate Host and Origin, bind to loopback only | Holds. Shown with the harness: all attack tests refused. | Bind `127.0.0.1` only. Host allowlist (exactly one `127.0.0.1:<port>`). Exact Origin match on every state-changing request. A per-launch token on every `/api` route. JSON only. No CORS headers. `Sec-Fetch-Site` refusal. |
| Random port forces re-pairing each session; a fixed port risks collisions; use a fixed default with a fallback, plus a nonce or Origin check | Holds, with a precise reason (section 4): the UTXO Global extension keys its approval to the full origin including the port, and stores it. | Fixed default port 38472, then 38473 to 38481, then an OS-assigned port. A running instance is found by a probe and reused. |

New text for PRD section 8: "The local page is reachable only from this computer, and only by a request that carries the Host name, the Origin and the launch token that the app issued. A web page open in the member's browser can't read or change anything in it. Other programs running as the same user on the same computer are outside this protection."

## 2. What was built

`harness/server.js` (about 150 lines):

| Rule | Where in the code | Why |
| :-- | :-- | :-- |
| `listen({host: '127.0.0.1', exclusive: true})`, never `0.0.0.0` or `::` | `BIND`, `tryListen` | No other computer can connect. |
| Host must appear exactly once and equal `127.0.0.1:<port>` (421 otherwise). `localhost` is not accepted by default, so there is one origin only. | `hostCount`, `allowedHosts` | Stops DNS rebinding: a rebound page still sends its own name as Host. One origin means one extension approval. |
| `Sec-Fetch-Site` must be absent, `same-origin` or `none`; `cross-site` and `same-site` get 403 | step 2 | Browsers add it; an attacker's page can't remove it. |
| `OPTIONS` refused, no `Access-Control-*` header ever sent | step 3 | Browsers then block cross-origin reads. |
| Every non-GET request needs `Origin` equal to `http://127.0.0.1:<port>`; missing or `null` is refused | step 4 | Stops CSRF. |
| One-time launch code (60 s) in the URL the launcher opens, exchanged for a session cookie (`HttpOnly; SameSite=Strict`) | `/__ringi/launch` | The page is not served to anyone who did not start Ringi. |
| Per-launch 256-bit token, in the page, sent back in `X-Ringi-Token` on every `/api` route (reads too), compared in constant time | step 6 | A hidden form or `fetch` from another site can't set the header. |
| Writes accept only `application/json` (415 otherwise) | step 6 | Closes `text/plain` and form posts even if everything else failed. |
| CSP `default-src 'none'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'`, `X-Frame-Options: DENY`, `no-store` | `send` | The page can't load outside code (FR-77) and can't be framed. |
| The token is never logged or printed; only the launch URL is | test 7 | The log is a place secrets leak. |

## 3. Attack tests and results

Command (from `harness/`): `node --test --test-timeout=15000 --test-reporter=spec attack-tests.js`. Raw output: `raw/c1-run4.txt`. Criterion, stated before the run: every attack gets a refusal and changes nothing; the legitimate flow (test 0) still works.

| # | Attack | Result |
| :-- | :-- | :-- |
| 0 | Legitimate flow: launch URL, cookie, token, GET and POST | Pass (200, 201) |
| 1 | Server address | `127.0.0.1`, IPv4 |
| 2 | Connect to every non-loopback address of the machine, and `::1` | Pass. This machine has one such interface (Wi-Fi 10.198.188.212): the connection **timed out** (no listener; the Windows firewall drops it). `::1` was refused (ECONNREFUSED). Neither connected. |
| 3 | `netstat -ano -p tcp`: the listening socket | Pass. One line, local address `127.0.0.1:<port>`, no `0.0.0.0` or `[::]` listener. |
| 4 | DNS rebinding, 14 Host values with a valid cookie and token: `attacker.example`, `127.0.0.1.attacker.example`, `localhost`, other port, trailing dot, `[::1]`, `0.0.0.0`, userinfo tricks, empty | 14 of 14 refused with 421. The correct host in upper case is accepted (HTTP hosts are case-insensitive). |
| 4b | Two Host headers; no Host (HTTP/1.0) | Both 421. **The first run failed here:** Node keeps only the first of two Host headers, so the request was served. Fixed by counting Host headers in `req.rawHeaders`; the test now passes. |
| 5 | Cross-origin request: foreign Origin; `Origin: null`; no Origin; five look-alike origins; `Sec-Fetch-Site: cross-site` and `same-site`; CORS preflight; a no-cors GET with no token | All refused (403, or 401 for the token-less GET). No `Access-Control-*` header on any response. Nothing was stored. |
| 6 | CSRF form post: urlencoded, multipart, `text/plain` JSON trick; each from a foreign origin, from the same origin with the token, and from the same origin without the token | Foreign origin 403; same origin with form type 415; no token 401. Nothing stored. |
| 7 | Tokens: wrong, empty, one digit changed, the token of another launch; reuse of a launch code; page without a cookie; cookie flags; token in log | All refused. Two launches give different tokens. A launch code works once. Cookie has `HttpOnly` and `SameSite=Strict`. No token in the log. |
| 8 | Page headers | CSP, frame denial and `no-store` present. |
| 9 | Port: default free, then taken by Ringi, then by another program, then the default and all nine fallbacks taken | Default 38472 used. A second launch found Ringi and reused it. With another program on 38472, 38473 was used. With all ten taken, an OS-assigned port, still on `127.0.0.1`. |
| 10 | A program on 38472 that answers HTTP but is not Ringi | Not mistaken for Ringi; 38473 used. |

**12 of 12 tests pass.** After the run no handle is left open.

**Do the tests detect a missing defence?** Each defence was removed in a copy of `server.js` (a throwaway copy; output in `raw/c1-mutants.txt`) and the tests rerun:

| Defence removed | Tests that fail |
| :-- | :-- |
| Bind to `0.0.0.0` | 1, 2, 3, 9, 10 |
| Host check | 4, 4b |
| Origin check | 5, 6 |
| Token check | 6, 7 |
| JSON-only content type | 6 |
| `Sec-Fetch-Site` check | 5 |
| Explicit `OPTIONS` refusal | none fail (12 of 12 pass) |

Seven defences removed one at a time (`raw/c1-mutants.txt`): six are caught by at least one test. The explicit `OPTIONS` refusal is **redundant**: an `OPTIONS` request counts as state-changing and is already refused by the Origin check, so removing the line changes nothing a test can see. It is kept as a second layer and the test for it (5f) passes either way. No defence is left untested except that one.

## 4. C2: the port, and how extensions and CCC tie a connection to an origin

### 4.1 What the code says

Read on 2026-12-08 from the pinned UTXO Global extension commit `02f1584c005f84e833465519c19a40e19c8e5f68` and CCC commit `92d844cde367fd96ce0db5b8ecd088bc2c572f1d`.

| Question | Answer | Source |
| :-- | :-- | :-- |
| Does the extension inject into an `http://127.0.0.1:<port>` page? | Yes by its manifest: the content script matches `<all_urls>`, runs at `document_start`, `all_frames: true`. The injection code itself skips frames (`iframeCheck`), non-HTML documents, `.xml` and `.pdf`. The provider appears as `window.utxoGlobal` (events `utxoGlobal.ckbSigner#initialized`). | `configs/manifests/base.json`; `src/content-script/index.ts` |
| How is a connection tied to a site? | By the string **`origin`**, which the injected page script reports: `window.top.location.origin`, falling back to `window.location.origin`. For our page that is `http://127.0.0.1:38472`, **port included**. The permission list is `connectedSites`, each entry `{origin, name, icon, isConnected}`, looked up with `origin === origin`. | `src/content-script/pageProvider/index.ts` L61-68; `src/background/services/permission.ts` |
| Is the approval kept? | Yes. `connectedSites` is part of the encrypted cache the extension saves and restores (`storage/index.ts` L223, L277). A new origin triggers the "connect" approval window; a known one does not. | `storage/index.ts`; `rpcFlow.ts` (connect approval) |
| Does signing still ask each time? | Yes: `signTransaction` and `signMessage` carry an `APPROVAL` flag, and the flow opens an approval popup for them. Connection alone signs nothing. | `controller.ts`; `rpcFlow.ts` |
| What does CCC do? | CCC has no origin logic. `getUtxoGlobalSigners` reads `window.utxoGlobal`; the signer calls `provider.connect()`, `getAccount()`, `signTransaction(tx)`. Pairing is entirely the extension's. | `packages/utxo-global/src/signersFactory.ts`, `ckb/index.ts` |

**Consequences.**

1. A random port at each launch is a new origin each time: a new "connect" approval at every launch, and a growing list of dead sites in the member's extension. A fixed default port gives one approval that is kept. This confirms the review's point, with a source.
2. `localhost` and `127.0.0.1` are different origins. The prototype serves only `127.0.0.1`, so a member has one entry.
3. Fallback ports are different origins. The fallback run is short (nine ports) so a member who is pushed onto one sees at most a few approvals, and the app should say why ("port 38472 is in use by another program").
4. **Residual risk, stated:** the approval belongs to the origin, not to Ringi. If Ringi is not running, another program on the same computer can open `127.0.0.1:38472` and, in a browser with the extension, would be treated as already connected: it could ask for the account address and request signatures. Each signature still needs the member to approve in the extension's popup (shown as raw JSON). The launch token does not help here, because the extension never sees it. What reduces it: a default port that is in the registered range and not commonly used; the member reads each popup; the Ringi page opened only through the launch URL. This should be written into section 8.6 as a risk that remains.
5. **Open for V1-T12 (not decided here):** for a transaction whose input lock is not the member's own single-key lock, the extension's `signCkbTransaction` takes one of two paths: if `hasMultiOwner(tx)` it calls a CCC signer, otherwise it signs the first signing entry with Lumos and a single key. Which path a multisig spend takes, and whether the result is a valid multisig member signature, is exactly what T12 measures. Nothing in this file claims it works.

### 4.2 The default port

Choice: **38472**, fallback 38473 to 38481, then an OS-assigned port.

| Check | Result |
| :-- | :-- |
| In the registered range (1024 to 49151), outside the dynamic range (49152 and up) that the OS hands to outgoing connections | Yes. |
| Excluded on this Windows machine | `netsh int ipv4 show excludedportrange protocol=tcp` lists 5357 and 50000 to 50059 only; 38472 to 38481 are free. |
| Clear of CKB's own ports | CKB node 8114 and 8115, Fiber 8228: yes. |
| Assigned by IANA | Not checked against the IANA registry in this run (needs the downloadable CSV). To do before release: check 38472 to 38481 against the registry, and in phase 1 keep the choice as a setting. |

A fixed port is predictable. The review's worry (predictable targeting) is answered by the token and the Origin check, not by the port number: knowing the port gives an attacker nothing, as tests 4 to 7 show.

### 4.3 Single instance

A second launch probes `/.well-known/ringi` (read-only, no secrets, still Host-checked) and, if it finds Ringi, opens that instance. Tests 9 and 10 show it does not mistake another program for Ringi.

## 5. Phase 1 acceptance test to add (proposed text)

"With the wallet running on its default port: a test page served from another origin, and a test using a changed Host header, cannot read or change anything; the wallet listens on 127.0.0.1 only; the same run is repeated on Linux, macOS and Windows." The harness tests are the starting point.

## 6. What this does not cover

- Other programs running as the same user. They can read the launch URL from the process list or the browser's history, and can open the port. No browser-side defence covers that.
- Real browsers. Requests here are raw HTTP with chosen headers; a browser sets Host, Origin and `Sec-Fetch-*` itself and an attacker's page cannot change them, but this run did not drive a browser. A browser run (Chrome and Firefox, one rebinding page) is a phase 1 test.
- A real DNS rebinding run needs a DNS name that changes its answer; the Host-header test is the part of that attack that reaches the server.
- Linux and macOS: only Windows was run. The `ss` branch of test 3 is untested.
