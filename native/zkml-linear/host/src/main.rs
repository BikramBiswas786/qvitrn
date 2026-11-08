use methods::{LINEAR_GUEST_ELF, LINEAR_GUEST_ID};
use risc0_zkvm::{default_prover, ExecutorEnv, Receipt};
use serde::{Deserialize, Serialize};
use std::env;
use std::fs;
use std::path::PathBuf;

#[derive(Serialize, Deserialize)]
struct ProveOut {
    scheme: &'static str,
    pqSound: bool,
    label: u32,
    inputDigestHex: String,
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
        eprintln!("usage: host prove <x0> <w0> <x1> <w1> ... <bias> | host verify <receipt.bin>");
        std::process::exit(2);
    }
    match args[0].as_str() {
        "prove" => {
            // args: x w pairs then bias — length must be odd and >= 3
            let nums: Vec<i32> = args[1..].iter().map(|s| s.parse().expect("i32")).collect();
            assert!(nums.len() >= 3 && nums.len() % 2 == 1, "need x w pairs + bias");
            let bias = *nums.last().unwrap();
            let pairs = &nums[..nums.len() - 1];
            let n = (pairs.len() / 2) as u32;
            let mut builder = ExecutorEnv::builder();
            builder.write(&n).unwrap();
            for chunk in pairs.chunks(2) {
                builder.write(&chunk[0]).unwrap();
                builder.write(&chunk[1]).unwrap();
            }
            builder.write(&bias).unwrap();
            let env = builder.build().unwrap();
            let prover = default_prover();
            let prove_info = prover.prove(env, LINEAR_GUEST_ELF).unwrap();
            let receipt: Receipt = prove_info.receipt;
            receipt.verify(LINEAR_GUEST_ID).expect("verify");
            let journal = receipt.journal.bytes.clone();
            assert!(journal.len() >= 36);
            let label = u32::from_le_bytes(journal[0..4].try_into().unwrap());
            let digest = &journal[4..36];
            let out_dir = PathBuf::from("/tmp/qvitrn-zkml");
            fs::create_dir_all(&out_dir).ok();
            let receipt_path = out_dir.join(format!("linear-{}.bin", hex::encode(&digest[..8])));
            fs::write(&receipt_path, bincode::serialize(&receipt).unwrap()).unwrap();
            let out = ProveOut {
                scheme: "risc0-stark-linear-classifier",
                pqSound: true,
                label,
                inputDigestHex: hex::encode(digest),
                imageIdHex: hex::encode(bytemuck::cast_slice::<_, u8>(&LINEAR_GUEST_ID)),
                journalHex: hex::encode(&journal),
                receiptPath: receipt_path.display().to_string(),
                honesty: "RISC Zero STARK receipt; guest runs integer linear classifier. No Groth16. Academic demo.",
            };
            println!("{}", serde_json::to_string_pretty(&out).unwrap());
        }
        "verify" => {
            let bytes = fs::read(&args[1]).expect("read");
            let receipt: Receipt = bincode::deserialize(&bytes).expect("decode");
            receipt.verify(LINEAR_GUEST_ID).expect("verify failed");
            let journal = &receipt.journal.bytes;
            let label = u32::from_le_bytes(journal[0..4].try_into().unwrap());
            let digest = &journal[4..36];
            println!("{}", serde_json::json!({
                "ok": true,
                "pqSound": true,
                "label": label,
                "inputDigestHex": hex::encode(digest),
                "imageIdHex": hex::encode(bytemuck::cast_slice::<_, u8>(&LINEAR_GUEST_ID)),
            }));
        }
        _ => std::process::exit(2),
    }
}

mod hex {
    pub fn encode(data: &[u8]) -> String {
        data.iter().map(|b| format!("{:02x}", b)).collect()
    }
}
