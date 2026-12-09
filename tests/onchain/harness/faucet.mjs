// T2: claim testnet CKB from the Nervos Pudge faucet (no login, no captcha: the page's own API call).
// POST https://faucet-api.nervos.org/claim_events {"claim_event":{"address_hash":<addr>,"amount":"10000"}}
// Usage: node faucet.mjs A B C D F
import { keyInfo, appendRaw, nowIso, UA } from "./lib.mjs";
for (const n of process.argv.slice(2)) {
  const { address } = keyInfo(n);
  const body = { claim_event: { address_hash: address, amount: "10000" } };
  const utc = nowIso();
  const res = await fetch("https://faucet-api.nervos.org/claim_events", {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": UA, accept: "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  appendRaw("T2-faucet.jsonl", JSON.stringify({ utc, key: n, request: body, status: res.status, response: text }));
  console.log(n, res.status, text.slice(0, 400));
}
