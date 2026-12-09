// D2: read-only mainnet RPC measurements. Node 24 (fetch). Run: node d2-measure.js
'use strict';
const RPC = process.env.CKB_RPC || 'https://mainnet.ckb.dev/rpc';
const H = { 'content-type': 'application/json', 'user-agent': 'research-check/1.0' };
let id = 0;
async function rpc(method, params = []) {
  const r = await fetch(RPC, { method: 'POST', headers: H, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) });
  return r.json();
}
const LOCKS = {
  genesis: ['0x5c5069eb0857efc65e1bca0c07df34c31663b3622fd3876c876320fc9634e2a8', 'type'],
  '2024':  ['0xd1a9f877aed3f5e07cb9c52b61ab96d06f250ae6883cc7f0a2423db0976fc821', 'type'],
  v2:      ['0x36c971b8d41fbd94aabca77dc75e826729ac98447b46f91e00796155dddb0d29', 'data1'],
};
(async () => {
  const out = { rpc: RPC, at_utc: new Date().toISOString() };
  const tip = await rpc('get_tip_header'); out.tip = { number: parseInt(tip.result.number, 16), hash: tip.result.hash };
  const idx = await rpc('get_indexer_tip'); out.indexer_tip = parseInt(idx.result.block_number, 16);
  out.locks = {};
  for (const [name, [code, ht]] of Object.entries(LOCKS)) {
    const search = { script: { code_hash: code, hash_type: ht, args: '0x' }, script_type: 'lock', script_search_mode: 'prefix' };
    let cursor = null, cells = [], n = 0;
    do {
      const r = await rpc('get_cells', [search, 'asc', '0x64', cursor]);
      if (r.error) { out.locks[name] = { error: r.error }; break; }
      cells.push(...r.result.objects); cursor = r.result.objects.length ? r.result.last_cursor : null; n++;
      if (r.result.objects.length < 100) cursor = null;
    } while (cursor && n < 200);
    if (out.locks[name]) continue;
    let cap = 0n; const args = new Map(); const argLen = {}; let types = 0, data = 0;
    for (const c of cells) {
      cap += BigInt(c.output.capacity);
      const a = c.output.lock.args; args.set(a, (args.get(a) || 0) + 1);
      const len = (a.length - 2) / 2; argLen[len] = (argLen[len] || 0) + 1;
      if (c.output.type) types++; if (c.output_data && c.output_data !== '0x') data++;
    }
    const argsByLen = {}; for (const a of args.keys()) { const l = (a.length - 2) / 2; argsByLen[l] = (argsByLen[l] || 0) + 1; }
    const cc = await rpc('get_cells_capacity', [search]);
    out.locks[name] = { live_cells: cells.length, capacity_ckb: (Number(cap) / 1e8).toFixed(8), capacity_shannons: cap.toString(),
      indexer_capacity_shannons: BigInt(cc.result.capacity).toString(), distinct_args: args.size, cells_by_args_len: argLen,
      distinct_args_by_len: argsByLen, cells_with_type_script: types, cells_with_data: data, indexer_tip_at_capacity: parseInt(cc.result.block_number, 16) };
  }
  // does this public node expose test_tx_pool_accept? (error "Method not found" vs a parameter error)
  const t = await rpc('test_tx_pool_accept', []); out.test_tx_pool_accept = t.error || t.result;
  const t2 = await rpc('send_transaction', []); out.send_transaction_probe_no_params = t2.error;   // no tx is sent: empty params are rejected
  const v = await rpc('get_consensus'); out.rbf = { min_rbf_rate: v.result && v.result.min_fee_rate, rbf: v.result && v.result.rfc0044 };
  const info = await rpc('local_node_info'); out.node = info.result ? { version: info.result.version } : info.error;
  console.log(JSON.stringify(out, null, 2));
})();
