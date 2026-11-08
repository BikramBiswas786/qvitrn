//! Q-VITRN SP1 desk prover: prove fibonacci guest with **compressed STARK**.
//! Honesty: pqSound=true only for compressed/core STARK receipts. Groth16/Plonk wraps are NOT pqSound.
use alloy_sol_types::SolType;
use clap::Parser;
use fibonacci_lib::PublicValuesStruct;
use serde::Serialize;
use sha2::{Digest, Sha256};
use sp1_sdk::{
    blocking::{ProveRequest, Prover, ProverClient},
    include_elf, Elf, ProvingKey, SP1Stdin,
};
use std::fs;
use std::path::PathBuf;

const FIBONACCI_ELF: Elf = include_elf!("fibonacci-program");

#[derive(Parser, Debug)]
#[command(author, version, about, long_about = None)]
struct Args {
    #[arg(long)]
    execute: bool,

    #[arg(long)]
    prove: bool,

    #[arg(long, default_value = "10")]
    n: u32,

    /// Write JSON summary here (default /tmp/qvitrn-sp1-prove.json)
    #[arg(long, default_value = "/tmp/qvitrn-sp1-prove.json")]
    out: PathBuf,
}

#[derive(Serialize)]
struct ProveOut {
    scheme: &'static str,
    mode: &'static str,
    proofKind: &'static str,
    pqSound: bool,
    n: u32,
    a: u32,
    b: u32,
    publicValuesHex: String,
    proofDigestSha256: String,
    vkHashSha256: String,
    cycles: Option<u64>,
    honesty: &'static str,
}

fn main() {
    sp1_sdk::utils::setup_logger();
    dotenv::dotenv().ok();
    let args = Args::parse();
    if args.execute == args.prove {
        eprintln!("Error: specify --execute or --prove");
        std::process::exit(1);
    }
    let client = ProverClient::from_env();
    let mut stdin = SP1Stdin::new();
    stdin.write(&args.n);

    if args.execute {
        let (output, report) = client.execute(FIBONACCI_ELF, stdin).run().unwrap();
        let decoded = PublicValuesStruct::abi_decode(output.as_slice()).unwrap();
        let PublicValuesStruct { n, a, b } = decoded;
        let (ea, eb) = fibonacci_lib::fibonacci(n);
        assert_eq!(a, ea);
        assert_eq!(b, eb);
        println!(
            "{}",
            serde_json::json!({
                "ok": true,
                "n": n, "a": a, "b": b,
                "cycles": report.total_instruction_count(),
                "mode": "sp1-stark",
            })
        );
        return;
    }

    let pk = client.setup(FIBONACCI_ELF).expect("setup");
    // Core STARK — PQ-friendly hash/FRI assumptions. Do NOT use .groth16()/.plonk().
    let proof = client
        .prove(&pk, stdin)
        .core()
        .run()
        .expect("compressed prove");
    client
        .verify(&proof, pk.verifying_key(), None)
        .expect("verify");

    let pv = proof.public_values.as_slice();
    let decoded = PublicValuesStruct::abi_decode(pv).expect("decode pv");
    let proof_bytes = bincode::serialize(&proof).unwrap_or_default();
    let proof_digest = hex::encode(Sha256::digest(&proof_bytes));
    let vk_bytes = bincode::serialize(pk.verifying_key()).unwrap_or_default();
    let vk_hash = hex::encode(Sha256::digest(&vk_bytes));

    let out = ProveOut {
        scheme: "sp1-core-stark",
        mode: "sp1-stark",
        proofKind: "core",
        pqSound: true,
        n: decoded.n,
        a: decoded.a,
        b: decoded.b,
        publicValuesHex: hex::encode(pv),
        proofDigestSha256: proof_digest,
        vkHashSha256: vk_hash,
        cycles: None,
        honesty: "SP1 core STARK receipt (no Groth16/Plonk wrap). Guest is fibonacci desk PoC; additive prover backend beside risc0-stark. Academic — not production.",
    };
    fs::write(&args.out, serde_json::to_string_pretty(&out).unwrap()).expect("write out");
    // also keep a compact line for scripts
    println!("{}", serde_json::to_string(&out).unwrap());
}
