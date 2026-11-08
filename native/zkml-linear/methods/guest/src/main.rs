#![no_main]
use risc0_zkvm::guest::env;
use sha2::{Digest, Sha256};
risc0_zkvm::guest::entry!(main);

fn main() {
    let n: u32 = env::read();
    assert!((1..=16).contains(&n));
    let mut acc: i64 = 0;
    let mut h = Sha256::new();
    h.update(n.to_le_bytes());
    for _ in 0..n {
        let x: i32 = env::read();
        let w: i32 = env::read();
        acc = acc.saturating_add((x as i64).saturating_mul(w as i64));
        h.update(x.to_le_bytes());
        h.update(w.to_le_bytes());
    }
    let bias: i32 = env::read();
    acc = acc.saturating_add(bias as i64);
    h.update(bias.to_le_bytes());
    let label: u32 = if acc >= 0 { 1 } else { 0 };
    let digest: [u8; 32] = h.finalize().into();
    env::commit_slice(&label.to_le_bytes());
    env::commit_slice(&digest);
}
