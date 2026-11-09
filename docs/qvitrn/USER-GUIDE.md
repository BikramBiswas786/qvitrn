# Q-VITRN user guide

Desk: https://qvitrn.vercel.app  
Topic (mirror): https://hashscan.io/testnet/topic/0.0.11345042  
Token QVUSD: `0.0.11345194` (testnet, decimals 0 — not a dollar)  
Operator: `0.0.10015230`  
Screenshots: `docs/qvitrn/screenshots/<slug>.png` (also served live at `/guide/screenshots/<slug>.png`). Desktop width 1280; royalty-gate and bridge-fraud also have mobile (412) and after-run result shots.

This guide is written from the **user’s point of view**: what each left-bar page does, how the mechanism works in plain words, what to click and type, what result to expect, and how to check it on the mirror. Desk test wallets (`agentUserA`–`D`) sign with labeled `signerType`; keys never leave the desk secrets store. `provesHardware=false`, `qrng=false`.

---

## Seal files and Verify (start here)

These two pages are the product. Everything under **Demos** in the sidebar is a testnet demo of the same mechanism. Every demo page carries a Demo label and banner; nothing was removed.

**/seal** (https://qvitrn.vercel.app/seal)
1. Connect MetaMask and press **Set up this wallet (free)** once.
2. Pick 1 to 256 files. Each file is hashed in your browser, in full: leaf = SHA-384 over `q-vitrn/seal@1`, the file length and every byte. An empty file is refused. Files never leave the browser.
3. Press **Seal N files (1 QVUSD)**. The page signs the batch root with your ML-DSA-65 key. The desk checks the batch for free. You pay 1 QVUSD of credit once for the whole batch. The desk then writes your key announcement (first time only, in earlier sequences), the signature chunks and the leaf list to the material topic `0.0.11381220`, and one commitment to the main topic `0.0.11345042`.
4. You get the commitment sequence (with a mirror link), the witness range, the root, and one inclusion proof per file (**proof.json**). If the desk refuses after payment, the credit is refunded automatically, once.

**/verify** (https://qvitrn.vercel.app/verify)
1. Enter the sequence. The /seal result links here with it filled in. The mirror defaults to `https://testnet.mirrornode.hedera.com`.
2. Optionally add the files, and their proof.json files.
3. Press **Verify from the mirror**. The page runs the same rules as `verify.mjs`, in the browser, and asks only the mirror. The report lists the hosts it contacted. It shows each rule that passed, or `FAIL <CODE>`. A file you add is shown as covered, or as `FILE_NOT_IN_BATCH` (for example, after a one-byte edit).

**Without the website:** download `verify.mjs` (https://qvitrn.vercel.app/tools/verify.mjs, a byte-identical copy of `tools/verify.mjs` in the repo) once. Run `npm i @noble/post-quantum@0.7.1 @noble/hashes@2.4.0`, then `node verify.mjs https://testnet.mirrornode.hedera.com <sequence>`. Exit 0 means every rule passed. Format: `SEAL-SPEC.md`. Test cases and run logs: `docs/qvitrn/seal-vectors/`, `docs/qvitrn/seal-runs/`.

Boundary: the seal is ML-DSA-65. Your Hedera account key is still ECDSA, because Hedera has no post-quantum account key type yet.

## Getting started (fresh wallet, about 2 minutes)

![Setup done on /start](screenshots/getting-started-setup.png)

> **What you see:** Desktop (1280): /start after Connect and Set up. The wallet line shows the new account, HBAR, 10 QVUSD and 50 QVUSD of credit, with links to the funding, key-bind and receipt transactions. (Shot taken when the starter HBAR was 1; it is now 0.5.)

You need nothing but a browser. MetaMask is optional: without it, **Use a browser wallet (testnet)** makes a fresh key that stays in this browser. If MetaMask is missing, the page shows **MetaMask not found: install it** (link to https://metamask.io/download/).

1. Open `/start` and press **Connect MetaMask** (or the browser wallet). The page adds Hedera testnet (chain 296) if needed.
2. Press **Set up (free)** and approve one signature (no gas). The PQFaucet contract `0.0.11382694` sends 0.5 HBAR for gas, 10 QVUSD to your wallet and 50 QVUSD of service credit into PQSpendGate `0.0.11380194`, and binds an ML-DSA-65 key made in your browser. Your account id (`0.0.x`) appears within a few seconds, without a refresh. The faucet pays each wallet once, enforced on chain; the panel shows its balance and how many more set-ups it can fund.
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

**Mechanism.** Set up is one `personal_sign` of `q-vitrn/onboard@1 / evm / nonce / keccak(ML-DSA-65 public key)` plus an ML-DSA-65 signature of the same line. The desk checks both, the per-network and desk caps, then calls `claim(you, keyHash)` on the PQFaucet contract `0.0.11382694` (gas 1.7M, memo `qvitrn/faucet-claim@1`). The contract refuses a second claim for the same address, any caller but the desk, more than 150 claims a day, or a paused faucet; it sends 0.5 HBAR and 10 QVUSD to your address and 50 QVUSD into the gate, and pays the desk a 2 HBAR gas rebate. Any one of three guardians (the operator and two owner wallets) can pause it; anything else needs 2 of 3. The older atomic transfer from the operator account is still available as an opt-in mode (`QVITRN_ONBOARD_SOURCE=operator`). The desk then calls `onboard()` on PQSpendGate `0.0.11380194`, which stores the key hash and your credit. A payment is an ML-DSA-65 signature over `service / amount / payment number / request hash`. **The contract cannot verify ML-DSA itself:** the desk verifies the lattice signature off-chain; the desk accepts only 1–2 QVUSD per payment; the contract enforces the bound key hash, a strictly increasing payment number, one use per authorization, a hard cap of 5 QVUSD per payment and 60 per day, and refuses credit it cannot back. You can withdraw unspent credit at any time. Hedera still moves the token with classical keys.

**What to click / type.**
1. Open `/start`. Press **Connect MetaMask** or **Use a browser wallet (testnet)**.
2. Press **Set up (free)**; approve one signature.
3. Press **Run** on a row, or **Run all 24**.

**Expect.** "Set up ✓" and your account id within seconds; each row turns ✓ with evidence links, or ✗ with a plain reason and, if you had paid, the refund receipt. Reload keeps your wallet.

**Mirror.** Setup and payment receipts on side topic `0.0.11380093`; records on `0.0.11345042`; seal material (ML-DSA-65 key and signature) in 1 KB chunks on material topic `0.0.11381220`, which `/api/verify?sequence=` checks free from the mirror.

**Legacy faucet (deprecated, empty).** The older ServicePass claim (10,000 test QVUSD once per address, contract `0.0.11377253`) is retired: on 9 Nov its last 98 claims were made by test accounts and forwarded to PQFaucet, so it holds 0 QVUSD. `/papers/service-pass.json` marks it `deprecated` with `supersededBy: 0.0.11382694`; `POST /api/pass` answers 410; /start does not show it.

**Evidence.** See Getting started above and `docs/qvitrn/E2E-REPORT.md`. Faucet and retired ServicePass records:

- PQFaucet: `0.0.11382694` — [Hashscan](https://hashscan.io/testnet/contract/0.0.11382694) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/contracts/0.0.11382694)
- ServicePass (deprecated): `0.0.11377253` — [Hashscan](https://hashscan.io/testnet/contract/0.0.11377253) · [token balance 0 (mirror)](https://testnet.mirrornode.hedera.com/api/v1/accounts/0.0.11377253/tokens?token.id=0.0.11345194) · deployment record seq **226** [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/226)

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
