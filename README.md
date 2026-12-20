# Q-VITRN: seal every byte, prove it from the public ledger

> **Midnight MIP #462 reviewers:** this is the multi-chain Q-VITRN desk repository. The standalone Midnight post-quantum hybrid token standard, Compact contracts, test vectors, and Preview evidence for MIP #462 live in [BikramBiswas786/qvitrn-mode1](https://github.com/BikramBiswas786/qvitrn-mode1).

**Every byte of every file is sealed with ML-DSA-65 (NIST FIPS 204), and anyone can check it against the public Hedera mirror, even with this site offline.** (Hedera testnet today.)

- **4,096 files, one signature:** a 4,096-file batch sealed in 26.8 s; 5 files go from Seal to receipt in about 4.3 s (recorded testnet runs).
- **No trust in us required:** `verify.mjs` checks a seal from the mirror alone, and passed with this website blocked.
- **Low cost:** about $0.009 per seal at Hedera's published fees (our arithmetic, an estimate).
- **Private:** the integrity receipt sends only SHA-384 fingerprints. The vault encrypts in your browser, and its optional on-chain copy is ciphertext only. Your plaintext is never uploaded.

**Built for** archives and records teams, legal and evidence work, and AI-agent safety (Action Guard holds risky agent changes until a named human approves the exact digest).

**Status, plainly:** live on Hedera testnet, open for pilot partners. No independent audit yet, no named users yet, no mainnet topic. QVUSD is test credit, not a dollar.

The earlier hosted Vercel desks (`qvitrn.vercel.app` and `qvitrn-desk.vercel.app`) are currently offline (HTTP 402); run the desk locally with `npm run dev` (see Developer setup below). The long manuals are in [`public/papers/`](public/papers/) and under **Papers** in the left sidebar: the **Guidebook** (how to use every page) and the **Whitepaper** (the scientific explanation).

**Try it free:** open **Start** (`/start`), not the long sidebar. Connect the testnet account, sign a lattice claim in the browser, take 10,000 QVUSD from the no-withdraw contract, then open one of the 24 services. The contract does not make Hedera post-quantum. The page says so.

This README is written for a non-technical reader first. Developer setup is at the end.

---


## Feature modes (additive)

New approaches never replace old ones. See **[docs/qvitrn/MODES.md](docs/qvitrn/MODES.md)** for every feature's modes, theory, and when to choose them. APIs take a `mode` param; pages expose a selector; omitting `mode` keeps the prior default.

## The idea in one picture

Imagine a **notebook in a public library**.

1. You do **not** write your whole document into the notebook.
2. You write a short line that means: **this exact text existed, and this public key agreed, at this place in the book**.
3. Anyone can open the notebook later and see the line.
4. Nobody can quietly erase Tuesday’s line and replace it on Friday without that change being obvious.

That notebook, on this desk, is a **Hedera Testnet topic**: [`0.0.11345042`](https://hashscan.io/testnet/topic/0.0.11345042).

The “short line” is mostly a **fingerprint** of your text (a **SHA-384 hash**) plus a few public fields. The strong agreement is a **post-quantum lattice signature** called **ML-DSA-65** (NIST FIPS 204). That signature is large, so the desk checks it off the ledger and stores the big bytes in a public file, then puts the short fingerprint on the topic.

---

## What problem this is trying to solve

People already need to say:

> “This file / measurement / job result was fixed at a moment, and a named key agreed.”

Common solutions fail in ordinary ways:

| Everyday approach | What goes wrong |
| --- | --- |
| Keep the file on a private server | The server can change the file **and** the log together |
| Email a hash | Good fingerprint, but not a public ordered notebook strangers can re-read |
| PDF / e-sign (usually RSA or ECDSA) | Useful today; a future large-scale quantum attacker is expected to break those schemes with Shor’s algorithm |
| Put only a classical signature on a chain | You get public order, but the long-term agreement is still classical |

**Q-VITRN’s narrow answer:**

- Check a **lattice** signature for the job agreement.
- Write a **short SHA-384 commitment** into a **public consensus log**.
- Let strangers re-read the log on a **mirror** (HashScan / Hedera mirror node).

It does **not** claim the log turns every sentence into a physical fact. The log preserves **what was written**.

---

## Why a blockchain (Hedera) is involved

A website database can be edited when nobody is looking.

A public consensus log gives strangers three properties a private row does not:

1. **Order** — sequence 37 is after sequence 29.
2. **Public copies** — many mirrors keep the line.
3. **Hard-to-erase history** — the operator can add a new line; the operator cannot quietly rewrite an old sequence into a different one.

That is the whole reason to use a chain here: a **public, ordered, hard-to-erase line**.

Hedera’s own account keys are still classical today. This desk does **not** pretend otherwise. It uses the classical key to **pay fees**, and the lattice key to **agree about the job**.

---

## Why a post-quantum lattice seal matters

Ordinary internet signatures (and Hedera account keys today) rely on mathematics that a **cryptographically relevant quantum attacker** is expected to attack with **Shor’s algorithm**.

Planning a public record as if that computer will never exist is a choice. This desk makes the other choice for the **job agreement**:

- **ML-DSA-65** public key: **1,952** bytes
- **ML-DSA-65** signature: **3,309** bytes
- Hedera topic message chunk: **1,024** bytes

So the desk:

1. Verifies the large signature **off** the ledger.
2. Stores the packed bytes in a **public file**.
3. Writes the short fingerprint onto the **topic**.

That is also why blockchain products that only “put ECDSA on chain” still have a long-term classical risk. A public order is not the same thing as a long-lived agreement.

---

## How the desk works (simple flow)

```text
Browser                         Desk server                      Hedera testnet
-------                         -----------                      --------------
Type document                   Verify ML-DSA-65                 File: big signature bytes
Hash with SHA-384               Check payer auth (if paid)       Topic: short JSON commitment
Cut/sign lattice key            Refuse bad signatures            Mirror: anyone can re-read
Optional wallet payment sign    Pay topic/file fee as operator
```

**Two keys on purpose:**

- **Lattice key** — signs the job. Meant to be the long-term agreement.
- **ECDSA account key** — pays the fee / authorizes a paid job. Required by the network today. **Not** claimed quantum-safe.

**Clerk vs author:**

- A transaction id often starts with operator `0.0.10015230` — that is the **clerk** who paid the fee.
- The **payee** field inside the topic message is the **author** named by the job.

---

## What you can do on the site

1. Open the desk and connect an account, **or paste a testnet account id**.  
   **Never paste a private key or seed phrase** into the page or into a chat.
2. **Stamp** one document, or **Batch** several lines. The page builds a hash in the browser.
3. The desk checks the lattice signature, stores the large signature in a public file, and writes the short record to the topic.
4. Someone else opens **Check**, pastes the same text, and sees whether that hash is on the topic.
5. **Consume** marks a seal as used, so the same seal is never treated as fresh twice.
6. **Stages** shows all ten parts live, each with a signer type on the evidence line.
7. **Papers** opens the Guidebook and Whitepaper PDFs.

A successful stamp shows a **sequence number**. If settlement says **no token was minted**, your QVUSD balance will not change. That is the current rule. **The stamp route does not mint.**

---

## The ten stages (honest status)

| Stage | Status | Plain meaning |
| --- | --- | --- |
| 1 Gateway | **live** | External signer process landed sequence **44**. Signer type: desk-held external signer. Stamp route does not mint. Caveat: some Vercel routes still need the operator key for file-create. |
| 2 Rollup | **live** | Many hashes fold into one root. A proof shows one hash was in the set. |
| 3 Notary | **live** | A real cloud quantum-hardware job returned counts **53 / 45 / 2**. The page does **not** claim this proves the chip. `provesHardware` is **false**. |
| 4 Identity | **live** | A lattice public key is tied to an asset id. The secret key is never accepted. |
| 5 Beacon | **live** | A public **drand** pulse is hashed onto the topic. It is **not** quantum randomness. `qrng` is **false**. |
| 6 Auction | **live** | `0.0.11353344` sent 1 QVUSD to `0.0.10728892`. Signer type: outside key. A missed reveal still does not take tokens. |
| 7 Relay | **live** | End-to-end relay on mirror from desk-held test account `0.0.11360721`. Signer type: desk-held test key. |
| 8 Sandbox | **live** | Simulator-vs-hardware comparison recorded (TVD **0.05**). Sequence **45**. `provesHardware` false. |
| 9 Escrow | **live** | Test 2-of-2 cage cosigned and executed on mirror. Signer type: desk-held test key. |
| 10 Fault | **live** | Test vault cosigned move on mirror. Main 10000 QVUSD vault unmoved. Signer type: desk-held test key. |

**All ten are live** under the owner rule (mirror end-to-end; signer type stated).  
Partial is the correct word. Changing the label to look finished would be a lie.

A stage becomes live when the testnet mirror shows the end-to-end fact, without overclaiming. Desk-held test keys are allowed; the board must say **desk-held test key** or **outside key**. A pasted private key still must not be stored in the repo.

---

## Flags and limits you should remember

- `provesHardware` = **false**
- `qrng` = **false**
- Stamp route **does not mint**
- QVUSD (`0.0.11345194`) is a **test token**, not a dollar
- Connect with MetaMask, or paste a 0.0 id. MetaMask returns the 0x address. It does not sign a frozen Hedera transfer.
- Do not paste keys. If a key appears in chat, treat that account as **burned**.

---

## Glossary (short)

- **Hash / fingerprint** — fixed-size digest of bytes. Change one letter, new digest.
- **SHA-384** — the hash used for commitments here (96 hex characters).
- **Signature** — proof a key agreed to bytes.
- **ML-DSA-65** — lattice (post-quantum) signature checked by this desk.
- **Topic** — public append-only log `0.0.11345042`.
- **Sequence** — line number in that log.
- **Operator** — fee payer account `0.0.10015230`.
- **Payee** — account named inside the message.
- **Mirror** — public read API / HashScan view of the ledger.
- **Live / partial** — evidence labels with signer type, not marketing badges.

---

## Where the record is

- Topic: [0.0.11345042](https://hashscan.io/testnet/topic/0.0.11345042)
- Token: [0.0.11345194](https://hashscan.io/testnet/token/0.0.11345194)
- Operator: [0.0.10015230](https://hashscan.io/testnet/account/0.0.10015230)
- Escrow cage (waiting for co-sign): [0.0.11357853](https://hashscan.io/testnet/account/0.0.11357853)
- Bond vault: [0.0.11354662](https://hashscan.io/testnet/account/0.0.11354662)
- Guidebook: [`public/papers/guidebook.pdf`](public/papers/guidebook.pdf)
- Whitepaper: [`public/papers/whitepaper.pdf`](public/papers/whitepaper.pdf)
- Stage 3 binding: [`public/papers/stage3-binding.json`](public/papers/stage3-binding.json)
- Stage 5 beacon: [`public/papers/stage5-beacon.json`](public/papers/stage5-beacon.json)
- Stage 8 sim-vs-hw: [`public/papers/stage8-binding.json`](public/papers/stage8-binding.json)
- Stage board: `/stages` when running locally (`npm run dev`; hosted `qvitrn.vercel.app/stages` is currently offline, HTTP 402)
- Research notes: [`docs/qvitrn/RESEARCH.md`](docs/qvitrn/RESEARCH.md)
- Stage 8 bit order: [`docs/qvitrn/BIT-ORDER.md`](docs/qvitrn/BIT-ORDER.md)
- Stage 10 referee design (not deployed): [`docs/qvitrn/STAGE10-REFEREE-DESIGN.md`](docs/qvitrn/STAGE10-REFEREE-DESIGN.md)

### Stranger check (no operator key)

```bash
node scripts/verify.mjs expected
node scripts/verify.mjs sequence 38
node scripts/verify.mjs stage6
node scripts/verify.mjs document "your text" 16
```

`expected` reprints the published outputs for sequences **37** and **38** (payee named; operator paid the topic fee) and for Stage 6 transfer `0.0.11353344-1794078900-986761623`.

Private keys do not belong in this repository. If one appears in a commit, treat it as burned.

---

## Developer setup (end)

```bash
npm install
cp .env.example .env   # fill operator id/key and any optional keys locally; never commit secrets
npm run typecheck
npm run test
npm run dev
```

Useful scripts:

- `npm run build` — production build
- `node scripts/verify.mjs expected` — stranger check for sequences 37/38 and Stage 6 (no operator key)
- `node scripts/build-papers.py` — rebuild Guidebook and Whitepaper PDFs (Python venv with reportlab)

Papers build example:

```bash
python3 -m venv .venv
.venv/bin/pip install reportlab pypdf matplotlib
.venv/bin/python scripts/build-papers.py
```

This project targets Hedera **testnet** only.

## Threshold PQ escrow

`/tescrow` and `POST /api/tescrow` verify k-of-m independent ML-DSA-65 signatures over `q-vitrn/tescrow@1`, hash the approval set (SHA-384) to the topic, then may `ScheduleCreate` a classical QVUSD release. This is multi-signature aggregation, not a true lattice threshold scheme. See `docs/qvitrn/THRESHOLD-ESCROW.md`.


## PQ spend guard

`/guard` and `POST /api/guard` bind an ML-DSA-65 public key to a Hedera account (`q-vitrn/guard@1` on the topic records `pkSha384` only). A spend through the desk is `ScheduleCreate`d only after that key signs `q-vitrn/guard-spend@1`. Classical funds sit in a 2-of-2 cage; classical-only prepare is refused. See `docs/qvitrn/PQ-GUARD.md`.

## Batched job receipts

`/jobbatch` and `POST /api/jobbatch` fold N `q-vitrn/job@1` intent hashes into a sorted-pair SHA-384 Merkle root under `q-vitrn/jobbatch@1`, anchor one root, and settle 90/10 worker/data-owner QVUSD in one transfer. This is a Merkle batch, not a STARK. See `docs/qvitrn/JOB-BATCH.md`.
