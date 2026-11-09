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

![Start](screenshots/start.png)

> **What you see:** Desktop (1280): Start page. Step 1 connects a testnet account, step 2 takes the starter tokens once, step 3 stamps and pays 1 QVUSD. The honesty paragraph says the contract does not verify ML-DSA on-chain.

**What it does.** A four-step path for a new person: connect an account, take 10,000 test QVUSD once, then use a paid service.

**Mechanism.** The page cuts an ML-DSA-65 key in your browser and signs the claim line `q-vitrn/pass@1 / account / evm / 10000`. The desk server verifies that signature **off-chain**, refuses an address that already claimed, and allows 2 claims per IP per day and 15 per day for the whole desk (counted on the mirror). Only then does it return claim calldata, which MetaMask sends to contract `0.0.11377253`. **The contract does not verify ML-DSA on-chain.** It stores only keccak256 of the 32 bytes it is given and accepts any non-zero value, so the lattice check and the limits are a desk gate, not a chain rule. Anyone calling the contract directly skips them. It is a testnet faucet.

**What to click / type.**
1. Open `/start`.
2. Step 1: press **MetaMask** (Hedera testnet, ECDSA account) or paste a `0.0.x` id and press **Use account**. The EVM address fills in from the mirror.
3. Step 2: press **Get 10000 QVUSD**. Approve the transaction in MetaMask.
4. Step 3: write a line, stamp it, and pay 1 QVUSD to `0.0.10015230` through the token precompile.

**Expect.** "Signature checks" with the hash prefix, then a transaction hash from MetaMask. A second claim from the same address is refused before the wallet opens. Clear text if a limit is reached.

**Mirror.** The claim shows on the contract page; the 10,000 QVUSD transfer shows on your account.

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- ServicePass deployment record: topic `0.0.11345042` seq **226** (`q-vitrn/pass@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794209667.014523712) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/226)
- Claim contract (v1, no withdraw): `0.0.11377253` — [Hashscan](https://hashscan.io/testnet/contract/0.0.11377253) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/contracts/0.0.11377253)
- Funding, 200,000 QVUSD: `0.0.10729772@1794209630.202932722` (SUCCESS) — [Hashscan](https://hashscan.io/testnet/transaction/1794209636.527133129) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10729772-1794209630-202932722)
- Second funding, 800,000 QVUSD: `0.0.10729772@1794209864.230382973` (SUCCESS) — [Hashscan](https://hashscan.io/testnet/transaction/1794209870.534431643) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10729772-1794209864-230382973)
- Operator pull of the balance, refused: `0.0.10015230@1794209635.014754209` (INVALID_SIGNATURE) — [Hashscan](https://hashscan.io/testnet/transaction/1794209641.915747712) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794209635-014754209)
- First claim, 0.0.10721162: `0xa55e255a3fdc8b24…` (SUCCESS) — [Hashscan](https://hashscan.io/testnet/transaction/1794209644.940596781) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0xa55e255a3fdc8b24c00e83d7e3d914c4d67c17c596be16d5ea4b0173cbba4c81)
- Second claim from the same address, reverted: `0xabeb351b430e41ab…` (REVERT) — [Hashscan](https://hashscan.io/testnet/transaction/1794209652.921072506) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0xabeb351b430e41abbb7ef31186403a5bd95b9a7401739c7d19c9ef262bac5d68)
- Claim by 0.0.11353312: `0x625f3c82d585cfa4…` (SUCCESS) — [Hashscan](https://hashscan.io/testnet/transaction/1794221565.543041104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0x625f3c82d585cfa4e17408e4b1dadbff4c439994c863de3aa9d1b0067cbfc135)
- Paid stamp after the claim (payee 0.0.11353312): topic `0.0.11345042` seq **227** (`q-vitrn/anchor@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794221692.023082104) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/227)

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

**Evidence.** Checked 9 Nov 2026. Every mirror and site link below returned HTTP 200; every Hashscan link was opened in a browser and showed the record (The Hashscan server answers deep links with status 404 and renders them in the page).

- Checkpoint: topic `0.0.11345042` seq **232** (`q-vitrn/royalty-checkpoint@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794222715.601566953) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/232)
- Royalty paid after checkpoint: topic `0.0.11345042` seq **233** (`q-vitrn/royalty-gate@1`) — [Hashscan](https://hashscan.io/testnet/transaction/1794222721.882227285) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/233)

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
