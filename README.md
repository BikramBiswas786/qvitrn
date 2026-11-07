# Q-VITRN

Q-VITRN is a public test desk. It lets a person seal a document, a batch of lines, or a small job, then lets anyone else check that seal later without trusting the person who made it.

The seal is not a picture of a stamp. The desk hashes the text, checks a post-quantum signature, and writes a short record to a Hedera Testnet topic. The topic is a public log. Once a line is in that log, the operator cannot quietly take it back.

The site is [qvitrn.vercel.app](https://qvitrn.vercel.app). The same build is also at [qvitrn-desk.vercel.app](https://qvitrn-desk.vercel.app). The source is this repository. The papers are under Papers in the left sidebar.

## What a non-technical reader needs

Imagine a notebook in a library. You write one line: "this exact file existed, and this public key agreed, at this time." You do not write the file itself. Anyone can open the notebook later and see the line. They cannot see a private key, and they cannot edit an old line.

That is the whole product. The hard part is making the agreement hard to forge, including by a future machine that can break today's ordinary signatures. The agreement used here is ML-DSA-65, a lattice signature published by NIST. The notebook is Hedera Consensus Service topic `0.0.11345042`. The small payment token is QVUSD, `0.0.11345194`. It is a test token. It is not a dollar.

## What you can do on the site

1. Open the desk and connect an account, or paste a testnet account id. Do not paste a private key into the page or into a chat.
2. Stamp one document, or batch several lines. The page builds a hash in the browser.
3. The desk checks the lattice signature, stores the large signature in a public file, and writes the short record to the topic.
4. Someone else opens Check, pastes the same text, and sees whether that hash is on the topic.
5. Consume marks a seal as used, so the same seal is not treated as fresh forever.
6. Stages shows which of the ten parts are live and which are only partial.

A successful stamp shows a sequence number. The transaction id often starts with `0.0.10015230`. That is the operator account paying the topic fee. It is not proof that the operator replaced your account. The payee inside the message is the account you connected. Sequence 37 is an example: the payee is `0.0.11353312`, and the operator paid the fee. No token was minted for that stamp.

## The ten stages, in plain words

| Stage | Status | Plain meaning |
| --- | --- | --- |
| 1 Gateway | partial | A named account can authorize a payment. The server does not mint on its own. The operator key is still a server setting. |
| 2 Rollup | live | Many hashes fold into one root. A proof shows one hash was in the set. |
| 3 Notary | live | A real IBM `ibm_fez` job returned 53, 45, and 2 counts. The page does not claim this proves the chip. |
| 4 Identity | live | A lattice public key is tied to an asset id. The secret key is never accepted. |
| 5 Beacon | live | A public drand pulse is hashed onto the topic. It is not quantum randomness. |
| 6 Auction | live | `0.0.11353344` sent 1 QVUSD to `0.0.10728892`. That key was never given to this desk. A missed reveal still does not take tokens. |
| 7 Relay | partial | A transfer can be built here and signed elsewhere. The test signer was still this desk. |
| 8 Sandbox | partial | A local Bell simulation and the IBM counts are shown side by side. They are different measurements. |
| 9 Escrow | partial | A two-of-two account refused a one-key withdrawal. It was later opened because the second phrase was supplied here. |
| 10 Fault | partial | An omitted leaf is named against a root. The 10000 QVUSD bond was not moved. |

Five are live. Five are partial. Partial is the correct word. Changing the label would be a lie.

## Why a chain is involved

A hash on your own website can be edited when nobody is looking. A signature in a PDF depends on a key that a large quantum computer is expected to be able to forge. Hedera's own account keys are still classical. The desk does not replace those keys. It checks a lattice signature off the ledger, then writes a SHA-384 commitment into a log that many mirrors keep. A stranger can re-read the log. That is the narrow reason to use a chain here: a public, ordered, hard-to-erase line.

## What this is not

This is not a quantum computer. The home page can run a small circuit on an ordinary machine. One job did run on IBM hardware. `provesHardware` is false, because a count list can be copied. This is not a dollar stablecoin. This is not a claim that nobody else has ever used a post-quantum signature near a ledger. HashPack currently blocks `https://qvitrn.vercel.app` as a malicious dApp. That block is inside HashPack. The account-id box still works.

## Where the record is

- Topic: [0.0.11345042](https://hashscan.io/testnet/topic/0.0.11345042)
- Token: [0.0.11345194](https://hashscan.io/testnet/token/0.0.11345194)
- Operator: [0.0.10015230](https://hashscan.io/testnet/account/0.0.10015230)
- Guidebook and whitepaper: the Papers page on the site, and `public/papers/` in this repo
- Stage notes: `docs/qvitrn/STAGES.md`

Private keys do not belong in this repository. If one appears in a commit, treat it as burned.
