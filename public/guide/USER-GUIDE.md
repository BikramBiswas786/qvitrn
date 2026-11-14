# Q-VITRN user guide: seal every byte, prove it from the public ledger

**Every byte of every file is sealed with ML-DSA-65 (NIST FIPS 204), and anyone can verify it from the public Hedera mirror, even if our site disappears.** This guide takes you from a fresh browser to a verified seal, then through every page on the desk.

**Why teams look at Q-VITRN**

- **Archives and records:** prove a collection is byte-for-byte what you received, with a check anyone can repeat without trusting you or us.
- **Legal and evidence:** fix a set of files at a moment in time and hand over a receipt the other side can verify independently.
- **AI-agent safety:** hold risky agent changes until a named human approves the exact digest (Action Guard), and receipt every AI job with its prompt, model and output hashes.

**Proof points from recorded testnet runs**

| | |
| --- | --- |
| Seal to receipt, 5 files | **about 4.3 s** |
| Largest batch | **4,096 files, sealed in 26.8 s**, one signature, one commitment |
| Verify with this website blocked | **passed** (`verify.mjs`, mirror only) |
| Cost per seal at Hedera's published fees | **about $0.009** (our arithmetic, an estimate) |
| Price on the desk | **1 QVUSD** of test credit per batch; checking is free |

**Status, plainly:** live on Hedera testnet and open for pilot partners. No independent audit yet, no named users yet, no mainnet topic. QVUSD is test credit, not a dollar.


Desk: https://qvitrn.vercel.app  
Topic (mirror): https://hashscan.io/testnet/topic/0.0.11345042  
Token QVUSD: `0.0.11345194` (testnet, decimals 0 — not a dollar)  
Operator: `0.0.10015230`  
Screenshots: `docs/qvitrn/screenshots/<slug>.png` (also served live at `/guide/screenshots/<slug>.png`). Desktop width 1280; royalty-gate and bridge-fraud also have mobile (412) and after-run result shots.

Everything below is written from **your point of view**: what each left-bar page does, how the mechanism works in plain words, what to click and type, what result to expect, and how to check it on the mirror. Desk test wallets (`agentUserA`–`D`) sign with labeled `signerType`; keys never leave the desk secrets store. `provesHardware=false`, `qrng=false`.

---

## Seal files and Verify (start here)

These two pages are the product: seal in seconds, verify any time from the public mirror (Hedera testnet today). Everything under **Demos** in the sidebar is a testnet demo of the same mechanism. Every demo page carries a Demo label and banner; nothing was removed.

**/seal** (https://qvitrn.vercel.app/seal)
1. Connect MetaMask and press **Set up this wallet (free)** once.
2. Pick 1 to 4096 files. Each file is hashed in your browser, in full: leaf = SHA-384 over `q-vitrn/seal@1`, the file length and every byte. An empty file is refused. Files never leave the browser.
3. Press **Seal N files (1 QVUSD)**. The page signs the batch root with your ML-DSA-65 key. One request checks the batch before anything is charged, then takes 1 QVUSD of credit once for the whole batch. Your key is announced on the witness topic `0.0.11384804` (no admin key, so it cannot be deleted). The desk writes the signature chunks and the leaf list there, then one commitment to the main topic `0.0.11345042`. Seals already on `0.0.11381220` still verify. Five files take about 5 s. A big batch (up to 4096 files) keeps writing over a few more requests with the same payment, and the page shows the progress.
4. You get the commitment sequence (with a mirror link), the witness range, the root, and one inclusion proof per file (**proof.json**). If the desk refuses after payment, the credit is refunded automatically, once.

**/verify** (https://qvitrn.vercel.app/verify)
1. Enter the sequence. The /seal result links here with it filled in. The mirror defaults to `https://testnet.mirrornode.hedera.com`.
2. Optionally add the files, and their proof.json files.
3. Press **Verify from the mirror**. The page runs the same rules as `verify.mjs`, in the browser, and asks only the mirror. The report lists the hosts it contacted. It shows each rule that passed, or `FAIL <CODE>`. A file you add is shown as covered, or as `FILE_NOT_IN_BATCH` (for example, after a one-byte edit).

**Works even if this website disappears:** download `verify.mjs` (https://qvitrn.vercel.app/tools/verify.mjs, a byte-identical copy of `tools/verify.mjs` in the repo) once. Run `npm i @noble/post-quantum@0.7.1 @noble/hashes@2.4.0`, then `node verify.mjs https://testnet.mirrornode.hedera.com <sequence>`. Exit 0 means every rule passed. Format: `SEAL-SPEC.md`. Test cases and run logs: `docs/qvitrn/seal-vectors/`, `docs/qvitrn/seal-runs/`.

Boundary: the seal is ML-DSA-65. Your Hedera account key is still ECDSA, because Hedera has no post-quantum account key type yet.

## Getting started: free, about 2 minutes, nothing to install

![Setup done on /start](screenshots/getting-started-setup.png)

> **What you see:** Desktop (1280): /start after Connect and Set up. The wallet line shows the new account, HBAR, 10 QVUSD and 50 QVUSD of credit, with links to the funding, key-bind and receipt transactions. (Shot taken when the starter HBAR was 1; it is now 0.5.)

You need nothing but a browser. MetaMask is optional: without it, **Use a browser wallet (testnet)** makes a fresh key that stays in this browser. If MetaMask is missing, the page shows **MetaMask not found: install it** (link to https://metamask.io/download/).

1. Open `/start` and press **Connect MetaMask** (or the browser wallet). The page adds Hedera testnet (chain 296) if needed.
2. Press **Set up (free)** and approve one signature (no gas). The PQFaucet2 contract `0.0.11383404` sends 0.5 HBAR for gas, 10 QVUSD to your wallet and 50 QVUSD of service credit into PQSpendGate `0.0.11380194`, and binds an ML-DSA-65 key made in your browser. Your account id (`0.0.x`) appears within a few seconds, without a refresh. The faucet pays each wallet once, enforced on chain; the panel shows its balance and how many more set-ups it can fund.
3. Press **Run** on any service, or **Run all 24**. Every paid run costs **1 QVUSD** of credit (some pages offer 2). You sign each payment with your lattice key; there is no wallet popup per payment.
4. Every result line links to Hashscan and the mirror: the payment receipt on side topic `0.0.11380093`, the gate transaction and the record on topic `0.0.11345042`.

**Every sidebar page works the same way.** Each service page starts with a **Run it with your wallet** panel: connect, set up once, run, evidence links. The page remembers your wallet on reload and fills your account id into the form below.

![Quick run panel on /stamp](screenshots/quick-run-stamp.png)

**If a service refuses after you paid, the credit comes back by itself.** Caps are checked before you pay. If a service still refuses (for example the network is busy), the page asks for a refund: same wallet only, within 30 minutes, once per payment, at most 20 a day. The refund receipt is on the side topic.

**Limits you may see.** 4 wallet set-ups per network per day and 120 for the whole desk; 20 seals per account per hour and 6 per signing key (other accounts are not affected); 1 to 2 QVUSD per payment (desk) and 60 per day (gate). Messages say what to do and whether anything was charged.

**Evidence (9 Nov 2026, 20:11 IST, fresh MetaMask user, 24/24 services passed).**

- Account [0.0.11382016](https://hashscan.io/testnet/account/0.0.11382016) · funding `0.0.10015230@1794235143.639520699` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235143-639520699)) · key bind + credit `0.0.10015230@1794235143.335811312` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235143-335811312)) · setup receipt side #502 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/502))
- Stamp paid with credit, seal topic `0.0.11345042` seq **578** ([Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/578) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/578)); its ML-DSA-65 material is on material topic `0.0.11381220` and `/api/verify?sequence=578` returns `verified: true`
- Every sidebar page via its Quick run panel: 30/30 the same evening (account 0.0.11381945)
- Automatic refund, exactly once even with 3 parallel requests: side #677 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/677))
- Faucet build, same evening 21:49 IST: fresh MetaMask account [0.0.11383102](https://hashscan.io/testnet/account/0.0.11383102), faucet claim [0.0.10015230@1794241011.581721749](https://hashscan.io/testnet/transaction/0.0.10015230@1794241011.581721749), key bind [0.0.10015230@1794241014.909775533](https://hashscan.io/testnet/transaction/0.0.10015230@1794241014.909775533), setup receipt side [#730](https://hashscan.io/testnet/topic/0.0.11380093/message/730); 24/24 services. Pages 30/30 at 21:54 IST (account 0.0.11383149).
- Full run tables and stress numbers: `docs/qvitrn/E2E-REPORT.md`. Faucet design, funding and guard checks: `docs/qvitrn/FAUCET.md`.

---

## Papers

![Papers](screenshots/papers.png)

> **What you see:** Desktop (1280): Papers page listing Guidebook and Whitepaper with Open the PDF links; left sidebar Papers + Desk nav visible.

**What it does.** Opens the guidebook PDF, whitepaper PDF, and ledger sheet — reading material, not a transaction page.

**Mechanism.** Static files under `/papers/…`. No Hedera call from this page.

**What to click.** Sidebar → Papers → Guidebook / Whitepaper / Ledger (each opens in a new tab). Or open `/papers`.

**Expect.** A PDF or spreadsheet download/view. No topic sequence.

**Mirror.** Nothing new is posted. Use the ledger sheet to browse prior topic rows offline.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Page: [https://qvitrn.vercel.app/papers](https://qvitrn.vercel.app/papers)
- Guidebook PDF: [https://qvitrn.vercel.app/papers/guidebook.pdf](https://qvitrn.vercel.app/papers/guidebook.pdf)
- Topic the papers describe: `0.0.11345042` — [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042)

---

## Desk

![Desk](screenshots/desk.png)

> **What you see:** Desktop (1280): Desk home with orientation copy and entry points; full Q-VITRN sidebar on the left.

**What it does.** Home of the desk: short orientation and entry points into stamp / batch / job flows.

**Mechanism.** Landing UI only. Live work happens on the linked pages.

**What to click.** Open `/`. Use the left bar (or mobile “Papers” button) to jump to a tool.

**Expect.** Overview copy and links. No receipt unless you leave this page and run a tool.

**Mirror.** N/A until you run a tool.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Bell-pair circuit anchor: topic `0.0.11345042` seq **157** (`q-vitrn/anchor@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794126293.096923861) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/157)
- GHZ parity anchor: topic `0.0.11345042` seq **158** (`q-vitrn/anchor@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794126370.011617104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/158)
- Operator: `0.0.10015230` — [Hashscan](https://hashscan.io/testnet/account/0.0.10015230) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/accounts/0.0.10015230)

---

## Start

![Start](screenshots/getting-started-setup.png)

> **What you see:** Desktop (1280): the 3-step /start wizard: 1 Connect, 2 Set up, 3 Run services, with a **Run all 24** button and one row per service (price, full-page link, Run).

**What it does.** Gets a brand-new wallet from nothing to a paid service in three steps, then runs any of the 24 services from one list.

**Mechanism.** Set up is one `personal_sign` of `q-vitrn/onboard@1 / evm / nonce / keccak(ML-DSA-65 public key)` plus an ML-DSA-65 signature of the same line. The desk checks both, the per-network and desk caps, then calls `claim(you, keyHash)` on the PQFaucet2 contract `0.0.11383404` (gas 1.7M, memo `qvitrn/faucet-claim@1`). It is sent by the operator desk, or by the backup desk `0.0.11383399` if the operator key fails; the owner guardians added that desk 2 of 3. Refund backing, gate top-ups and bridge/royalty payouts also come from PQFaucet2 (`fundGate`, `payOut`: each reference is used once, with daily caps). The contract refuses a second claim for the same address, any caller but the desk, more than 150 claims a day, or a paused faucet; it sends 0.5 HBAR and 10 QVUSD to your address and 50 QVUSD into the gate, and pays the desk a 2 HBAR gas rebate. Any one of three guardians (the operator and two owner wallets) can pause it; anything else needs 2 of 3. The older atomic transfer from the operator account is still available as an opt-in mode (`QVITRN_ONBOARD_SOURCE=operator`). The desk then calls `onboard()` on PQSpendGate `0.0.11380194`, which stores the key hash and your credit. A payment is an ML-DSA-65 signature over `service / amount / payment number / request hash`. **The contract cannot verify ML-DSA itself:** the desk verifies the lattice signature off-chain; the desk accepts only 1–2 QVUSD per payment; the contract enforces the bound key hash, a strictly increasing payment number, one use per authorization, a hard cap of 5 QVUSD per payment and 60 per day, and refuses credit it cannot back. You can withdraw unspent credit at any time. Hedera still moves the token with classical keys.

**What to click / type.**
1. Open `/start`. Press **Connect MetaMask** or **Use a browser wallet (testnet)**.
2. Press **Set up (free)**; approve one signature.
3. Press **Run** on a row, or **Run all 24**.

**Expect.** "Set up ✓" and your account id within seconds; each row turns ✓ with evidence links, or ✗ with a plain reason and, if you had paid, the refund receipt. Reload keeps your wallet.

**Mirror.** Setup and payment receipts on side topic `0.0.11380093`; records on `0.0.11345042`; new seal material (ML-DSA-65 key and signature) in 1 KB chunks on witness topic `0.0.11384804`, which has no admin key. Earlier material on `0.0.11381220` still checks. `/api/verify?sequence=` reads either topic from the mirror.

**Legacy faucet (deprecated, empty).** The older ServicePass claim (10,000 test QVUSD once per address, contract `0.0.11377253`) is retired: on 9 Nov its last 98 claims were made by test accounts and forwarded to PQFaucet, so it holds 0 QVUSD. `/papers/service-pass.json` marks it `deprecated` with `supersededBy: 0.0.11382694`; `POST /api/pass` answers 410; /start does not show it.

**Evidence.** See Getting started above and `docs/qvitrn/E2E-REPORT.md`. Faucet and retired ServicePass records:

- PQFaucet2: `0.0.11383404` — [Hashscan](https://hashscan.io/testnet/contract/0.0.11383404) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/contracts/0.0.11383404). Backup desk `0.0.11383399`. PQFaucet v1 `0.0.11382694` is paused and empty (moved to v2 by two owner guardians).
- ServicePass (deprecated): `0.0.11377253` — [Hashscan](https://hashscan.io/testnet/contract/0.0.11377253) · [token balance 0 (mirror)](https://testnet.mirrornode.hedera.com/api/v1/accounts/0.0.11377253/tokens?token.id=0.0.11345194) · deployment record seq **226** [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/226)

---

## Stamp

![Stamp](screenshots/stamp.png)

> **What you see:** Desktop (1280): Stamp form with text box, mode controls, and seal action ready to post an ML-DSA-65 commitment.

**What it does.** Put a SHA-384 commitment of your text on the HCS topic, with an ML-DSA-65 (or hybrid Falcon) signature verified off-ledger.

**Mechanism.** You type (or paste) text. The browser never uploads the plaintext for the default path that hashes client-side; the server verifies the lattice signature and posts a small JSON note to topic `0.0.11345042`. Additive modes (plain ML-DSA-65, Falcon hybrid, audit stamp) sit side by side — older modes stay valid.

**What to click / type.**
1. Open `/stamp`.
2. Enter text in the box.
3. Pick a mode if offered (default ML-DSA-65).
4. Click the stamp / seal button.
5. Wait for the receipt panel.

**Expect.** A topic sequence number, topic tx id, and honesty line. `signerType` states desk-held vs outside key.

**Mirror.** Open https://hashscan.io/testnet/topic/0.0.11345042 and jump to the sequence, or follow the on-page mirror link.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- ML-DSA-65 document stamp (default mode): topic `0.0.11345042` seq **227** (`q-vitrn/anchor@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794221692.023082104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/227)
- Falcon-512 stamp: topic `0.0.11345042` seq **228** (`q-vitrn/falcon-stamp@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794222694.563122593) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/228)
- Falcon-512 + ML-DSA-65 hybrid: topic `0.0.11345042` seq **229** (`q-vitrn/falcon-hybrid-stamp@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794222699.158253620) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/229)
- ML-DSA-65 + SLH-DSA hybrid: topic `0.0.11345042` seq **230** (`q-vitrn/hybrid-stamp@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794222704.558258264) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/230)
- Health audit-record stamp: topic `0.0.11345042` seq **100** (`q-vitrn/health-audit@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794110139.031556104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/100)
- Finance audit-record stamp: topic `0.0.11345042` seq **101** (`q-vitrn/finance-audit@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794110139.691516104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/101)

---

## Batch

![Batch](screenshots/batch.png)

> **What you see:** Desktop (1280): Batch seal UI for up to 32 lines under one Merkle root.

**What it does.** Seal up to 32 lines under one Merkle root in a single topic message.

**Mechanism.** Each line is hashed; a root is built; one ML-DSA-65 covers the batch root; the note is posted once.

**What to click / type.**
1. Open `/batch`.
2. Enter one line per row (or paste a list).
3. Click seal / submit.
4. Read the root and sequence in the receipt.

**Expect.** One sequence for the whole batch, plus the root hex.

**Mirror.** Same topic; message body shows the batch schema and root.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Batch seal anchor: topic `0.0.11345042` seq **222** (`q-vitrn/anchor@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794169558.551300104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/222)

---

## Rollup

![Rollup](screenshots/rollup.png)

> **What you see:** Desktop (1280): Rollup page with the stage-2 rollup run control and honesty copy.

**What it does.** Stage-2 style rollup: fold prior work into a posted rollup note.

**Mechanism.** The desk recomputes a fixed rollup and anchors it. Signer type is labeled on the receipt.

**What to click.** Open `/rollup` → run the rollup action → copy the sequence.

**Expect.** A rollup receipt with sequence and honesty.

**Mirror.** Topic sequence for the rollup message.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Stage 2 rollup root (n=3): topic `0.0.11345042` seq **16** (`q-vitrn/stage@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794053667.071768283) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/16)

---

## Job

![Job](screenshots/job.png)

> **What you see:** Desktop (1280): Job page circuit picker (Bell / Deutsch / …) and run control.

**What it does.** Run a fixed small circuit (Bell, Deutsch, triangle, GHZ, …) and anchor the result.

**Mechanism.** The operator recomputes the circuit; a commitment is posted. Not a quantum processor — classical recompute with an honest label.

**What to click.** Open `/job` → pick a circuit → run → read the receipt.

**Expect.** Circuit name, output bits / scores, topic sequence.

**Mirror.** Topic message with job schema.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Job receipt anchor: topic `0.0.11345042` seq **154** (`q-vitrn/anchor@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794121563.829793104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/154)
- ML-KEM-768 wrapped payload: topic `0.0.11345042` seq **183** (`q-vitrn/kem-payload@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794155625.661344104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/183)
- HQC wrapped payload (live after the 9 Nov fix): topic `0.0.11345042` seq **239** (`q-vitrn/hqc-payload@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794223786.786735479) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/239)

---

## Relay

![Relay](screenshots/relay.png)

> **What you see:** Desktop (1280): Relay / caller form with capped paid-call fields.

**What it does.** Relayed caller path (MCP / paid call pattern) with caps.

**Mechanism.** A gross above the micro-USD cap is refused. Successful calls leave a topic note.

**What to click.** Open `/relay` → fill the call fields → submit.

**Expect.** Either a clear refusal (cap) or a receipt with sequence.

**Mirror.** Topic sequence when accepted.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Relay submit record: topic `0.0.11345042` seq **33** (`q-vitrn/stage@2`) — [Hashscan](https://hashscan.io/testnet/transaction/1794073612.054736658) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/33)
- User-signed 1 QVUSD transfer (operator did not sign): `0.0.10721162@1794073606.312286123` (SUCCESS) — [Hashscan](https://hashscan.io/testnet/transaction/1794073611.334805512) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10721162-1794073606-312286123)

---

## Escrow

![Escrow](screenshots/escrow.png)

> **What you see:** Desktop (1280): Escrow release/refund controls for tiny testnet QVUSD.

**What it does.** Classical escrow / release demo on testnet QVUSD.

**Mechanism.** Funds sit under a cage key policy; release or refund posts a note. Tiny amounts only.

**What to click.** Open `/escrow` → follow release / refund buttons with the shown account ids.

**Expect.** Transfer tx + topic sequence, or a clear error.

**Mirror.** Account balances on Hashscan + topic note.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Stage 9 schedule-release record: topic `0.0.11345042` seq **40** (`q-vitrn/stage@2`) — [Hashscan](https://hashscan.io/testnet/transaction/1794084834.000180104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/40)
- That schedule (created, not executed; the record says the user did not sign): `0.0.11358624` — [Hashscan](https://hashscan.io/testnet/schedule/0.0.11358624) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/schedules/0.0.11358624)
- Early-release path: schedule deleted, release SUCCESS: topic `0.0.11345042` seq **25** (`q-vitrn/stage@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794054193.745060462) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/25)

---

## Tescrow

![Tescrow](screenshots/tescrow.png)

> **What you see:** Desktop (1280): Threshold escrow — mint parties, register policy, release with k-of-n ML-DSA-65.

**What it does.** Threshold post-quantum escrow: N parties register ML-DSA-65 keys; k signatures release.

**Mechanism.** Browser mints party keys (secrets stay in the tab). Register posts the policy; release verifies k signatures then schedules the classical transfer. This is multi-signature aggregation, not a lattice threshold scheme.

**What to click / type.**
1. Open `/tescrow`.
2. Mint parties (alice/bob/carol).
3. Set k (e.g. 2), cage id, beneficiary, amount, nonce.
4. Register → then Release with k approvals.

**Expect.** Policy id, then release sequence / schedule tx.

**Mirror.** Topic messages for register + release; account for the cage.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Threshold escrow anchor: topic `0.0.11345042` seq **177** (`q-vitrn/tescrow-anchor@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794155516.761367785) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/177)
- Earlier threshold escrow anchor: topic `0.0.11345042` seq **43** (`q-vitrn/tescrow-anchor@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794099436.553399571) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/43)

---

## T-threshold

![Tthreshold](screenshots/tthreshold.png)

> **What you see:** Desktop (1280): True threshold ML-DSA-44 research UI beside multi-sig tescrow.

**What it does.** True threshold ML-DSA-44 path (Mithril-style research mode) beside the multi-sig tescrow.

**Mechanism.** Additive mode: threshold share combine → verify → anchor. Desk wallets label `signerType`.

**What to click.** Open `/tthreshold` → follow register / combine / release steps on the form.

**Expect.** Combined signature verify + topic sequence.

**Mirror.** Topic note with threshold schema.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Threshold ML-DSA anchor: topic `0.0.11345042` seq **181** (`q-vitrn/tthreshold-anchor@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794155621.650757985) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/181)
- Signing round: topic `0.0.11345042` seq **69** (`q-vitrn/tthreshold-round@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794105358.294158170) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/69)
- Hybrid cover: topic `0.0.11345042` seq **104** (`q-vitrn/tthreshold-hybrid-cover@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794110145.751537104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/104)

---

## Ladder

![Ladder](screenshots/ladder.png)

> **What you see:** Desktop (1280): Payment/proof ladder with additive rung modes (STARK, Falcon, hybrids).

**What it does.** Payment / proof ladder: climb modes (STARK, Falcon, hybrids) with tiny QVUSD steps.

**Mechanism.** Each rung posts a labeled mode. Older rungs stay valid (additive). Falcon hybrid and SP1 core STARK are available as research modes.

**What to click.** Open `/ladder` → pick a rung / mode → run → read seq.

**Expect.** Per-rung sequence and `signerType`.

**Mirror.** Topic sequences listed in the receipt.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Ladder anchor: topic `0.0.11345042` seq **180** (`q-vitrn/ladder-anchor@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794155619.241368477) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/180)
- Falcon-512 cover: topic `0.0.11345042` seq **237** (`q-vitrn/ladder-falcon-cover@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794222775.181491091) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/237)
- Falcon-1024 cover: topic `0.0.11345042` seq **238** (`q-vitrn/ladder-falcon-cover@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794222776.626784330) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/238)
- Falcon hybrid cover: topic `0.0.11345042` seq **120** (`q-vitrn/ladder-falcon-hybrid-cover@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794113581.408299329) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/120)
- ML-DSA + SLH-DSA hybrid cover: topic `0.0.11345042` seq **105** (`q-vitrn/ladder-hybrid-cover@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794110146.506974104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/105)
- PQ accumulator (Merkle SHA-384): topic `0.0.11345042` seq **231** (`q-vitrn/pq-accumulator@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794222709.427035396) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/231)

---

## Custody

![Custody](screenshots/custody.png)

> **What you see:** Desktop (1280): Custody evidence / KEM pack controls aimed at the custody topic.

**What it does.** Custody evidence pack / KEM payload notes on the custody topic.

**Mechanism.** ML-KEM (and related) payloads are sealed and anchored on custody topic `0.0.11361992` (and/or main topic per mode).

**What to click.** Open `/custody` → run the pack / verify actions shown.

**Expect.** Custody topic sequence or verify result.

**Mirror.** https://hashscan.io/testnet/topic/0.0.11361992

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Custody root on the main topic: topic `0.0.11345042` seq **199** (`q-vitrn/custody-root@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794163277.820320104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/199)
- Custody root on the custody topic: topic `0.0.11361992` seq **9** (`q-vitrn/custody-root@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794163276.971166104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11361992/messages/9)
- ML-KEM-768 sealed pack: topic `0.0.11361992` seq **2** (`q-vitrn/custody-root@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794110137.166456306) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11361992/messages/2)

---

## Migrate

![Migrate](screenshots/migrate.png)

> **What you see:** Desktop (1280): Migration verify form — mode select plus topic sequence input.

**What it does.** Verify an ECDSA → ML-DSA-65 (or threshold-2of3) migration bind already anchored.

**Mechanism.** You paste a topic sequence; the server fetches and verifies the dual-sign ceremony receipt. Dual-sign itself is offline then anchored (see demos).

**What to click / type.**
1. Open `/migrate`.
2. Pick mode (`ecdsa-mldsa65` or `threshold-2of3-mldsa65`).
3. Paste sequence → Verify receipt.

**Expect.** JSON verify result (`ok` + detail).

**Mirror.** The sequence you verified on the main topic.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- ECDSA to ML-DSA-65 bind receipt: topic `0.0.11345042` seq **197** (`q-vitrn/migrate@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794155774.401433104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/197)
- Threshold migration receipt: topic `0.0.11345042` seq **99** (`q-vitrn/migrate@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794110135.491595191) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/99)

---

## Guard

![Guard](screenshots/guard.png)

> **What you see:** Desktop (1280): Guard approve-before-spend — mint key, register, prepare spend fields.

**What it does.** Approve-before-spend: bind ML-DSA-65 to an account, then PQ-signed spend prepare (optional quantum-clock wait).

**Mechanism.** Register posts pk binding. Prepare verifies spend signature. Classical funds sit in a 2-of-2 cage; classical-only prepare is refused.

**What to click / type.**
1. Open `/guard`.
2. Set account ids → Mint key → Register.
3. Set cage / to / amount / nonce → Prepare spend (and clock path if shown).

**Expect.** Register sequence, then prepare / schedule detail.

**Mirror.** Topic register + spend notes; cage account.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Guard register: topic `0.0.11345042` seq **236** (`q-vitrn/guard@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794222743.678274673) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/236)
- Guarded spend receipt: topic `0.0.11345042` seq **176** (`q-vitrn/guard-receipt@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794155513.897980375) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/176)
- Bond: topic `0.0.11345042` seq **82** (`q-vitrn/guard-bond@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794107913.439924484) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/82)
- Slash: topic `0.0.11345042` seq **84** (`q-vitrn/guard-slash@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794107916.601207104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/84)

---

## Job batch

![Job batch](screenshots/jobbatch.png)

> **What you see:** Desktop (1280): Job batch form with worker/owner fields and proof-gated options.

**What it does.** Batch of jobs with optional STARK / SP1 proof-gated royalty research path.

**Mechanism.** Worker / data-owner desk wallets; proof modes are additive. Tiny QVUSD only.

**What to click.** Open `/jobbatch` → fill worker/owner → run the posted ops → read sequences.

**Expect.** Job batch receipt; optional proof flag (`pqSound` etc.).

**Mirror.** Topic sequences in the receipt.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Merkle batch: topic `0.0.11345042` seq **194** (`q-vitrn/jobbatch@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794155640.288258015) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/194)
- STARK batch, n=2: topic `0.0.11345042` seq **113** (`q-vitrn/jobbatch-mldsa@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794113133.111992104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/113)
- STARK digest: topic `0.0.11345042` seq **74** (`q-vitrn/jobbatch-stark@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794105455.973641036) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/74)
- SP1 prover record: topic `0.0.11345042` seq **122** (`q-vitrn/prover-backend@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794116656.070139860) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/122)

---

## Attest

![Attest](screenshots/attest.png)

> **What you see:** Desktop (1280): Bridge attest — chain select, fetch header, verify sequence.

**What it does.** Fetch a foreign-chain header (Sepolia / Bitcoin testnet) and verify an anchored attest sequence.

**Mechanism.** Fetch pulls public header data. Threshold ML-DSA-65 sign is offline; anchor + verify use the topic.

**What to click.** Open `/attest` → pick chain → Fetch header → (after offline sign/anchor) Verify sequence.

**Expect.** Header JSON; later a verify receipt.

**Mirror.** Attest message sequence on the topic.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Sepolia header attestation: topic `0.0.11345042` seq **182** (`q-vitrn/bridge-attest@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794155624.298187104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/182)

---

## Auction2

![Auction2](screenshots/auction2.png)

> **What you see:** Desktop (1280): Auction2 commit–reveal fields with drand load and bid inputs.

**What it does.** Commit–reveal auction with drand randomness (qrng stays false).

**Mechanism.** Bid commitment from reveal fields; drand round seeds fairness; PQ signature covers the bid path; topic anchors commits/reveals.

**What to click / type.**
1. Open `/auction2`.
2. Load drand → set auction id, account, price, size, salt.
3. Compute commitment → submit commit / reveal as the buttons show (with PQ sig fields when required).

**Expect.** Drand round, commitment hex, topic sequences.

**Mirror.** Auction messages on the topic.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Commit: topic `0.0.11345042` seq **188** (`q-vitrn/auction2-commit@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794155631.781427104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/188)
- Draw (drand): topic `0.0.11345042` seq **189** (`q-vitrn/auction2-draw@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794155632.501438104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/189)

---

## Bridge fraud

![Bridge fraud](screenshots/bridge-fraud.png)

> **What you see:** Desktop (1280): Idle Bridge fraud form — desk wallet picker, chain, bond, Claim then Challenge buttons (Challenge disabled until claim).


![Bridge fraud mobile](screenshots/bridge-fraud-mobile.png)

> **What you see:** Mobile (412): Optimistic bridge fraud form (wallet, chain, bond, Claim / Challenge) on a narrow screen.

![Bridge fraud after run](screenshots/bridge-fraud-result.png)

> **What you see:** After a full desk run with wallet D: Live results show Claim seq, Resolve seq, claimHash, and Payout tx links — fraud challenge completed and tiny bond paid to the challenger.

**What it does.** Optimistic bridge claim → fraud challenge. A conflicting block hash + ML-DSA-65 wins a tiny bond.

**Mechanism.** Claim posts an optimistic header claim (claimer = operator). Challenge mints ephemeral ML-DSA-65 on the server, verifies fraud (conflicting hash ≠ claim), pays 1–2 QVUSD to the desk challenger wallet, and anchors the resolve note. Mode: `optimistic-fraud` (additive). No real TVL.

**What to click / type.**
1. Open `/bridge-fraud`.
2. Pick a **desk test wallet** (fresh `agentUserD` or an already-used A/B/C).
3. Pick chain + bond (1–2).
4. Click **1. Claim** → wait for claim seq + mirror links.
5. Click **2. Challenge** → wait for resolve seq + payout tx.

**Expect.** Claim sequence, claimHash, resolve sequence, payout tx, `signerType` (e.g. `desk-held-agentUserD-fresh`). Clear red error text if a step fails.

**Mirror.** Claim and resolve sequences on https://hashscan.io/testnet/topic/0.0.11345042 — plus the payout transfer on the challenger account.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Claim: topic `0.0.11345042` seq **234** (`q-vitrn/bridge-fraud@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794222726.525341733) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/234)
- Fraud challenge resolved: topic `0.0.11345042` seq **235** (`q-vitrn/bridge-fraud-resolve@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794222731.387274931) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/235)

**Two-wallet mode (second real wallet challenges).** Under **Who plays the challenger?** pick **A second real wallet**, or open `/bridge-fraud?mode=two`. The desk test wallet stays the default.

![Two-wallet bridge: claim](screenshots/two-wallet-bridge-claim.png)

> **What you see:** Wallet A after **Open claim (pays bond)**: the claim number, a share link for wallet B and the Hashscan links for the bond payment and the claim record.

![Two-wallet bridge: challenge](screenshots/two-wallet-bridge-challenge.png)

> **What you see:** Wallet B (another browser) after **Challenge with a fraud proof**: "Fraud proof accepted. 1 QVUSD bond paid to your account", with the resolve record and the payout transaction.

1. Wallet A: set up, enter a bond (1–2) and a window (30–900 s, default 300), press **Open claim (pays bond)**. The bond is a normal ML-DSA-65 gate payment. Send B the claim number or the share link.
2. Wallet B (a different wallet with its own bound lattice key): enter the claim number, press **Look up**, then **Challenge with a fraud proof** inside the window. The bond goes to B, once.
3. If nobody challenges, A presses **Take bond back (after the window)**.

Refused on purpose: A challenging its own claim, a key not bound to the wallet, a second challenge, a reused payment, taking the bond back while the window is open. Treasury moves and topic posts are still done by the desk server.

**Two-wallet evidence (9 Nov 2026, 21:46 IST, two browsers).** Claim [#663](https://hashscan.io/testnet/topic/0.0.11345042/message/663) (bond receipt side [#734](https://hashscan.io/testnet/topic/0.0.11380093/message/734)), resolve [#666](https://hashscan.io/testnet/topic/0.0.11345042/message/666), payout to `0.0.11383106` [0.0.10015230@1794241053.493488568](https://hashscan.io/testnet/transaction/0.0.10015230@1794241053.493488568). API run at 21:34 IST: claim [#622](https://hashscan.io/testnet/topic/0.0.11345042/message/622), resolve [#623](https://hashscan.io/testnet/topic/0.0.11345042/message/623), payout [0.0.10015230@1794240282.579441955](https://hashscan.io/testnet/transaction/0.0.10015230@1794240282.579441955).

---

## Royalty gate

![Royalty gate](screenshots/royalty-gate.png)

> **What you see:** Desktop (1280): Idle Royalty gate form — desk wallet picker, epoch, amount, Checkpoint then Pay (Pay disabled until checkpoint).


![Royalty gate mobile](screenshots/royalty-gate-mobile.png)

> **What you see:** Mobile (412): same Checkpoint-gated royalty form stacked for a narrow viewport; Papers hamburger replaces the persistent sidebar.

![Royalty gate after run](screenshots/royalty-gate-result.png)

> **What you see:** After a full desk run with wallet D (`0.0.11363363`, `desk-held-agentUserD-fresh`): Live results show Checkpoint seq and Pay seq with Hashscan tx links, plus the transfer receipt — Pay royalty completed.

**What it does.** Checkpoint-gated royalty: pay a tiny QVUSD royalty only after an HCS checkpoint confirms the epoch root.

**Mechanism.** Checkpoint: server mints ML-DSA-65, signs the checkpoint canonical, posts to HCS. Pay: server mints ML-DSA-65 over the payment canonical, operator sends 1–2 QVUSD to the selected desk beneficiary, posts the pay note. Mode: `checkpoint-gated` (additive). No real TVL.

**What to click / type.**
1. Open `/royalty-gate`.
2. Pick a **desk test wallet** (beneficiary).
3. Set epoch and amount (1–3).
4. Click **1. Checkpoint** → note the seq + Hashscan link.
5. Click **2. Pay royalty** → note pay seq + transfer tx.

**Expect.** Checkpoint seq, pay seq, transfer tx, `signerType`. Errors show in plain language (e.g. operator key missing, amount cap, verify fail).

**Mirror.** Both sequences on the topic; transfer on the beneficiary account https://hashscan.io/testnet/account/&lt;id&gt;.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Checkpoint: topic `0.0.11345042` seq **232** (`q-vitrn/royalty-checkpoint@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794222715.601566953) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/232)
- Royalty paid after checkpoint: topic `0.0.11345042` seq **233** (`q-vitrn/royalty-gate@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794222721.882227285) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/233)

**Two-wallet mode (second real wallet is the beneficiary).** Pick **A second real wallet** or open `/royalty-gate?mode=two`. The desk test wallet stays the default.

![Two-wallet royalty: collect](screenshots/two-wallet-royalty-collect.png)

> **What you see:** Wallet B after **3. Collect with my lattice key**: "Collected 1 QVUSD into 0.0.x. The checkpoint exists, so the royalty paid", with the collect record and the payout transaction.

1. Wallet A: press **1. Anchor checkpoint** (signed by A's bound lattice key), enter wallet B's address (0x…) and a royalty of 1–2 QVUSD, press **2. Pay royalty to wallet B** (a gate payment from A's credit). Send B the offer number or the share link.
2. Wallet B: enter the offer number, press **Look up**, then **3. Collect with my lattice key**. Only the named beneficiary can collect, once.

**Two-wallet evidence (9 Nov 2026, 21:46 IST, two browsers).** Checkpoint [#668](https://hashscan.io/testnet/topic/0.0.11345042/message/668), offer [#670](https://hashscan.io/testnet/topic/0.0.11345042/message/670) (payment side [#740](https://hashscan.io/testnet/topic/0.0.11380093/message/740)), collect [#674](https://hashscan.io/testnet/topic/0.0.11345042/message/674), payout [0.0.10015230@1794241083.487776711](https://hashscan.io/testnet/transaction/0.0.10015230@1794241083.487776711). API run at 21:34 IST: checkpoint [#624](https://hashscan.io/testnet/topic/0.0.11345042/message/624), offer [#625](https://hashscan.io/testnet/topic/0.0.11345042/message/625), collect [#626](https://hashscan.io/testnet/topic/0.0.11345042/message/626), payout [0.0.10015230@1794240305.199721532](https://hashscan.io/testnet/transaction/0.0.10015230@1794240305.199721532).

---

## SegWit witness

![SegWit witness](screenshots/segwit.png)

> **What you see:** Desktop (1280): /segwit page. Account id and message fields, Cut lattice signature, Sign with MetaMask, Anchor, the limits line, and the paid file-read box.

**What it does.** Puts a whole 3,309-byte ML-DSA-65 signature (with its message and public key) on the public topic in 1 KB chunks, plus a short note that names the first chunk and the SHA-384.

**Mechanism.** The lattice key signs your message in the browser. The desk issues a one-time nonce (10 minutes) bound to your account and the message hash. Your account's ECDSA key signs `q-vitrn/segwit@1 / account / messageSha384 / nonce` with MetaMask `personal_sign`. The server checks both signatures and the nonce, then writes the chunks and the note. Limits: message up to 512 characters, at most 6 chunks, 6 writes per IP per hour and 6 per account per day, checked before the page charges you; a 200-a-day desk total (counted on the mirror) is only a cost backstop. The file reader pays a FileContentsQuery of at most 0.1 ℏ, only for file ids this topic already names, 10 reads per IP per hour and 60 paid reads per hour for the desk; results are cached. zk is false. The account must be an ECDSA account whose mirror `evm_address` is its key alias.

**What to click / type.**
1. Open `/segwit`. Type the account id and a message.
2. **Cut lattice signature**.
3. **Sign with MetaMask** — this fetches the nonce and asks MetaMask to sign the line shown. (Or **Get nonce only**, sign elsewhere, paste the hex.)
4. **Anchor**.
5. Optional: put a file id in **Read file** and press it.

**Expect.** `chunkSequence`, `chunkTotal`, `noteSequence`, `mirrorReadable: true`. Refusals name the reason (nonce missing, used, expired; limit; message too long).

**Mirror.** The chunks are consecutive topic messages with `chunk_info`; the note is the next message.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- First of 6 witness chunks: topic `0.0.11345042` seq **207** (`raw chunk`) — [Hashscan](https://hashscan.io/testnet/transaction/1794168477.883303182) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/207)
- Note naming chunks 207–212: topic `0.0.11345042` seq **213** (`q-vitrn/segwit@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794168478.843416104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/213)
- Note for chunks 214–219 (chunk 5 landed before chunk 4): topic `0.0.11345042` seq **220** (`q-vitrn/segwit@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794168573.331387104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/220)
- Earlier note naming file 0.0.11370755: topic `0.0.11345042` seq **202** (`q-vitrn/segwit@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794168302.323403104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/202)
- Limits (JSON): [https://qvitrn.vercel.app/api/segwit](https://qvitrn.vercel.app/api/segwit)

---

## Lattice cage

![Lattice cage](screenshots/cage.png)

> **What you see:** Desktop (1280): /cage page. Headline "A no-admin contract with one pre-sealed exit", the honest explanation, links to the contract, refused drain and release, and the Check the signature off-chain button.

![Lattice cage after check](screenshots/cage-result.png)

> **What you see:** After pressing Check the signature off-chain: the JSON receipt says `ML-DSA-65 matches the sealed leaf`, `onChainMldsa: false`, `baseLayerPostQuantum: false`.

**What it does.** Shows a Hedera contract with no admin key that held 1 QVUSD and had exactly one exit, sealed at deployment.

**Mechanism.** At deployment the operator sealed one Merkle leaf: recipient, amount, nonce and keccak256 of an ML-DSA-65 signature. Anyone can call `release` with that leaf; it pays only that recipient, once. **The contract does not verify ML-DSA on-chain.** The signature is checked off-chain by `/api/cage` and by anyone who reads the public file. Because the operator chose the sealed leaf, the lattice signature adds no on-chain protection. What the run shows is narrower: with no admin key, the operator's ECDSA key could not pull the token (INVALID_SIGNATURE) or change the code (MODIFYING_IMMUTABLE_CONTRACT).

**What to click.** Open `/cage` → read the links → press **Check the signature off-chain**.

**Expect.** A JSON receipt with `detail: "ML-DSA-65 matches the sealed leaf."` and the recorded statuses. No new transaction.

**Mirror.** The contract page lists the deploy, the refused pull, the reverted wrong leaf, the release and the reverted replay.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Cage record: topic `0.0.11345042` seq **225** (`q-vitrn/lattice-cage@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794197533.106237330) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/225)
- Cage contract (no admin): `0.0.11375395` — [Hashscan](https://hashscan.io/testnet/contract/0.0.11375395) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/contracts/0.0.11375395)
- Funding, 1 QVUSD: `0.0.10015230@1794197499.604425147` (SUCCESS) — [Hashscan](https://hashscan.io/testnet/transaction/1794197506.766990104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794197499-604425147)
- Operator pull, refused: `0.0.10015230@1794197506.160784478` (INVALID_SIGNATURE) — [Hashscan](https://hashscan.io/testnet/transaction/1794197510.906339104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794197506-160784478)
- Wrong leaf, reverted: `0x8b62276429f6ae04…` (REVERT) — [Hashscan](https://hashscan.io/testnet/transaction/1794197511.986183104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0x8b62276429f6ae04a9c34b94667bce21d3087049d7d19950828b3b1b7ae84138)
- Sealed leaf release: `0x663535eb50133f6d…` (SUCCESS) — [Hashscan](https://hashscan.io/testnet/transaction/1794197520.746304438) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0x663535eb50133f6dae947300afa27eeddf490aa5951978493247279fea7d324d)
- Replay, reverted: `0xe10de0c17e7370b8…` (REVERT) — [Hashscan](https://hashscan.io/testnet/transaction/1794197525.426034104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0xe10de0c17e7370b8eb57001bc5923711e37a174166e86edcd9efe8ca97400023)
- Off-chain ML-DSA-65 check (JSON): [https://qvitrn.vercel.app/api/cage](https://qvitrn.vercel.app/api/cage)

---

## Stages

![Stages](screenshots/stages.png)

> **What you see:** Desktop (1280): Ten-stage status board with Open /… links into operable desk pages.

**What it does.** Read-only board of the ten live stages with status, detail, and signer type — plus links into the operable pages.

**Mechanism.** `runStages()` executes local checks and shows labeled outputs. Operating a stage means opening its linked page (stamp, rollup, …).

**What to click.** Open `/stages` → read rows → follow “Open /…” links to run that stage.

**Expect.** Ten rows with `signerType` in the output line.

**Mirror.** Use the linked pages’ receipts.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Stage 1, external signer: topic `0.0.11345042` seq **44** (`q-vitrn/stage@2`) — [Hashscan](https://hashscan.io/testnet/transaction/1794101229.859147269) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/44)
- Stage 7, relay: topic `0.0.11345042` seq **33** (`q-vitrn/stage@2`) — [Hashscan](https://hashscan.io/testnet/transaction/1794073612.054736658) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/33)
- Stage 10, omitted leaf: topic `0.0.11345042` seq **34** (`q-vitrn/stage@2`) — [Hashscan](https://hashscan.io/testnet/transaction/1794073612.830564104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/34)

---

## Fault

![Fault](screenshots/fault.png)

> **What you see:** Desktop (1280): Omitted-leaf fault demo with Sign an omitted leaf button.

**What it does.** Demonstrate an omitted-leaf fault: operator signs a receipt for a leaf not in the root.

**Mechanism.** Deterministic check. No bond moves (no referee contract / escrow for slash here).

**What to click.** Open `/fault` → **Sign an omitted leaf**.

**Expect.** “Fault” (or no fault) + detail. Tokens moved: no.

**Mirror.** N/A for slash; the explanatory copy names vault ids.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Omitted-leaf record: topic `0.0.11345042` seq **34** (`q-vitrn/stage@2`) — [Hashscan](https://hashscan.io/testnet/transaction/1794073612.830564104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/34)

---

## Check

![Check](screenshots/check.png)

> **What you see:** Desktop (1280): Free check/verify form for an existing topic sequence.

**What it does.** Free verify of a seal / sequence without paying.

**Mechanism.** Fetches the topic message and recomputes hashes / signature checks.

**What to click / type.** Open `/check` → paste sequence (and any required fields) → Check.

**Expect.** Pass/fail detail. Free.

**Mirror.** The sequence you checked.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Verify seq 227 (JSON): [https://qvitrn.vercel.app/api/verify?sequence=227](https://qvitrn.vercel.app/api/verify?sequence=227)
- The seal checked: topic `0.0.11345042` seq **227** (`q-vitrn/anchor@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794221692.023082104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/227)

---

## Consume

![Consume](screenshots/consume.png)

> **What you see:** Desktop (1280): Consume / caller UI with capped inputs.

**What it does.** Consume / call path against posted offers (paid caller pattern with caps).

**Mechanism.** Server enforces caps; success leaves a note.

**What to click.** Open `/consume` → fill inputs → run.

**Expect.** Receipt or refusal.

**Mirror.** Topic sequence when accepted.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Verify a job seal (JSON): [https://qvitrn.vercel.app/api/verify?sequence=154](https://qvitrn.vercel.app/api/verify?sequence=154)
- Job seal: topic `0.0.11345042` seq **154** (`q-vitrn/anchor@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794121563.829793104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/154)

---

## Offer

![Offer](screenshots/offer.png)

> **What you see:** Desktop (1280): Price list of what is for sale vs free vs not sold — informational only.

**What it does.** Price list of what the desk sells (stamp, batch, circuit, caller) and what it does not.

**Mechanism.** Informational — no checkout on this page.

**What to click.** Open `/offer` → read rows → go to Stamp / Batch / Job / MCP to actually buy a seal.

**Expect.** Prices and honesty notes only.

**Mirror.** N/A until you run a paid page.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Price list: [https://qvitrn.vercel.app/offer](https://qvitrn.vercel.app/offer)
- A paid stamp at that price: topic `0.0.11345042` seq **227** (`q-vitrn/anchor@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794221692.023082104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/227)

---

## Readiness

![Readiness](screenshots/readiness.png)

> **What you see:** Desktop (1280): Readiness checks for topic, token, and env honesty flags.

**What it does.** Shows whether the desk env, topic, and token look ready.

**Mechanism.** Live checks against configured ids (`provesHardware` / `qrng` remain false).

**What to click.** Open `/ready` → refresh / run checks if buttons are shown.

**Expect.** Green/ready lines or clear gaps.

**Mirror.** N/A (status only).

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Status page: [https://qvitrn.vercel.app/ready](https://qvitrn.vercel.app/ready)
- Topic: `0.0.11345042` — [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042)

---

## Desk test wallets (picker)

| id | account | signerType | note |
|----|---------|------------|------|
| agentUserA | 0.0.11360721 | desk-held-agentUserA | used |
| agentUserB | 0.0.11360722 | desk-held-agentUserB | used |
| agentUserC | 0.0.11360723 | desk-held-agentUserC | used |
| agentUserD | 0.0.11363363 | desk-held-agentUserD-fresh | created fresh for royalty-gate/bridge-fraud e2e (seqs 125–128); now used |

Private keys stay in `/workspace/secrets/qvitrn-agent-keys.json` (never committed).

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- agentUserA: `0.0.11360721` — [Hashscan](https://hashscan.io/testnet/account/0.0.11360721) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/accounts/0.0.11360721)
- agentUserB: `0.0.11360722` — [Hashscan](https://hashscan.io/testnet/account/0.0.11360722) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/accounts/0.0.11360722)
- agentUserC: `0.0.11360723` — [Hashscan](https://hashscan.io/testnet/account/0.0.11360723) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/accounts/0.0.11360723)
- agentUserD (fresh): `0.0.11363363` — [Hashscan](https://hashscan.io/testnet/account/0.0.11363363) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/accounts/0.0.11363363)

---

## How to read a mirror receipt

1. Copy the sequence from the page.
2. Open https://hashscan.io/testnet/topic/0.0.11345042 .
3. Find that sequence (or use the deep link the page shows).
4. Confirm the JSON `v` schema, `honesty`, and mode fields match what the page claimed.
5. For QVUSD moves, open the account page and check the token transfer tx id from the receipt.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Main topic: `0.0.11345042` — [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042)
- Custody topic: `0.0.11361992` — [Hashscan](https://hashscan.io/testnet/topic/0.0.11361992) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11361992)
- QVUSD (test token): `0.0.11345194` — [Hashscan](https://hashscan.io/testnet/token/0.0.11345194) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/tokens/0.0.11345194)

## 11 Nov 2026 — four products, one optional hash statement

The desk is four products, not twenty-four businesses: Q-Vault, lattice stamp and integrity receipt, threshold and multi-party, AI job receipts. Witness, attest, auction, royalty, fault, consume, and the rest stay modules. Prices on `/products` are testnet HBAR and QVUSD. A dollar figure on an older page is a sketch, not an invoice.

To open a `.qvault` with no website: download `/tools/open-vault.mjs` and check `/tools/open-vault.sha384`. The seal verifier is `/tools/verify.mjs`, checksum `/tools/verify.sha384`. To re-check an optional topic statement, download `/tools/check-predicate.mjs` and `/tools/check-predicate.sha384`, then `node check-predicate.mjs file.qvault statement.qpredicate.json --sequence N`. The `.qpredicate` file holds the statement signatures. The signatures inside the `.qvault` sign the package, not the statement. Install `@noble/post-quantum@0.7.1`, `@noble/hashes@2.4.0`, and `@noble/curves@1.9.1`, then `node open-vault.mjs file.qvault vault-keys.json`. That does not upload the key. The checksum file is signed by the testnet operator 0.0.10015230 (`/tools/open-vault.sig`). That is not an independent release key. There is no signed binary. Mainnet is not deployed. There is no independent audit.

Optional, after a seal: **Anchor the statement**. The topic gets hashes only. It is not homomorphic encryption and not a zero-knowledge proof. The author review, which is not an independent audit, is [AUTHOR-REVIEW.md](/guide/AUTHOR-REVIEW.md). Launch limits: [LAUNCH-AUDIT.md](/guide/LAUNCH-AUDIT.md).

## 11 Nov 2026 — one wallet, one transaction per product line

A page opening is not a transaction. This run clicked each product. The mirror confirmed the ids. Full note: [LAUNCH-AUDIT.md](/guide/LAUNCH-AUDIT.md).

Account `0.0.11409800`. Main topic sequences **901–920**. Vault ciphertext file `0.0.11409903` (key cleared), payment `0.0.7314364@1794396411.429047712` (1 HBAR to the operator, fee on top). The local `.qvault` is not itself a transaction. Check and Offer write nothing, on purpose. Set up gives 0.5 HBAR, which cannot pay the 1 HBAR copy.

Do not read this as “a state-level quantum attacker cannot break it.” Without the vault key, the ciphertext does not open, including if the host and the file service are read in full. The Hedera account key is still classical. There is no independent audit. This is testnet. It is not cleared for a corporate pilot of live client files.

