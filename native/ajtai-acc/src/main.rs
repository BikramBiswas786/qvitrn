//! Ajtai/SIS Merkle accumulator desk CLI (lib-q-lattice-zkp::sigma::accumulator).
//! Honesty: DRAFT / RED / param-pending — cleartext membership only (not ZK). Academic PoC.
use hex::encode as hex_encode;
use lib_q_lattice_zkp::sigma::accumulator::{
    AccNode, AccParams, acc_build_tree, acc_leaf, acc_membership_witness, acc_verify_membership,
    encode_attr_bits,
};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::env;
use std::process;

#[derive(Serialize)]
struct Out {
    mode: &'static str,
    honesty: &'static str,
    n: usize,
    seedHex: String,
    rootDigestHex: String,
    verifyOk: bool,
    leafIndex: usize,
    pathIndex: u32,
    siblingCount: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    members: Option<Vec<String>>,
}

fn digest_root(root: &AccNode) -> String {
    let mut h = Sha256::new();
    for poly in &root.0 .0 {
        for c in &poly.coeffs {
            h.update((*c as i32).to_le_bytes());
        }
    }
    hex_encode(h.finalize())
}

fn leaf_from_member(params: &AccParams, member: &str, i: usize) -> AccNode {
    let mut digest = Sha256::digest(member.as_bytes());
    let mut parent = [0u8; 32];
    parent.copy_from_slice(&digest);
    let mut role = [0u8; 16];
    role.copy_from_slice(&digest[..16]);
    let clearance = (i as u32).wrapping_mul(0x9e37_79b9);
    let attr = encode_attr_bits(clearance, &role, &parent);
    acc_leaf(params, &attr)
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.is_empty() || args[0] == "help" {
        eprintln!("usage: qvitrn-ajtai-acc selftest [n=4] | commit <member>...");
        process::exit(2);
    }
    let cmd = args[0].as_str();
    let members: Vec<String> = if cmd == "selftest" {
        let n: usize = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(4);
        let n = n.next_power_of_two().max(2);
        (0..n).map(|i| format!("member-{i}")).collect()
    } else if cmd == "commit" {
        let mut m: Vec<String> = args[1..].to_vec();
        if m.is_empty() {
            eprintln!("need members");
            process::exit(1);
        }
        while !m.len().is_power_of_two() {
            m.push(format!("pad-{}", m.len()));
        }
        m
    } else {
        eprintln!("unknown cmd");
        process::exit(2);
    };

    let mut seed = [0u8; 32];
    seed.copy_from_slice(&Sha256::digest(b"q-vitrn/ajtai-acc@1/desk-seed"));
    let params = AccParams::from_base_seed(&seed);
    let leaves: Vec<AccNode> = members
        .iter()
        .enumerate()
        .map(|(i, m)| leaf_from_member(&params, m, i))
        .collect();
    let (root, levels) = acc_build_tree(&params, &leaves);
    let leaf_index = 0usize;
    let (path_index, siblings) = acc_membership_witness(&levels, leaf_index);
    let verify = acc_verify_membership(&params, &root, &leaves[leaf_index], path_index, &siblings);
    let out = Out {
        mode: "ajtai-sis-merkle",
        honesty: "libQ Ajtai/SIS Merkle accumulator — DRAFT/RED/param-pending; cleartext membership only (not ZK Stern). Academic desk PoC. Beside merkle-sha384.",
        n: members.len(),
        seedHex: hex_encode(seed),
        rootDigestHex: digest_root(&root),
        verifyOk: verify.is_ok(),
        leafIndex: leaf_index,
        pathIndex: path_index,
        siblingCount: siblings.len(),
        members: Some(members),
    };
    println!("{}", serde_json::to_string_pretty(&out).expect("json"));
    if verify.is_err() {
        process::exit(1);
    }
}
