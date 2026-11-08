# Q-VITRN user guide

Desk: https://qvitrn.vercel.app  
Topic (mirror): https://hashscan.io/testnet/topic/0.0.11345042  
Token QVUSD: `0.0.11345194` (testnet, decimals 0 — not a dollar)  
Operator: `0.0.10015230`  
Screenshots: `docs/qvitrn/screenshots/<slug>.png` (also served live at `/guide/screenshots/<slug>.png`). Desktop width 1280; royalty-gate and bridge-fraud also have mobile (412) and after-run result shots.

This guide is written from the **user’s point of view**: what each left-bar page does, how the mechanism works in plain words, what to click and type, what result to expect, and how to check it on the mirror. Desk test wallets (`agentUserA`–`D`) sign with labeled `signerType`; keys never leave the desk secrets store. `provesHardware=false`, `qrng=false`.

---

## Papers

![Papers](screenshots/papers.png)

> **What you see:** Desktop (1280): Papers page listing Guidebook and Whitepaper with Open the PDF links; left sidebar Papers + Desk nav visible.

**What it does.** Opens the guidebook PDF, whitepaper PDF, and ledger sheet — reading material, not a transaction page.

**Mechanism.** Static files under `/papers/…`. No Hedera call from this page.

**What to click.** Sidebar → Papers → Guidebook / Whitepaper / Ledger (each opens in a new tab). Or open `/papers`.

**Expect.** A PDF or spreadsheet download/view. No topic sequence.

**Mirror.** Nothing new is posted. Use the ledger sheet to browse prior topic rows offline.

---

## Desk

![Desk](screenshots/desk.png)

> **What you see:** Desktop (1280): Desk home with orientation copy and entry points; full Q-VITRN sidebar on the left.

**What it does.** Home of the desk: short orientation and entry points into stamp / batch / job flows.

**Mechanism.** Landing UI only. Live work happens on the linked pages.

**What to click.** Open `/`. Use the left bar (or mobile “Papers” button) to jump to a tool.

**Expect.** Overview copy and links. No receipt unless you leave this page and run a tool.

**Mirror.** N/A until you run a tool.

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

---

## Rollup

![Rollup](screenshots/rollup.png)

> **What you see:** Desktop (1280): Rollup page with the stage-2 rollup run control and honesty copy.

**What it does.** Stage-2 style rollup: fold prior work into a posted rollup note.

**Mechanism.** The desk recomputes a fixed rollup and anchors it. Signer type is labeled on the receipt.

**What to click.** Open `/rollup` → run the rollup action → copy the sequence.

**Expect.** A rollup receipt with sequence and honesty.

**Mirror.** Topic sequence for the rollup message.

---

## Job

![Job](screenshots/job.png)

> **What you see:** Desktop (1280): Job page circuit picker (Bell / Deutsch / …) and run control.

**What it does.** Run a fixed small circuit (Bell, Deutsch, triangle, GHZ, …) and anchor the result.

**Mechanism.** The operator recomputes the circuit; a commitment is posted. Not a quantum processor — classical recompute with an honest label.

**What to click.** Open `/job` → pick a circuit → run → read the receipt.

**Expect.** Circuit name, output bits / scores, topic sequence.

**Mirror.** Topic message with job schema.

---

## Relay

![Relay](screenshots/relay.png)

> **What you see:** Desktop (1280): Relay / caller form with capped paid-call fields.

**What it does.** Relayed caller path (MCP / paid call pattern) with caps.

**Mechanism.** A gross above the micro-USD cap is refused. Successful calls leave a topic note.

**What to click.** Open `/relay` → fill the call fields → submit.

**Expect.** Either a clear refusal (cap) or a receipt with sequence.

**Mirror.** Topic sequence when accepted.

---

## Escrow

![Escrow](screenshots/escrow.png)

> **What you see:** Desktop (1280): Escrow release/refund controls for tiny testnet QVUSD.

**What it does.** Classical escrow / release demo on testnet QVUSD.

**Mechanism.** Funds sit under a cage key policy; release or refund posts a note. Tiny amounts only.

**What to click.** Open `/escrow` → follow release / refund buttons with the shown account ids.

**Expect.** Transfer tx + topic sequence, or a clear error.

**Mirror.** Account balances on Hashscan + topic note.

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

---

## T-threshold

![Tthreshold](screenshots/tthreshold.png)

> **What you see:** Desktop (1280): True threshold ML-DSA-44 research UI beside multi-sig tescrow.

**What it does.** True threshold ML-DSA-44 path (Mithril-style research mode) beside the multi-sig tescrow.

**Mechanism.** Additive mode: threshold share combine → verify → anchor. Desk wallets label `signerType`.

**What to click.** Open `/tthreshold` → follow register / combine / release steps on the form.

**Expect.** Combined signature verify + topic sequence.

**Mirror.** Topic note with threshold schema.

---

## Ladder

![Ladder](screenshots/ladder.png)

> **What you see:** Desktop (1280): Payment/proof ladder with additive rung modes (STARK, Falcon, hybrids).

**What it does.** Payment / proof ladder: climb modes (STARK, Falcon, hybrids) with tiny QVUSD steps.

**Mechanism.** Each rung posts a labeled mode. Older rungs stay valid (additive). Falcon hybrid and SP1 core STARK are available as research modes.

**What to click.** Open `/ladder` → pick a rung / mode → run → read seq.

**Expect.** Per-rung sequence and `signerType`.

**Mirror.** Topic sequences listed in the receipt.

---

## Custody

![Custody](screenshots/custody.png)

> **What you see:** Desktop (1280): Custody evidence / KEM pack controls aimed at the custody topic.

**What it does.** Custody evidence pack / KEM payload notes on the custody topic.

**Mechanism.** ML-KEM (and related) payloads are sealed and anchored on custody topic `0.0.11361992` (and/or main topic per mode).

**What to click.** Open `/custody` → run the pack / verify actions shown.

**Expect.** Custody topic sequence or verify result.

**Mirror.** https://hashscan.io/testnet/topic/0.0.11361992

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

---

## Job batch

![Job batch](screenshots/jobbatch.png)

> **What you see:** Desktop (1280): Job batch form with worker/owner fields and proof-gated options.

**What it does.** Batch of jobs with optional STARK / SP1 proof-gated royalty research path.

**Mechanism.** Worker / data-owner desk wallets; proof modes are additive. Tiny QVUSD only.

**What to click.** Open `/jobbatch` → fill worker/owner → run the posted ops → read sequences.

**Expect.** Job batch receipt; optional proof flag (`pqSound` etc.).

**Mirror.** Topic sequences in the receipt.

---

## Attest

![Attest](screenshots/attest.png)

> **What you see:** Desktop (1280): Bridge attest — chain select, fetch header, verify sequence.

**What it does.** Fetch a foreign-chain header (Sepolia / Bitcoin testnet) and verify an anchored attest sequence.

**Mechanism.** Fetch pulls public header data. Threshold ML-DSA-65 sign is offline; anchor + verify use the topic.

**What to click.** Open `/attest` → pick chain → Fetch header → (after offline sign/anchor) Verify sequence.

**Expect.** Header JSON; later a verify receipt.

**Mirror.** Attest message sequence on the topic.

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

---

## Royalty gate

![Royalty gate](screenshots/royalty-gate.png)

> **What you see:** Desktop (1280): Idle Royalty gate form — desk wallet picker, epoch, amount, Checkpoint then Pay (Pay disabled until checkpoint).


![Royalty gate mobile](screenshots/royalty-gate-mobile.png)

> **What you see:** Mobile (412): same Checkpoint-gated royalty form stacked for a narrow viewport; Papers hamburger replaces the persistent sidebar.

![Royalty gate after run](screenshots/royalty-gate-result.png)

> **What you see:** After a full desk run with wallet D (`0.0.11363363`, `desk-held-agentUserD-fresh`): Live results show Checkpoint seq and Pay seq with Hashscan tx links, plus the transfer receipt — Pay royalty completed.

**What it does.** Checkpoint-gated royalty: pay a tiny QVUSD royalty only after an HCS checkpoint confirms the epoch root.

**Mechanism.** Checkpoint: server mints ML-DSA-65, signs the checkpoint canonical, posts to HCS. Pay: server mints ML-DSA-65 over the payment canonical, operator sends 1–3 QVUSD to the selected desk beneficiary, posts the pay note. Mode: `checkpoint-gated` (additive). No real TVL.

**What to click / type.**
1. Open `/royalty-gate`.
2. Pick a **desk test wallet** (beneficiary).
3. Set epoch and amount (1–3).
4. Click **1. Checkpoint** → note the seq + Hashscan link.
5. Click **2. Pay royalty** → note pay seq + transfer tx.

**Expect.** Checkpoint seq, pay seq, transfer tx, `signerType`. Errors show in plain language (e.g. operator key missing, amount cap, verify fail).

**Mirror.** Both sequences on the topic; transfer on the beneficiary account https://hashscan.io/testnet/account/&lt;id&gt;.

---

## Stages

![Stages](screenshots/stages.png)

> **What you see:** Desktop (1280): Ten-stage status board with Open /… links into operable desk pages.

**What it does.** Read-only board of the ten live stages with status, detail, and signer type — plus links into the operable pages.

**Mechanism.** `runStages()` executes local checks and shows labeled outputs. Operating a stage means opening its linked page (stamp, rollup, …).

**What to click.** Open `/stages` → read rows → follow “Open /…” links to run that stage.

**Expect.** Ten rows with `signerType` in the output line.

**Mirror.** Use the linked pages’ receipts.

---

## Fault

![Fault](screenshots/fault.png)

> **What you see:** Desktop (1280): Omitted-leaf fault demo with Sign an omitted leaf button.

**What it does.** Demonstrate an omitted-leaf fault: operator signs a receipt for a leaf not in the root.

**Mechanism.** Deterministic check. No bond moves (no referee contract / escrow for slash here).

**What to click.** Open `/fault` → **Sign an omitted leaf**.

**Expect.** “Fault” (or no fault) + detail. Tokens moved: no.

**Mirror.** N/A for slash; the explanatory copy names vault ids.

---

## Check

![Check](screenshots/check.png)

> **What you see:** Desktop (1280): Free check/verify form for an existing topic sequence.

**What it does.** Free verify of a seal / sequence without paying.

**Mechanism.** Fetches the topic message and recomputes hashes / signature checks.

**What to click / type.** Open `/check` → paste sequence (and any required fields) → Check.

**Expect.** Pass/fail detail. Free.

**Mirror.** The sequence you checked.

---

## Consume

![Consume](screenshots/consume.png)

> **What you see:** Desktop (1280): Consume / caller UI with capped inputs.

**What it does.** Consume / call path against posted offers (paid caller pattern with caps).

**Mechanism.** Server enforces caps; success leaves a note.

**What to click.** Open `/consume` → fill inputs → run.

**Expect.** Receipt or refusal.

**Mirror.** Topic sequence when accepted.

---

## Offer

![Offer](screenshots/offer.png)

> **What you see:** Desktop (1280): Price list of what is for sale vs free vs not sold — informational only.

**What it does.** Price list of what the desk sells (stamp, batch, circuit, caller) and what it does not.

**Mechanism.** Informational — no checkout on this page.

**What to click.** Open `/offer` → read rows → go to Stamp / Batch / Job / MCP to actually buy a seal.

**Expect.** Prices and honesty notes only.

**Mirror.** N/A until you run a paid page.

---

## Readiness

![Readiness](screenshots/readiness.png)

> **What you see:** Desktop (1280): Readiness checks for topic, token, and env honesty flags.

**What it does.** Shows whether the desk env, topic, and token look ready.

**Mechanism.** Live checks against configured ids (`provesHardware` / `qrng` remain false).

**What to click.** Open `/ready` → refresh / run checks if buttons are shown.

**Expect.** Green/ready lines or clear gaps.

**Mirror.** N/A (status only).

---

## Desk test wallets (picker)

| id | account | signerType | note |
|----|---------|------------|------|
| agentUserA | 0.0.11360721 | desk-held-agentUserA | used |
| agentUserB | 0.0.11360722 | desk-held-agentUserB | used |
| agentUserC | 0.0.11360723 | desk-held-agentUserC | used |
| agentUserD | 0.0.11363363 | desk-held-agentUserD-fresh | created fresh for royalty-gate/bridge-fraud e2e (seqs 125–128); now used |

Private keys stay in `/workspace/secrets/qvitrn-agent-keys.json` (never committed).

---

## How to read a mirror receipt

1. Copy the sequence from the page.
2. Open https://hashscan.io/testnet/topic/0.0.11345042 .
3. Find that sequence (or use the deep link the page shows).
4. Confirm the JSON `v` schema, `honesty`, and mode fields match what the page claimed.
5. For QVUSD moves, open the account page and check the token transfer tx id from the receipt.
