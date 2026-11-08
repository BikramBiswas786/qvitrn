#![allow(non_snake_case)]
use methods::{MLDSA_BATCH_ELF, MLDSA_BATCH_ID};
use ml_dsa::{
    EncodedVerifyingKey, Generate, Keypair, MlDsa44, Signature, Signer, SigningKey, Verifier,
    VerifyingKey,
};
use risc0_zkvm::{default_prover, ExecutorEnv, Receipt};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::env;
use std::fs;
use std::path::PathBuf;

#[derive(Serialize, Deserialize)]
struct JobIn {
    messageHex: String,
    /// If empty, host keygens ephemeral ML-DSA-44 and signs (desk demo).
    pkHex: Option<String>,
    sigHex: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct ProveOut {
    scheme: &'static str,
    pqSound: bool,
    n: u32,
    level: u32,
    rootHex: String,
    imageIdHex: String,
    journalHex: String,
    receiptPath: String,
    jobs: Vec<JobMeta>,
    honesty: &'static str,
}

#[derive(Serialize, Deserialize)]
struct JobMeta {
    messageHex: String,
    pkHex: String,
    sigHex: String,
    leafHex: String,
}

fn hex_encode(data: &[u8]) -> String {
    data.iter().map(|b| format!("{:02x}", b)).collect()
}
fn hex_decode(s: &str) -> Vec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}

fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::filter::EnvFilter::from_default_env())
        .init();
    let args: Vec<String> = env::args().skip(1).collect();
    if args.is_empty() {
        eprintln!("usage: host prove-json | host verify <receipt.bin> | host selftest [n]");
        std::process::exit(2);
    }
    match args[0].as_str() {
        "selftest" => {
            let n: u32 = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(2);
            let mut jobs = Vec::new();
            for i in 0..n {
                let sk = SigningKey::<MlDsa44>::generate();
                let msg = format!("job-receipt-{}", i).into_bytes();
                let sig = sk.sign(&msg);
                let pk = sk.verifying_key().encode().to_vec();
                let sg = sig.encode().to_vec();
                jobs.push(JobIn {
                    messageHex: hex_encode(&msg),
                    pkHex: Some(hex_encode(&pk)),
                    sigHex: Some(hex_encode(&sg)),
                });
            }
            prove_jobs(&jobs, 44);
        }
        "prove-json" => {
            let stdin = std::io::read_to_string(std::io::stdin()).unwrap();
            let jobs: Vec<JobIn> = serde_json::from_str(&stdin).expect("jobs json");
            prove_jobs(&jobs, 44);
        }
        "verify" => {
            let bytes = fs::read(&args[1]).expect("read");
            let receipt: Receipt = bincode::deserialize(&bytes).expect("decode");
            receipt.verify(MLDSA_BATCH_ID).expect("verify failed");
            let j = &receipt.journal.bytes;
            let n = u32::from_le_bytes(j[0..4].try_into().unwrap());
            let level = u32::from_le_bytes(j[4..8].try_into().unwrap());
            let root = &j[8..40];
            println!(
                "{}",
                serde_json::json!({
                    "ok": true,
                    "pqSound": true,
                    "n": n,
                    "level": level,
                    "rootHex": hex_encode(root),
                    "imageIdHex": hex_encode(bytemuck::cast_slice::<_, u8>(&MLDSA_BATCH_ID)),
                    "detail": "RISC Zero STARK: batch ML-DSA-44 verified in guest (no Groth16)."
                })
            );
        }
        _ => std::process::exit(2),
    }
}

fn prove_jobs(jobs: &[JobIn], level: u32) {
    assert!(!jobs.is_empty() && jobs.len() <= 8);
    let n = jobs.len() as u32;
    let mut builder = ExecutorEnv::builder();
    builder.write(&n).unwrap();
    builder.write(&level).unwrap();
    let mut meta = Vec::new();
    for job in jobs {
        let msg = hex_decode(&job.messageHex);
        let (pk, sg) = match (&job.pkHex, &job.sigHex) {
            (Some(p), Some(s)) => (hex_decode(p), hex_decode(s)),
            _ => {
                let sk = SigningKey::<MlDsa44>::generate();
                let sig = sk.sign(&msg);
                (
                    sk.verifying_key().encode().to_vec(),
                    sig.encode().to_vec(),
                )
            }
        };
        // Host-side sanity (Kaspa-style EncodedVerifyingKey decode)
        let pk_arr = EncodedVerifyingKey::<MlDsa44>::try_from(pk.as_slice()).unwrap();
        let vk = VerifyingKey::<MlDsa44>::decode(&pk_arr);
        let sig = Signature::<MlDsa44>::try_from(sg.as_slice()).unwrap();
        vk.verify(&msg, &sig).expect("host pre-verify");

        builder.write(&pk).unwrap();
        builder.write(&msg).unwrap();
        builder.write(&sg).unwrap();

        let mut h = Sha256::new();
        h.update(&msg);
        let leaf: [u8; 32] = h.finalize().into();
        meta.push(JobMeta {
            messageHex: hex_encode(&msg),
            pkHex: hex_encode(&pk),
            sigHex: hex_encode(&sg),
            leafHex: hex_encode(&leaf),
        });
    }
    let env = builder.build().unwrap();
    let prover = default_prover();
    let prove_info = prover.prove(env, MLDSA_BATCH_ELF).unwrap();
    let receipt = prove_info.receipt;
    receipt.verify(MLDSA_BATCH_ID).expect("local verify");
    let journal = receipt.journal.bytes.clone();
    let root = &journal[8..40];
    let out_dir = PathBuf::from("/tmp/qvitrn-stark");
    fs::create_dir_all(&out_dir).ok();
    let receipt_path = out_dir.join(format!("mldsa-batch-{}.bin", hex_encode(&root[..8])));
    fs::write(&receipt_path, bincode::serialize(&receipt).unwrap()).unwrap();
    let out = ProveOut {
        scheme: "risc0-stark-mldsa44-batch",
        pqSound: true,
        n,
        level,
        rootHex: hex_encode(root),
        imageIdHex: hex_encode(bytemuck::cast_slice::<_, u8>(&MLDSA_BATCH_ID)),
        journalHex: hex_encode(&journal),
        receiptPath: receipt_path.display().to_string(),
        jobs: meta,
        honesty: "RISC Zero STARK receipt. Guest verified each ML-DSA-44 signature (Kaspa-style RustCrypto ml-dsa). No Groth16/BN254. Academic PoC.",
    };
    println!("{}", serde_json::to_string_pretty(&out).unwrap());
}
