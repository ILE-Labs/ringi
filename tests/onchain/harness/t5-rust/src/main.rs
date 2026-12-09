//! Stage 4, V1, T5: the signing message of each multisig lock group, computed two ways that share no code with CCC:
//! - ckb-cli v2.0.0's `build_signature` (MIT; fetched into `ckb_cli_build_signature.rs` by `fetch-ckb-cli.sh`, see README.md),
//!   given the witnesses its `TxHelper::init_witnesses` passes;
//! - ckb-sdk 5.0.0's `SecpMultisigScriptSigner` through `ScriptSigner::sign_tx`, with a signer that records the message.
//! Adapted from ILE Labs' Sigsheet `check/ckb-sdk/src/main.rs` (same two paths), reading a list of cases instead of
//! the vectors. The transaction's group-first witness must be the template (empty, or WitnessArgs without lock).
//!
//! Usage: ringi-t5-ckb-sdk <cases.json>   cases: [{label, tx (RPC JSON), groups: [{inputs, lock, kind, config}]}]

mod ckb_cli_build_signature;

use ckb_jsonrpc_types as rpc_types;
use ckb_sdk::constants::MultisigScript;
use ckb_sdk::traits::{Signer, SignerError};
use ckb_sdk::types::{ScriptGroup, ScriptGroupType};
use ckb_sdk::unlock::{MultisigConfig, ScriptSigner, SecpMultisigScriptSigner};
use ckb_types::{bytes::Bytes, core::TransactionView, packed, prelude::*, H160};
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};

struct Capture {
    ids: Vec<Vec<u8>>,
    messages: Arc<Mutex<Vec<Vec<u8>>>>,
}

impl Signer for Capture {
    fn match_id(&self, id: &[u8]) -> bool {
        self.ids.iter().any(|x| x.as_slice() == id)
    }

    fn sign(
        &self,
        _id: &[u8],
        message: &[u8],
        _recoverable: bool,
        _tx: &TransactionView,
    ) -> Result<Bytes, SignerError> {
        self.messages.lock().unwrap().push(message.to_vec());
        Ok(Bytes::from(vec![0u8; 65]))
    }
}

fn hex(b: &[u8]) -> String {
    format!("0x{}", b.iter().map(|x| format!("{:02x}", x)).collect::<String>())
}

fn unhex(s: &str) -> Vec<u8> {
    let s = s.trim_start_matches("0x");
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}

fn init_witnesses(tx: &TransactionView) -> Vec<packed::Bytes> {
    let mut witnesses: Vec<packed::Bytes> = tx.witnesses().into_iter().collect();
    while witnesses.len() < tx.inputs().len() {
        witnesses.push(Bytes::new().pack());
    }
    witnesses
}

fn ckb_cli_message(tx: &TransactionView, inputs: &[usize], config: &MultisigConfig) -> Result<Vec<u8>, String> {
    let witnesses = init_witnesses(tx);
    let mut seen = None;
    ckb_cli_build_signature::build_signature(
        tx,
        tx.inputs().len(),
        inputs,
        &witnesses,
        Some(config),
        |message, _tx| {
            seen = Some(message.as_bytes().to_vec());
            Ok([0u8; 65])
        },
    )?;
    seen.ok_or_else(|| "no message".to_string())
}

fn ckb_sdk_message(tx: &TransactionView, group: &ScriptGroup, config: MultisigConfig) -> Result<Vec<u8>, String> {
    let messages = Arc::new(Mutex::new(vec![]));
    let ids: Vec<Vec<u8>> = config.sighash_addresses().iter().map(|h| h.as_bytes().to_vec()).collect();
    let capture = Box::new(Capture { ids, messages: messages.clone() });
    SecpMultisigScriptSigner::new(capture, config)
        .sign_tx(tx, group)
        .map_err(|e| e.to_string())?;
    let first = messages.lock().unwrap().first().cloned();
    first.ok_or_else(|| "no message".to_string())
}

fn main() {
    let path = std::env::args().nth(1).expect("cases.json");
    let cases: Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    let mut out = vec![];
    for case in cases.as_array().unwrap() {
        let label = case["label"].as_str().unwrap();
        let rpc_tx: rpc_types::Transaction = serde_json::from_value(case["tx"].clone()).unwrap();
        let tx: packed::Transaction = rpc_tx.into();
        let tx = tx.into_view();
        for g in case["groups"].as_array().unwrap() {
            let inputs: Vec<usize> = g["inputs"].as_array().unwrap().iter().map(|v| v.as_u64().unwrap() as usize).collect();
            let lock: rpc_types::Script = serde_json::from_value(g["lock"].clone()).unwrap();
            let lock: packed::Script = lock.into();
            let kind = g["kind"].as_str().unwrap();
            let cfg = &g["config"];
            let keys: Vec<H160> = cfg["public_key_hashes"]
                .as_array()
                .unwrap()
                .iter()
                .map(|k| H160::from_slice(&unhex(k.as_str().unwrap())).unwrap())
                .collect();
            // The code hash doesn't enter the message; MultisigScript only picks the deployment's code hash.
            let script = if kind == "multisig-v2" { MultisigScript::V2 } else { MultisigScript::Legacy };
            let r = cfg["require_first_n"].as_u64().unwrap() as u8;
            let m = cfg["threshold"].as_u64().unwrap() as u8;
            let config = MultisigConfig::new_with(script, keys, r, m).unwrap();
            let group = ScriptGroup {
                script: lock.clone(),
                group_type: ScriptGroupType::Lock,
                input_indices: inputs.clone(),
                output_indices: vec![],
            };
            let a = ckb_cli_message(&tx, &inputs, &config);
            let b = ckb_sdk_message(&tx, &group, config);
            out.push(json!({
                "label": label,
                "lock_hash": hex(lock.calc_script_hash().as_slice()),
                "tx_hash": hex(tx.hash().as_slice()),
                "ckb_cli_build_signature": a.map(|m| hex(&m)).unwrap_or_else(|e| format!("error: {e}")),
                "ckb_sdk_sign_tx": b.map(|m| hex(&m)).unwrap_or_else(|e| format!("error: {e}")),
            }));
        }
    }
    println!("{}", serde_json::to_string_pretty(&out).unwrap());
}
