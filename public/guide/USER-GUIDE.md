# Q-VITRN user guide

Every product and every demo, step by step. Each walkthrough says what the service is for, who it suits, the exact buttons to press, what success looks like, and how to fix the usual problems. Screenshots are from live Hedera testnet runs on 14 Nov 2026.

> Everything here runs on Hedera testnet. QVUSD is test credit, not money. The Hedera account that pays network fees still uses a classical (ECDSA) key. No independent audit has been done yet.

## Before you start

### Words you will see

- **Fingerprint (SHA-384):** a short code worked out from every byte of a file or text. Change one byte and it changes completely.
- **Seal:** a fingerprint signed with ML-DSA-65, the NIST FIPS 204 post-quantum signature, and written to the public ledger.
- **Sequence number:** the place of a message on the public Hedera topic. It is how you point someone at your seal.
- **Mirror:** Hedera's public read-only copy of the ledger. Verify reads only from it.
- **QVUSD:** the desk's test credit. Every paid action costs 1 QVUSD. Checking is always free.
- **Wallet:** MetaMask, or the built-in browser wallet that makes a fresh testnet key in this browser.

### Problems that can happen on any page

- **"Connect and set up first; the Run button turns on."** You have not finished Free setup. Open Start, connect, press Set up, then come back.
- **"MetaMask is not installed in this browser."** Press Use browser wallet instead. It makes a testnet key that lives in this browser only.
- **"MetaMask did not return an account."** Unlock MetaMask, approve the connection, and try again.
- **"This address already took the faucet."** The faucet pays each wallet once. Use Get QVUSD to swap testnet HBAR for credit, or make a new browser wallet.
- **"Setup did not finish after four tries."** The ledger was slow. Wait a minute and press Set up again. Nothing is sent twice.
- **"This wallet does not hold enough QVUSD."** Your credit ran out. Use Get QVUSD.
- **"The service refused after payment; refunding the credit."** The desk said no after you paid. Your 1 QVUSD comes back automatically. Read the reason under the button, fix it and run again.
- **"The mirror did not answer."** The public mirror is behind. Press Refresh after a few seconds.

## Get started

### Free setup

**What it's for:** a ready-to-use wallet with free test credit, so every service is one button away.
**Who it's for:** everyone, on their first visit.
**Price:** free. The faucet contract sends 0.5 test HBAR, 10 QVUSD to your wallet and 50 QVUSD of service credit, once per wallet.

1. Open **Get started → Free setup** in the menu.
2. Press **Use browser wallet**, or connect MetaMask if you have it. No MetaMask is needed.
3. Press **Set up this wallet**. Your browser makes an ML-DSA-65 key and the faucet funds your account. This can take from a few seconds up to a few minutes on a busy ledger.
4. When the button reads **Set up ✓**, scroll to **Run a service**. Press **Run** on any card, or **Run all 24** to try every service in a row.

**What success looks like:** a line with your wallet, your Hedera account, 0.50 ℏ, 10 QVUSD in the wallet and 50 QVUSD credit, with links to each transaction on HashScan.

![Setup finished: account, HBAR and credit shown, with HashScan links](screenshots/v2/ok-start.png)

**Common errors:** see "Problems that can happen on any page" above. The page remembers your wallet on reload. Do not put real funds on a browser wallet.

### Get QVUSD

**What it's for:** topping up credit when the faucet will not pay your wallet again.
**Who it's for:** anyone who already has testnet HBAR, for example from the Hedera developer portal.
**Price:** 1 HBAR buys 50 QVUSD at a fixed rate. Each address can buy at most 200 QVUSD.

1. Open **Get started → Get QVUSD**.
2. Connect the same wallet you used on Start.
3. If this wallet never held QVUSD, press **Associate QVUSD** first.
4. Press **Swap 1 HBAR for 50 QVUSD** and confirm.

**What success looks like:** your QVUSD balance goes up by 50 in the same transaction. If the contract cannot pay, the whole transaction reverts and you keep the HBAR.

**Common errors:** the starter 0.5 HBAR from the faucet is not enough for a 1 HBAR swap. Get testnet HBAR from the Hedera portal first. There is no cash-out: QVUSD is test credit.

## Products

### Vault

**What it's for:** keeping a file private. The Vault encrypts the file in your browser and gives you a .qvault package that only your key file opens.
**Who it's for:** anyone holding a contract, a record or a draft that must stay private and unchanged.
**Price:** free to seal and open. An optional ciphertext copy on Hedera costs 1 HBAR plus a network fee.

1. Open **Products → Vault**.
2. Under **1. Key**, press **Cut a new key**, then download **vault-keys.json** and keep it safe. Without it nobody can open the file, including us.
3. Under **2. Seal the file**, choose any file up to 8 MB and press **Seal and download .qvault**.
4. Optional: under **3. Put the ciphertext on Hedera**, connect a wallet with at least 1.2 HBAR and press **Pay 1 HBAR and store**.
5. To open, go to **4. Open**, choose the .qvault, make sure the matching key is loaded, and press **Open a .qvault**.
6. When you are finished on a shared computer, press **Forget secrets in this browser**.

**What success looks like:** a .qvault file downloads, and Open gives back the exact original bytes.

![The Vault: key, seal, optional ledger copy and open, in four numbered steps](screenshots/v2/page-vault.png)

**How it is built:** AES-256-GCM encrypts every byte. The file key is wrapped with ML-KEM-768 and X25519 together, so breaking one of them does not open the file. ML-DSA-65 and SLH-DSA both sign the package. The file is never uploaded.

**Works without this website:** download open-vault.mjs from the Open section and run `node open-vault.mjs file.qvault vault-keys.json`.

**Common errors:**
- **"A wrong key fails the AES check."** You loaded a different vault-keys.json. Load the one you sealed with.
- **The Hedera copy is refused.** The package is too large for the ledger copy, or the wallet has less than about 1.2 HBAR. The .qvault on your disk does not need the ledger copy.
- **Keys disappeared after clearing the browser.** Load your saved vault-keys.json with **Load vault-keys.json**.

### Seal files

**What it's for:** proving that a set of files has not changed by a single byte since the day you sealed them.
**Who it's for:** archives, legal and evidence teams, schools, and AI teams who need to show exactly what they had and when.
**Price:** 1 QVUSD of test credit per batch of up to 4,096 files, refunded once if the seal refuses. Checking is always free.

1. Finish **Free setup** if you have not.
2. Open **Products → Seal files**.
3. Under **1. Wallet**, connect the wallet you set up.
4. Optional: pick a seal model. **Classic** is the default.
5. Under **2. Files**, pick 1 to 4,096 files. Each file is fingerprinted here in full. The files never leave your computer.
6. Press **Seal files (1 QVUSD)**.
7. Write down the **sequence number** on the receipt and download any proof files offered. That number is what you give to anyone who wants to check.

**What success looks like:** a receipt with a sequence number on topic 0.0.11345042 and links to the mirror. A 5-file seal took about 4.3 seconds in a recorded run, and 4,096 files took 26.8 seconds.

![Seal files: wallet, files and the Seal button](screenshots/v2/page-seal.png)

**Common errors:**
- **The Seal button is greyed out.** Connect and set up the wallet first, and pick at least one file.
- **An empty file is refused.** Empty files cannot be sealed. Remove it from the selection.
- **The seal refused after payment.** The credit is refunded once. Read the reason, then try again.

### Verify a seal

**What it's for:** checking any seal yourself, straight from the public ledger, without trusting us.
**Who it's for:** whoever receives a seal number: a teacher, a client, a court, an auditor.
**Price:** free. No account, no sign-in.

1. Open **Products → Verify a seal**.
2. Leave the mirror as `https://testnet.mirrornode.hedera.com`.
3. Type the sequence number, for example `1156`.
4. Optional: add the original files. They are fingerprinted here and matched against the seal, never uploaded.
5. Press **Verify from the mirror**.

**What success looks like:** a clear **PASS**. If anything is wrong you get the exact rule that failed: key not announced earlier, missing signature chunk, empty leaf, leaf list that does not rebuild the root, or a signature that does not verify.

![Verify: a PASS for a real testnet seal, read from the public mirror](screenshots/v2/ok-verify.png)

**Works without this website:**

```
curl -O https://qvitrn.vercel.app/tools/verify.mjs
npm i @noble/post-quantum@0.7.1 @noble/hashes@2.4.0
node verify.mjs https://testnet.mirrornode.hedera.com 1156
```

Exit code 0 means every rule passed. Keep your own copy of verify.mjs and your proof does not depend on us.

**Common errors:**
- **The check fails on the first rule.** Make sure the number is a seal on the main topic 0.0.11345042, not a payment receipt from another topic.
- **A file does not match.** The file you added is not byte-for-byte the one that was sealed.

### Stamp a text

**What it's for:** a fast public receipt for a short text such as a clause, a promise or an idea, without publishing the text.
**Who it's for:** anyone who wants to show later that they had this exact wording on this date.
**Price:** 1 QVUSD of test credit. Checking is free.

1. Finish **Free setup**.
2. Open **Products → Stamp a text**.
3. In **Run it with your wallet**, press **Run** on the Stamp card for a one-click stamp of a sample text.
4. To stamp your own text, use the form further down: type the document, press **Cut a key**, **Sign the hash**, **Sign the mint**, then **Stamp on testnet**.
5. Keep the sequence number. Anyone can check it on **Check a text**.

**What success looks like:**

![Stamp: sealed at a sequence number, with payment and seal links](screenshots/v2/ok-stamp.png)

The text never leaves your browser. Only its SHA-384 goes on the topic, inside a job signed with ML-DSA-65.

**Also on this page:** **Seal the list once** signs a list of 2 to 32 lines with one category-5 pair (ML-DSA-87 and SLH-DSA-SHA2-256f). It stays local and is separate from the paid stamp.

**Common errors:**
- **"A paid stamp is refused until the payee account signs."** Press **Sign the mint** before **Stamp on testnet**.
- **"A busy hour or a repeated account is refused."** Wait and try again later.

### Check a text

**What it's for:** finding out whether a text, or its fingerprint, was stamped.
**Who it's for:** anyone you hand a stamped text to.
**Price:** free.

1. Open **Products → Check a text**.
2. Paste the document, or the SHA-384 you were given. Add the sequence number if you have it.
3. Press **Check the topic**.

**What success looks like:** a match, with the sequence where the fingerprint was written. "0 matches" means that fingerprint was never stamped in the window searched.

![Check: the topic scanned, with the correct answer for a fingerprint that was never stamped](screenshots/v2/ok-check.png)

**Common errors:** a single changed space or line break gives a different fingerprint. Paste the exact text.

### AI job receipt

**What it's for:** recording which prompt, which model and which output you produced, in one signed receipt.
**Who it's for:** AI teams and researchers who need a record of what they shipped.
**Price:** 1 QVUSD of test credit per receipt.

1. Finish **Free setup**.
2. Open **Products → AI job receipt**.
3. Press **Run** in **Run it with your wallet** for a one-click receipt.
4. For a manual receipt, press **Record a demo job** (it fills the sequence and job hash), then **Prepare**, sign the bytes, and **Submit signed bytes**. Press **Refresh paid status** to see it paid.

**What success looks like:**

![Job receipt recorded at a sequence, with the gate payment receipt](screenshots/v2/ok-job.png)

**Keep in mind:** the receipt binds the three fingerprints. It does not prove the model ran. If the output file must stay private, seal it in the Vault too.

### Seal models

**What it's for:** choosing the kind of proof you hand over.
**Who it's for:** anyone who wants stronger signature parameters, or two independent proofs.
**Price:** free to pick. Classic is the default.

1. Open **Products → Seal models**, or use the model picker on the home page.
2. Pick **Classic**, **New**, **Both** or **Hybrid**. Your pick is saved in this browser and used on Seal, Verify, Vault, Recovery, Action Guard, Stamp and Check.

- **Classic:** one ML-DSA-65 seal on the public ledger, checkable from the mirror.
- **New:** a category-5 pair, ML-DSA-87 and SLH-DSA-SHA2-256f, checked against your trust root. No ledger.
- **Both:** one of each, with two separate verdicts.
- **Hybrid:** one receipt that passes only when the ledger seal and the category-5 pair both pass.

![Seal models: the four options and what each one gives you](screenshots/v2/page-models.png)

**Common errors:** Hybrid on pages other than Seal needs the sequence number of a classic seal that is already on the ledger.

### Account timeline

**What it's for:** seeing the latest seals on the public topic that name an account.
**Who it's for:** anyone checking what an account has sealed recently.
**Price:** free.

1. Open **Products → Account timeline**.
2. Enter a Hedera account id, for example the account Free setup gave you.
3. Press **Read the topic**.

**What success looks like:** a list of matching seals from the latest 25 topic messages, each with its sequence number.

**Common errors:** no rows means none of the latest 25 messages names that account.

### Key card

**What it's for:** making your own ML-DSA-65 post-quantum key in the browser to rehearse with.
**Who it's for:** developers and students who want to see a post-quantum key up close.
**Price:** free.

1. Open **Products → Key card**.
2. Press **Cut an ML-DSA-65 key**.
3. Download the public key if you want it. The secret key stays on the page and is never uploaded.

**What success looks like:** a card with the public key fingerprint and a download button for the public key.

### Developer API

**What it's for:** recording and verifying AI job receipts from your own code.
**Who it's for:** developers and AI agents.
**Price:** 1 QVUSD per job receipt, paid through the Job page.

1. Open **Products → Developer API** for the full reference.
2. Send JSON-RPC to `POST /api/mcp` with `initialize`, `tools/list` and `tools/call`.
3. Tools: `record_job`, `verify_job`, `get_job`, `quote`, `submit_job`.
4. Pay for the receipt on **AI job receipt**.

**What success looks like:** `record_job` returns a sequence number and a job hash you can look up with `get_job` or `verify_job`.

**Keep in mind:** a prepared packet is not a receipt. A sequence number appears only after the ledger says SUCCESS.

## Main attractions

Two full labs that run entirely in your browser. No wallet, no test credit and no setup needed. Both have their own place in the main menu.

### Action Guard

**What it's for:** letting AI coding agents work without letting them ship a secret or quietly rewrite your CI. The agent proposes a change, deterministic policy sorts it, a named human approves the exact bytes, and a one-byte change voids the approval.
**Who it's for:** engineering leads, security teams and anyone giving an AI agent access to a repository.
**Price:** free. Runs on a simulated repository with a mock provider. Nothing is written to a real repository.

**The three changes waiting in the inbox**

| Change | What the policy does | Why |
|---|---|---|
| `src/receipt.ts` | Can go all the way to MOCK_STAGED | An ordinary source change. This is the safe walkthrough. |
| `.github/workflows/ci.yml` | HELD | CI changes wait for the named maintainer, mina-maintainer, to approve that exact digest. |
| `secrets/deploy.pem` | DENIED, permanently | No agent and no person can approve a secret file. Remove it from the patch and rotate the credential. |

**Steps**

1. Open **Action Guard** in the main menu.
2. Optional: pick a seal model at the top. **Classic** is the default.
3. Press **Run the safe synthetic walkthrough**. Watch `src/receipt.ts` move from PROPOSED to locally checked, then collect a 2-of-3 FROST signature keyed by a three-party key generation (no single dealer holds the group secret) plus one ML-DSA-87 and SLH-DSA-SHA2-256f pair over the same digest, and end at **MOCK_STAGED**.
4. Click `.github/workflows/ci.yml` in the list. It stays **HELD** until the named maintainer approves that exact digest. Change one byte and the approval no longer matches.
5. Click `secrets/deploy.pem`. It stays **DENIED** whatever anyone does.
6. Use the tabs to see the reasoning: **Inbox** (all proposals), **Detail** (one change and its digest), **Policy** (the rules), **Registry** (who may approve), **Timeline** (every event in order), **Evidence** (signatures and checks), **Recovery** (the mock revert), **Limits** (what this does not do).

**What success looks like:** the status line reads "Public test finished MOCK_STAGED on the mock provider. No pull request, merge, or commit." The secret stays DENIED and the CI change stays HELD.

![Action Guard after the safe walkthrough: MOCK_STAGED on the mock provider](screenshots/v2/ok-action-guard.png)

**Common errors and fixes**
- **Nothing happens after the button.** The signatures take a few seconds in the browser. Wait for the status line.
- **A change stays HELD.** That is the control working: it needs the named maintainer's approval of that exact digest.
- **FROST alone does not stage.** By design, staging also needs the category-5 pair over the same digest.

**Keep in mind:** the provider is a mock. Action Guard here does not open a pull request, merge, store a token or touch a real repository. It has not been independently audited.

### Recovery Lab

**What it's for:** rehearsing how you would get your records back if a key were lost, before it happens. A full guardian recovery, two-level split backups, sealed letters, calendar, alias and login, all signed with category-5 keys.
**Who it's for:** anyone planning key recovery for a team or a family, and anyone who wants to see guardian recovery work step by step.
**Price:** free. Everything runs in your browser on synthetic data. The server never receives the file, the file key or a guardian share.

**Steps**

1. Open **Recovery Lab** in the main menu.
2. Press **Run the synthetic recovery**. The lab makes a synthetic file, wraps its key for guardians, loses the owner key, and recovers it through the guardians, checking each step.
3. Read **This run** at the bottom: it lists every step with its result, for example "45 passed, 0 failed".
4. Press **Download this run's report** to keep the result, and **Download offline bundle** or **Download signer trust root** if you want to re-check it elsewhere.
5. Try the category-5 desks higher up the page, one button at a time:
   - **Run drip frames, mail, calendar, alias, and login:** a split backup line rebuilt from whichever frames you still have, plus local mail, calendar and sign-in.
   - **Run the lattice rehearsal:** the qv-vault@4 note sealed with ML-KEM-1024, P-384 and X25519, recovered from 2 of 3 groups.
   - **Run the 3-contribution DKG:** a key dealt from three contributions, where every combined share is checked first and a cheating contributor is turned away.
   - **Run the slip desk, the service desk, the folio and the two-level capsule:** paper strips, helper keys and 2-of-3 groups inside 2-of-3 groups.
   - **Run send, sync, and calendar merge** and **Run selective disclosure:** letters and logins that reveal only what you choose.
6. Want to try separate devices? In **Separate key generation**, press **Generate guardian 1, 2 and 3** (each downloads a public card and an identity file), then **Seal to these public cards**.
7. Press **Reset lab state** to start again. It clears only this tab's lab result.

**What success looks like:** each desk prints its steps with a pass result, and **This run** shows all steps passed.

![Recovery Lab after a synthetic recovery run: every step passed](screenshots/v2/ok-recovery.png)

**Common errors and fixes**
- **A desk shows a refusal.** Several steps deliberately try a bad share, a wrong key or a copied file and must be refused. Read the line: a refusal there is the check working.
- **Download buttons are greyed out.** Run the synthetic recovery first.
- **Results gone after a reload.** Lab results live in the tab. Use **Keep groups on this device** on the Vault page to keep recovery groups under a passphrase.

**Keep in mind:** this is a rehearsal on one device with synthetic data, not a customer restore and not an audit. Files someone already saved, such as an old pad, beacon and witness together, can still open the epoch they belong to.

## Demos

Every demo below works with a brand-new wallet. Finish **Free setup** once, open the demo, and press **Run** in the **Run it with your wallet** box. Paid runs cost 1 QVUSD of test credit and are refunded if the service refuses. The other controls on each page let you do the same thing by hand, step by step.

### Batch

**What it's for:** folding several lines into one fingerprint and sealing them as one ledger message.
**Steps:** open **Demos → Batch**, then press **Run**. By hand: type the lines, **Cut a key**, **Sign the root**, **Sign the mint**, **Seal the batch**.

![Batch sealed at a sequence number](screenshots/v2/ok-batch.png)

**If it fails:** each line must be non-empty, and the payee must sign the mint first.

### Rollup

**What it's for:** posting one root for many items, then proving one item belongs to it.
**Steps:** open **Demos → Rollup**, press **Run**. By hand: **Post the root**, then **Verify** a leaf.

![Rollup root anchored and a leaf proof checked](screenshots/v2/ok-rollup.png)

**If it fails:** a leaf that was not in the posted list does not verify. That is the point.

### Witness

**What it's for:** storing a whole 3,309-byte ML-DSA-65 signature where anyone can fetch it back, since one ledger message holds only 1,024 bytes.
**Steps:** open **Demos → Witness**, press **Run**. By hand: **Cut lattice signature**, **Sign with MetaMask**, **Anchor**, then **Read file** to read it back.

![Full signature stored across topic messages and re-read from the mirror](screenshots/v2/ok-segwit.png)

### Consume

**What it's for:** marking a sealed message as used by binding its sequence to the fingerprint you checked.
**Steps:** open **Demos → Consume**, press **Run**. By hand: **Confirm it is open**, **Cut a key**, **Sign the consume**, **Spend the seal**.

![Consume recorded at a sequence number](screenshots/v2/ok-consume.png)

### Fault

**What it's for:** catching a receipt that names an item missing from the anchored root.
**Steps:** open **Demos → Fault**, press **Run**, or **Sign an omitted leaf**.

![A valid receipt flagged as a fault because its leaf is not in the root](screenshots/v2/ok-fault.png)

**Keep in mind:** no bond moves. There is no referee contract.

### Job batch

**What it's for:** folding four AI job receipts into one root and settling a 90/10 split with you as the worker.
**Steps:** open **Demos → Job batch**, press **Run**. By hand: **Use demo data**, **Preview Merkle batch**, **Anchor + settle 90/10**.

![Job batch root anchored](screenshots/v2/ok-jobbatch.png)

### Escrow

**What it's for:** a payment note that releases only with two lattice approvals: yours and the worker's.
**Steps:** open **Demos → Escrow**, press **Run**. By hand: **Prepare ScheduleSign**, sign, **Submit signed ScheduleSign**.

![2-of-2 lattice approvals verified and anchored](screenshots/v2/ok-escrow.png)

**Keep in mind:** the other approver is a desk test key. This is multi-signature, not one threshold signature.

### Threshold escrow

**What it's for:** any 2 of 3 named signers can release. One alone cannot.
**Steps:** open **Demos → Threshold escrow**, press **Run**. By hand: **Mint 3 ML-DSA parties**, **Register policy**, **Sign k approvals + release**.

![2-of-3 approvals verified and anchored](screenshots/v2/ok-tescrow.png)

### Threshold signature

**What it's for:** three key shares producing one standard ML-DSA-65 signature that verifies under one public key.
**Steps:** open **Demos → Threshold signature**, press **Run**. By hand: **Register 2-of-3 policy**, then **Verify + ScheduleCreate**.

![One ML-DSA-65 signature from 2 of 3 shares, verified and anchored](screenshots/v2/ok-tthreshold.png)

**Keep in mind:** this is an academic proof of concept. All three parties run in one browser tab.

### Payment ladder

**What it's for:** a payment policy with rungs, released on the fast ML-DSA-44 rung.
**Steps:** open **Demos → Payment ladder**, press **Run**. By hand: **Generate keys in this browser**, **Sign fast rung**, **Register policy**, **Release (fast-44)**.

![Fast rung verified and anchored](screenshots/v2/ok-ladder.png)

### Custody pack

**What it's for:** bundling your receipts into one auditor pack with a single anchored root.
**Steps:** open **Demos → Custody pack**, press **Run**, or **Build + anchor pack root**.

![Pack root anchored on the custody topic, with a pointer on the main topic](screenshots/v2/ok-custody.png)

**Keep in mind:** the pack names sequences already on the ledger. It does not move any asset.

### Spend guard

**What it's for:** registering a lattice key for your account so a spend without a valid ML-DSA signature is refused.
**Steps:** open **Demos → Spend guard**, press **Run**. By hand: **Mint ML-DSA-65 key**, **Register on topic**, **Sign spend + prepare**, then **Try classical-only (must fail)**.

![Key registered, lattice-signed spend verified, classical-only spend refused](screenshots/v2/ok-guard.png)

### Key upgrade

**What it's for:** your wallet's ECDSA key and a new ML-DSA-65 key both sign one binding, recorded on the ledger.
**Steps:** open **Demos → Key upgrade**, press **Run**, then **Verify receipt**.

![Dual-signed binding anchored](screenshots/v2/ok-migrate.png)

**Keep in mind:** your Hedera account key does not change. The binding records that the lattice key speaks for it.

### Wallet relay

**What it's for:** your own wallet signs a 1 QVUSD transfer to a desk test wallet through the EVM path.
**Steps:** open **Demos → Wallet relay**, press **Run**. By hand: **Prepare**, sign, **Submit signed bytes**.

![Wallet-signed transfer to a desk test wallet](screenshots/v2/ok-relay.png)

### Royalty gate

**What it's for:** a royalty that pays out only because a checkpoint is already on the ledger.
**Steps:** open **Demos → Royalty gate**, press **Run**. By hand: **1. Checkpoint**, then **2. Pay royalty**.

![Checkpoint anchored, then 1 QVUSD royalty paid](screenshots/v2/ok-royalty-gate.png)

### Desk circuit

**What it's for:** re-running a small three-qubit circuit as a classical simulation in your browser, signing the intent and anchoring it.
**Steps:** open **Demos → Desk circuit**, press **Run**. Below it, pick a circuit card and use **Roll**, **Cut a lattice key** and **Sign intent** to do it by hand.

![Circuit intent anchored](screenshots/v2/ok-desk.png)

**Keep in mind:** this is a simulation on an ordinary computer, not quantum hardware.

### Header attest

**What it's for:** signing a finalized Sepolia block header with ML-DSA-65 and anchoring the attestation.
**Steps:** open **Demos → Header attest**, press **Run**. By hand: **Fetch header**, then **Verify on mirror**.

![Header attested at a sequence number](screenshots/v2/ok-attest.png)

**Keep in mind:** the ledger is the anchor, not a light client.

### Fair draw

**What it's for:** committing a sealed bid, then drawing a winner from a public drand randomness pulse mixed with your ML-DSA-65 seed signature.
**Steps:** open **Demos → Fair draw**, press **Run**. By hand: **Load drand**, **Preview commitment**, **Anchor commit**, **Seed canonical**, **Draw winner**.

![Bid committed and winner drawn from a drand round](screenshots/v2/ok-auction2.png)

**Keep in mind:** the randomness is the public drand pulse, not a quantum random source.

### Bridge challenge

**What it's for:** posting a block-header claim and watching a challenger post a conflicting header at the same height.
**Steps:** open **Demos → Bridge challenge**, press **Run**. By hand: **1. Claim**, then **2. Challenge**.

![Claim and challenge anchored; the mismatch is the fraud proof](screenshots/v2/ok-bridge-fraud.png)

### No-admin cage

**What it's for:** re-checking a contract that has no admin and one pre-sealed exit.
**Steps:** open **Demos → No-admin cage**, press **Run**, or **Check the signature off-chain**.

![ML-DSA-65 matches the sealed leaf; the operator pull failed](screenshots/v2/ok-cage.png)

**Keep in mind:** the contract itself does not verify ML-DSA.

### Price quote

**What it's for:** a whole-number quote with the 1.5% desk fee. A fractional rate is refused, so there is no rounding.
**Steps:** open **Demos → Price quote** and press **Run**.

![Quote returned and a fractional rate refused](screenshots/v2/ok-offer.png)

## More to read

- **Evidence and gates, Ten live stages, Launch readiness:** what is proven today, linked in the footer.
- **Guidebook and Whitepaper (PDF):** the long-form manual and the science, linked in the footer.
- **SEAL-SPEC.md:** the open seal format, linked from Verify.
