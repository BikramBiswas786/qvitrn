#![allow(non_snake_case)]

use methods::{MERKLE_BATCH_ELF, MERKLE_BATCH_ID};
use risc0_zkvm::{default_prover, ExecutorEnv, Receipt};
use serde::{Deserialize, Serialize};
use std::env;
use std::fs;
use std::path::PathBuf;

#[derive(Serialize, Deserialize)]
struct ProveOut {
    scheme: &'static str,
    pqSound: bool,
    n: u32,
    rootHex: String,
    imageIdHex: String,
    journalHex: String,
    receiptPath: String,
    honesty: &'static str,
}

fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::filter::EnvFilter::from_default_env())
        .init();

    let args: Vec<String> = env::args().skip(1).collect();
    if args.is_empty() {
        eprintln!("usage: host prove <leaf-hex>... | host verify <receipt.bin>");
        std::process::exit(2);
    }
    match args[0].as_str() {
        "prove" => {
            let leaves: Vec<[u8; 32]> = args[1..]
                .iter()
                .map(|h| {
                    let b = hex::decode(h).expect("leaf hex");
                    assert_eq!(b.len(), 32);
                    let mut a = [0u8; 32];
                    a.copy_from_slice(&b);
                    a
                })
                .collect();
            assert!(!leaves.is_empty() && leaves.len() <= 64);
            let n = leaves.len() as u32;
            let mut builder = ExecutorEnv::builder();
            builder.write(&n).unwrap();
            for leaf in &leaves {
                builder.write(leaf).unwrap();
            }
            let env = builder.build().unwrap();
            let prover = default_prover();
            let prove_info = prover.prove(env, MERKLE_BATCH_ELF).unwrap();
            let receipt: Receipt = prove_info.receipt;
            receipt.verify(MERKLE_BATCH_ID).expect("verify locally");

            let journal = receipt.journal.bytes.clone();
            assert!(journal.len() >= 36, "journal too short");
            let jn = u32::from_le_bytes(journal[0..4].try_into().unwrap());
            assert_eq!(jn, n);
            let root = &journal[4..36];
            let out_dir = PathBuf::from("/tmp/qvitrn-stark");
            fs::create_dir_all(&out_dir).ok();
            let receipt_path = out_dir.join(format!("receipt-{}.bin", hex::encode(&root[..8])));
            fs::write(&receipt_path, bincode::serialize(&receipt).expect("bincode")).unwrap();

            let out = ProveOut {
                scheme: "risc0-stark-merkle-batch",
                pqSound: true,
                n,
                rootHex: hex::encode(root),
                imageIdHex: hex::encode(bytemuck::cast_slice::<_, u8>(&MERKLE_BATCH_ID)),
                journalHex: hex::encode(&journal),
                receiptPath: receipt_path.display().to_string(),
                honesty: "RISC Zero STARK receipt (no Groth16/BN254 compress). Guest folds SHA-256 Merkle root over job leaf digests. Academic demo.",
            };
            println!("{}", serde_json::to_string_pretty(&out).unwrap());
        }
        "verify" => {
            let path = &args[1];
            let bytes = fs::read(path).expect("read receipt");
            let receipt: Receipt = bincode::deserialize(&bytes).expect("decode receipt");
            receipt.verify(MERKLE_BATCH_ID).expect("receipt verify failed");
            let journal = &receipt.journal.bytes;
            let n = u32::from_le_bytes(journal[0..4].try_into().unwrap());
            let root = &journal[4..36];
            println!(
                "{}",
                serde_json::json!({
                    "ok": true,
                    "pqSound": true,
                    "n": n,
                    "rootHex": hex::encode(root),
                    "imageIdHex": hex::encode(bytemuck::cast_slice::<_, u8>(&MERKLE_BATCH_ID)),
                    "detail": "RISC Zero STARK receipt verified (no pairing wrap)."
                })
            );
        }
        _ => {
            eprintln!("unknown op");
            std::process::exit(2);
        }
    }
}

mod hex {
    pub fn encode(data: &[u8]) -> String {
        data.iter().map(|b| format!("{:02x}", b)).collect()
    }
    pub fn decode(s: &str) -> Result<Vec<u8>, ()> {
        (0..s.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&s[i..i + 2], 16).map_err(|_| ()))
            .collect()
    }
}
