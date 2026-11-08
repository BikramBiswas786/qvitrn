//! Batch ML-DSA-44 verify inside RISC Zero (adapted from KaspaKii/kaspa-pq-zk-bench, MIT).
//! STARK-only — no Groth16. pqSound claim requires leaving the receipt uncompressed.
#![no_main]
risc0_zkvm::guest::entry!(main);

use ml_dsa::{EncodedVerifyingKey, MlDsa44, Signature, Verifier, VerifyingKey};
use risc0_zkvm::guest::env;
use sha2::{Digest, Sha256};

fn main() {
    let n: u32 = env::read();
    assert!((1..=8).contains(&n), "n out of range (1..=8 for guest cost)");
    // level tag: 44 only in this guest (65 attempted separately if feasible)
    let level: u32 = env::read();
    assert_eq!(level, 44, "this guest verifies ML-DSA-44 only");

    let mut leaves: Vec<[u8; 32]> = Vec::with_capacity(n as usize);
    for _ in 0..n {
        let pk_bytes: Vec<u8> = env::read();
        let msg: Vec<u8> = env::read();
        let sig_bytes: Vec<u8> = env::read();

        let pk_arr = EncodedVerifyingKey::<MlDsa44>::try_from(pk_bytes.as_slice())
            .expect("bad ML-DSA-44 pk length");
        let vk = VerifyingKey::<MlDsa44>::decode(&pk_arr);
        let sig = Signature::<MlDsa44>::try_from(sig_bytes.as_slice()).expect("bad ML-DSA-44 sig");
        vk.verify(&msg, &sig).expect("ML-DSA-44 verify FAILED");

        let mut h = Sha256::new();
        h.update(&msg);
        leaves.push(h.finalize().into());
    }

    // Merkle fold (duplicate-odd)
    let mut layer = leaves;
    while layer.len() > 1 {
        let mut next = Vec::with_capacity((layer.len() + 1) / 2);
        let mut i = 0;
        while i < layer.len() {
            let left = layer[i];
            let right = if i + 1 < layer.len() { layer[i + 1] } else { left };
            let mut h = Sha256::new();
            h.update(left);
            h.update(right);
            next.push(h.finalize().into());
            i += 2;
        }
        layer = next;
    }
    let root = layer[0];
    env::commit_slice(&n.to_le_bytes());
    env::commit_slice(&level.to_le_bytes());
    env::commit_slice(&root);
}
