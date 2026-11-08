#![no_main]

use risc0_zkvm::guest::env;
use sha2::{Digest, Sha256};

risc0_zkvm::guest::entry!(main);

fn main() {
    let n: u32 = env::read();
    assert!((1..=64).contains(&n), "n out of range");
    let mut layer: Vec<[u8; 32]> = Vec::with_capacity(n as usize);
    for _ in 0..n {
        let leaf: [u8; 32] = env::read();
        layer.push(leaf);
    }
    while layer.len() > 1 {
        let mut next: Vec<[u8; 32]> = Vec::with_capacity((layer.len() + 1) / 2);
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
    // Raw bytes in journal for easy host parsing (STARK receipt, no Groth16).
    env::commit_slice(&n.to_le_bytes());
    env::commit_slice(&root);
}
