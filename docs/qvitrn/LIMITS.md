# What is not a code bug

Commit `76312d1` is the ledger state. A note that stops at `00f30f9` is behind it. Sequences 33, 34, and 35 are on topic `0.0.11345042`.

## Do not deploy the pasted referee

The suggested `QvitrnReferee` contract is not in this repo. It should not be added.

- `require(computedHash != root)` pays out on any mismatch, including a random proof. That is not an omission proof.
- The comment says SHA-256. The code uses `keccak256`. This desk's trees are SHA-384.
- The 10000 QVUSD is in account `0.0.11354662`, not in a contract. A transfer from `address(this)` would fail.
- `ecrecover` does not check a Hedera transaction signature.

## Who can change the remaining partial stages

| Stage | Why it is partial | Who can change it |
| --- | --- | --- |
| 1 | The operator key is an environment variable. | Whoever creates a secp256k1 KMS key and stops pasting the raw key. AWS KMS `ECC_SECG_P256K1` only signs a SHA-256 digest. This SDK signs the transaction with SHA-384, so that signer would be rejected by the network. It is not wired in. |
| 6 | A missed reveal does not take tokens. The test keys were pasted here. | A wallet whose private key is never pasted. The public auction route must stay unable to seize one. |
| 7 | `0.0.10721162` signed the frozen transfer. Its key is on this desk. | Same as stage 6. |
| 8 | The local Bell tape and the `ibm_fez` counts are different measurements. | Nobody. Signing the local tape does not make it the hardware tape. |
| 9 | Cage `0.0.11357853` holds 1 ℏ. Schedule `0.0.11358624` has the operator signature only. | The person who can ScheduleSign for `0.0.11353344`. This desk cannot. |
| 10 | Sequence 34 shows a full leaf outside the root. The bond was not moved. | A second signer who is not this desk, after a real challenge. Not this contract. |
