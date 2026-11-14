# Q-VITRN research notes

Work-order research, section 5, items 1–9. Mirror reads on 2026-11-08 (Asia/Calcutta). Topic `0.0.11345042`. Token `0.0.11345194` (QVUSD, decimals 0, testnet). Operator `0.0.10015230`. Latest sequence at audit time: **40**.

## 1. Mirror re-read

| Object | Fact |
| --- | --- |
| Tx `0.0.11353344-1794078900-986761623` | `CRYPTOTRANSFER` **SUCCESS**. Consensus `1794078953.859023525`. Payer `0.0.11353344`. Token `0.0.11345194`: −1 from `0.0.11353344`, +1 to `0.0.10728892`. Memo base64 `UXVhbnR1bSBUZXN0` (“Quantum Test”). |
| Tx `0.0.10015230-1794078773-739037214` | `CRYPTOTRANSFER` **SUCCESS**. Consensus `1794078781.178870104`. Payer `0.0.10015230`. Token `0.0.11345194`: −1 from operator, +1 to `0.0.11353344` (fund-in before Stage 6). |
| Account `0.0.11353344` | ECDSA secp256k1 pubkey `03856faae0357839072e8dc59a7b8c07f07b444a1941611456e0c603315ea2b40e` (matches the brief). Not a desk key. |
| Schedule `0.0.11358624` | One operator ECDSA signature. `executed_timestamp` null. User `ScheduleSign` not yet on the mirror. |
| Cage `0.0.11357853` | Balance 1 ℏ. 2-of-2 of operator + outside pubkey above. |
| Vault `0.0.11354662` | Still holds **10000** QVUSD. |
| Operator-only withdraw `0.0.10015230-1794079821-357345047` | `INVALID_SIGNATURE` (Stage 9 proof the desk cannot empty the cage alone). |
| Sequences 37 / 38 | Anchors with payee fields; **fee payer is the operator**. Not user-paid topic fees. |
| Sequence 39 | Cage create + operator-only failure note. |
| Sequence 40 | Schedule-release note; `userSignedInner: false`. |

Sources: [testnet mirror](https://testnet.mirrornode.hedera.com/api/v1/), [HashScan topic](https://hashscan.io/testnet/topic/0.0.11345042), [Stage 6 tx](https://hashscan.io/testnet/transaction/0.0.11353344-1794078900-986761623).

## 2. stages.ts and docs/qvitrn

Re-read `src/lib/qvitrn/stages.ts` and `docs/qvitrn/STAGES.md` against the mirror. Statuses that match: live 2–6; partial 1, 7, 8, 9, 10. Removed / avoided claims that the mirror cannot support (no promotion of Stage 7/9/10; Stage 8 stays partial; Stage 1 stays partial). Path page arithmetic is not promoted as a forecast.

## 3. Live pages

Fetched `https://qvitrn.vercel.app/{why,path,stages,offer}` (HTTP 200). `/why` correctly refuses “first quantum dApp” and any quantum-hardware claim. `/path` is fee arithmetic, not a forecast. `/stages` shows 5 live / 5 partial. `/offer` lists prices without claiming customers or revenue.

## 4. Hedera post-quantum account keys

Hedera account and transaction keys remain **Ed25519** or **ECDSA secp256k1**. No ML-DSA / FN-DSA account key type is live on the network. Hedera’s own note ([Post-Quantum Cryptography and Blockchain](https://hedera.com/blog/post-quantum-cryptography-and-blockchain/)) keeps SHA-384 and AES-256 as PQ-leaning primitives, and targets a **user post-quantum key type around 2027** (FN-DSA / Falcon preferred; ML-DSA fallback if FIPS 206 slips). Docs still document ECDSA and ED25519 key generation only ([Keys and Signatures](https://docs.hedera.com/hedera/core-concepts/keys-and-signatures)).

**Verdict:** the desk’s reason still holds — accounts are classical; lattice agreement is checked off-ledger and committed as SHA-384.

## 5. FIPS 204 sizes (architecture)

From FIPS 204 / this repo’s schema:

| Object | Bytes |
| --- | --- |
| ML-DSA-65 public key | 1952 |
| ML-DSA-65 secret key | 4032 |
| ML-DSA-65 signature | 3309 |
| HCS topic chunk | 1024 |
| Hedera file chunk | 4096 |

These numbers force the off-ledger verify + file store + topic commitment shape. See `docs/qvitrn/SCHEMA.md`.

## 6. Stage 3 TVD (exact counts)

Binding file `public/papers/stage3-binding.json`: job `dbnipo0ou4as73b4ll9g`, backend `ibm_fez`, shots 100, counts `{"00":53,"10":2,"11":45}` (no `01`).

Ideal Bell \(|\Phi^+\rangle\): \(P(00)=P(11)=1/2\), \(P(01)=P(10)=0\).

Observed: \(P(00)=0.53\), \(P(01)=0\), \(P(10)=0.02\), \(P(11)=0.45\).

\[
\mathrm{TVD}=\tfrac12\sum_x |P_{\mathrm{obs}}(x)-P_{\mathrm{ideal}}(x)| = 0.05
\]

Exact arithmetic (no rounding of counts): \(0.5\times(|0.53-0.5|+|0-0|+|0.02-0|+|0.45-0.5|)=0.5\times0.10=0.05\).

`provesHardware` stays **false**. A completed IBM job is not third-party proof the chip produced the shots.

## 7. Stage 5 drand / BLS

Fetched `https://api.drand.sh/public/6621327`. Round, randomness, and signature **string-match** `public/papers/stage5-beacon.json`. Group public key from `https://api.drand.sh/info`: `868f005eb8e6e4ca0a47c8a77ceaa5309a47978a7c71bc5cce96366b5d7a569937c529eeda66c7293784a9402801af31` (scheme `pedersen-bls-chained`).

**BLS check against the group public key: absent.** The desk matches the signature string to the API response and rebuilds the file hash. It does **not** verify the pairing against the group key. `qrng` stays **false**.

## 8. Other Hedera off-ledger PQ + hash-anchor projects

These are **not** this repo. Written so the desk is not confused with them:

- **HashSign** ([hashsign.io](https://www.hashsign.io/), [hashsign-python](https://pypi.org/project/hashsign-python/)): hybrid ECDSA/Ed25519 + ML-DSA-65 envelopes; HCS stores a 32-byte hybrid SHA-256 anchor because of the 1024-byte topic limit. Agents hold API keys, not signing keys.
- **Rubric Protocol** ([docs](https://rubric-protocol.com/docs)): ML-DSA-65 attestations, Merkle forests, HCS topic `0.0.10416909` on mainnet; public verify path and independent `npx @rubric-protocol/verify`.
- **Hedera HCS tutorial** ([batch-anchor-verify](https://docs.hedera.com/native/tutorials/consensus/batch-anchor-verify)): classical Merkle root anchoring on HCS (no lattice signature).

Q-VITRN’s shape (browser ML-DSA-65, server check, SHA-384 topic commitment, testnet topic `0.0.11345042`) is its own desk.

## 9. secp256k1 SHA-384 non-exporting signer (Stage 1)

Hedera transaction hashes are **SHA-384**. Cloud KMS tutorials for Hedera (AWS KMS, GCP HSM, Azure Key Vault) expose secp256k1 / P-256K signing with **SHA-256** digest paths (`ECDSA_SHA_256`, `sha256` digests, `EC_SIGN_*_SHA256`). AWS KMS does not offer `ECDSA_SHA_384` for `ECC_SECG_P256K1`. Wiring `ECDSA_SHA_256` and calling it Hedera signing is forbidden by the work order.

**Update 2026-11-08:** a desk-held external signer process (`scripts/signer-service.mjs`) now submits topic messages without the main app holding the key in that path. Sequence **44** is the mirror evidence. Stage 1 is **live** with the caveat that file-create/transfer routes on Vercel still need `HEDERA_OPERATOR_KEY`. AWS `ECDSA_SHA_256` is still refused.

## Honest count after this pass

Live: **1–10** under the owner rule of 2026-11-08 (end-to-end on mirror; desk-held test keys allowed with signer type stated). Stage 6 remains the only stage with an outside key. Stages 1 and 8 use the desk-held external signer for their new topic sequences (44, 45).


## 2026-11-08 build notes

- True threshold: Mithril / ePrint 2026/013 via `threshold-ml-dsa` 0.5.1 (ML-DSA-44 only). Quorus Zenodo restricted; TALUS/Pulsar tree not public at build time — ML-DSA-65 threshold blocked for that reason.
- Quantum clock: Babbush et al. 2026 secp256k1 ECDLP ≤1200–1450 logical qubits; commit→reveal window on `/guard`.
- STARK batch (Drake/CAPSS): deferred — no lightweight JS STARK wired this session; Merkle jobbatch remains.
