// T12: serves the test page on 127.0.0.1 only, and saves the page's results under raw/T12/session/.
// Binds to 127.0.0.1 (never 0.0.0.0); checks the Host header (DNS rebinding) and, on POST, the Origin and a token
// made at each launch. Port 8765, or the next free one up to 8775.
// Usage: node t12-server.mjs
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { HERE, RAW, nowIso } from "./lib.mjs";

const PAGE = path.join(HERE, "t12-page");
const OUT = path.join(RAW, "T12", "session");
const token = crypto.randomBytes(16).toString("hex");
fs.mkdirSync(OUT, { recursive: true });

function start(port) {
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const origin = `http://127.0.0.1:${port}`;
  const server = http.createServer((req, res) => {
    if (!allowedHosts.has(req.headers.host ?? "")) {
      res.writeHead(421).end("wrong host");
      return;
    }
    if (req.method === "GET") {
      const files = { "/": ["index.html", "text/html"], "/index.html": ["index.html", "text/html"], "/bundle.js": ["dist/bundle.js", "text/javascript"], "/proposals.json": ["proposals.json", "application/json"] };
      const f = files[req.url];
      if (!f) {
        res.writeHead(404).end();
        return;
      }
      let body = fs.readFileSync(path.join(PAGE, f[0]));
      if (f[0] === "index.html") body = Buffer.from(body.toString("utf8").replace("__TOKEN__", token));
      res.writeHead(200, { "content-type": f[1], "cache-control": "no-store" }).end(body);
      return;
    }
    if (req.method === "POST" && req.url === "/result") {
      if (req.headers.origin !== origin && req.headers.origin !== `http://localhost:${port}`) {
        res.writeHead(403).end("origin");
        return;
      }
      if (req.headers["x-ringi-token"] !== token) {
        res.writeHead(403).end("token");
        return;
      }
      let body = "";
      req.on("data", (c) => {
        body += c;
        if (body.length > 2_000_000) req.destroy();
      });
      req.on("end", () => {
        let j;
        try {
          j = JSON.parse(body);
        } catch {
          res.writeHead(400).end();
          return;
        }
        const name = `${nowIso().replace(/[:.]/g, "-")}-${j.kind}-${j.deployment ?? "page"}.json`;
        fs.writeFileSync(path.join(OUT, name), JSON.stringify({ savedUtc: nowIso(), userAgent: req.headers["user-agent"], ...j }, null, 2) + "\n");
        console.log("saved", name, j.kind, j.deployment ?? "", j.signatureForUValid ?? j.ok ?? "", j.sentHash ?? "", j.error ?? "");
        res.writeHead(204).end();
      });
      return;
    }
    res.writeHead(405).end();
  });
  server.on("error", (e) => {
    if (e.code === "EADDRINUSE" && port < 8775) start(port + 1);
    else throw e;
  });
  server.listen(port, "127.0.0.1", () => console.log(`T12 page: http://127.0.0.1:${port}/   (results saved to ${OUT}; stop with Ctrl+C)`));
}
start(8765);
