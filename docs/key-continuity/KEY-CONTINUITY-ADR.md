# Key continuity ADR

Status: synthetic prototype. Not a production design approval.

vault@2 and hybridAesKey are unchanged. This module creates a new synthetic file and a detached qv-key-continuity@1 envelope. It does not open an existing .qvault.

Four separate values:

- DEK: random 256-bit AES-256-GCM key for that synthetic file.
- Primary recipient: ML-KEM-768. The private key is not the DEK and is not written into the envelope.
- Recovery root: a separate random 256-bit value, split 2-of-3 with shamir-secret-sharing 0.0.4. Shares are wrapped with HKDF-SHA-384 and AES-KWP. The root wraps the DEK with HKDF-SHA-384 and AES-KW.
- Signing keys: ML-DSA-65 and SLH-DSA-SHA2-128f. They do not decrypt the file.

SLH-DSA-SHA2-128f is category 1. It is not a strength match for ML-DSA-65. Both signatures are required. They are produced in one process, so the label is SIMULATED_DUAL_SIGNATURE.

A lost vault@2 key with no pre-existing recovery wrap cannot be restored by adding this sidecar later. An anchor does not restore key material.

Normal rotation appends a new envelope for the same ciphertext. Compromise creates a new DEK and a new ciphertext. Old copies cannot be recalled.
