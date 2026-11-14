# Q-VITRN E2E report: fresh-user runs and stress (testnet, 9 Nov 2026)

Live desk: https://qvitrn.vercel.app. Main topic `0.0.11345042`, side topic (setup, payments, refunds) `0.0.11380093`, material topic `0.0.11381220` (new), PQSpendGate `0.0.11380194`, QVUSD `0.0.11345194`, operator `0.0.10015230`. Times are IST (UTC+5:30).

Every user below is a brand-new wallet with no HBAR and no tokens, driven by Playwright with a MetaMask-style EIP-1193 provider (`scripts/e2e/user-all.mjs`). Test-wallet keys stay out of the repo. `provesHardware=false`, `qrng=false`, ML-DSA-65 is the default.

## 14 Nov 2026 round (12:31–13:55 IST, builds a90986f → 1a43d1e)

Gate: PQSpendGate2 `0.0.11384074` is the live gate. The old PQSpendGate v1 `0.0.11380194` is retired: v1 `totalCredit` 0 and v1 QVUSD 0, so `credit()` reverts on `backing` and every withdraw/spend reverts on `credit`. Write-up and tx ids: `docs/qvitrn/gate-v2/V1-RETIRED.md`. Proofs: v1 withdraw from migrated wallet 0x065f…2894 `0.0.11383775@1794640297.149229652` CONTRACT_REVERT_EXECUTED (`credit`); desk v1 credit `0.0.10015230@1794640298.705543720` reverted (`backing`); same wallet v2 bindKey `0.0.11383775@1794640297.592442592`; live v2 spend `0.0.10015230@1794640308.456535909` (credit 49→48, side topic #196).

| Run (live, fresh wallets) | Build | Result | Evidence (box) |
| --- | --- | --- | --- |
| New-user journey: faucet, HBAR→QVUSD swap, vault seal/open, paid Hedera copy + open from file, Action Guard, Recovery, Pitch, 43 rail pages | 1a43d1e | 12/12, 0 page / console / request errors (file `0.0.11453126`, topic #1153) | `/workspace/e2e/nov14/final2/journey` |
| Same journey | 6e7a6b3 | 12/12, rail 43/43 (file `0.0.11452990`, topic #1130) | `/workspace/e2e/nov14/final/journey` |
| Paid-copy guard probe (one payment, 4 parallel + 1 later begin) | 1a43d1e | 7/7: one FILECREATE (`0.0.11453108`), parallel 202, repeat resumes, over-cap refused before pay | `/workspace/e2e/nov14/vault-guard/probe.json` |
| Paid copy while operator is at its reserve | 1a43d1e | refused before payment, wallet balance unchanged (137,920,912 tinybar) | `/workspace/e2e/nov14/final2/vault-paused` |
| vault-desk, vault-repeat | 1a43d1e | PASS, 8/8 | `/workspace/e2e/nov14/final2/vault-*.log` |
| desk-walk | 6e7a6b3 | 45/45 | `/workspace/e2e/nov14/final/desk-walk.log` |
| /start, 24 services | 6e7a6b3 | 24/24 | `/workspace/e2e/nov14/final/user-start.json` |
| /seal → /verify → `tools/verify.mjs` (mirror only) | 6e7a6b3 | PASS #1123 | `/workspace/e2e/nov14/final/seal-user.log` |
| Sidebar pages, fresh user | bbf44eb | 30/30 | `/workspace/e2e/nov14/user-pages.json` |
| Seal stress: 23 parallel onboardings, 20 parallel seals, replays, refund-once (5 parallel → 1 refund), 3 parallel payments one wallet, 4,096-file and 1,200-file batches, 25 verify.mjs | 1d6e4fe | 14/14 | `/workspace/e2e/nov14/seal-stress*` |
| Faucet stress N=10 (10/10 claims, 0 re-sends, 10/10 repeat claims revert, 5 parallel one wallet → 1 claim) | 1d6e4fe | PASS | `/workspace/e2e/nov14/stress-faucet.json` |
| 4 parallel start/swap/vault journeys with paid copies | f312b20 | 4/4 (files `0.0.11452879`, `…880`, `…881`, `…945`) | `/workspace/e2e/nov14/par` |
| `tools/verify.mjs` served copy | live | SHA-384 equals `tools/verify.sha384`; refuses qvitrn.vercel.app, evil.example.com, testnet.mirrornode.hedera.com.evil.com (NON_MIRROR_HOST) | `/workspace/e2e/nov14/verify-mjs-hosts.txt` |

### Fixed this round (finding → fix → commit)

- v1 gate still held credit after the v2 migration → retired v1 (182 desk-held wallets withdrew and returned 8,577 QVUSD to PQFaucet2, 8 outside wallets desk-spent 303 through v1, 7,250 unbacked QVUSD returned) → `a90986f`; `/api/onboard` gate status reports `legacyRetired`.
- CSP blocked Google Fonts on every page (console error) → fonts self-hosted with @fontsource → `1d6e4fe`.
- Vault mirror wait answered 402 (resource error in console) → 202 while waiting → `1d6e4fe`.
- Two h1 per page (rail brand first) → rail brand is a `<p>` → `f312b20`.
- Deploy skew: a page opened across a deploy asked for a removed chunk and showed "Something went wrong" → one guarded reload per path → `6e7a6b3`.
- Paid vault copy drained the operator: testnet charges about 6.5 HBAR per 4,096-byte append (same at 30 and 90 days of expiry, `/workspace/e2e/nov14/file-fee-probe.json`), so a 1 HBAR copy cost the desk about 51 HBAR, and a payment stayed reusable for `begin` until the final note, so one payment could open many files or a 1 MB file (about 1,600 HBAR). Now copies stop at 49,152 bytes, one payment opens one file (FILECREATE memo read back from the mirror; a repeat begin resumes), the desk opens `VAULT_STORE_DAILY` (4) copies per 24 h, copies pause while the operator is within `VAULT_RESERVE_HBAR` (60) of the copy cost, and the page asks `GET /api/vault?copy=<bytes>` before it requests HBAR → `1a43d1e`.

### Open (owner)

- Operator `0.0.10015230` holds about 79 HBAR. The paid vault copy is not paused outright: it is refused, before payment, only above a size. The largest copy the desk will open is the size whose append fees still leave `VAULT_RESERVE_HBAR` (60) on the operator (`maxOpenBytes` from `GET /api/vault?copy=<bytes>`; 8,192 bytes at about 77 HBAR on 14 Nov 14:45 IST), and the daily cap of 4 copies per 24 h also applies. (Corrected 14 Nov: an earlier version of this line said the copy was paused.) Most of the drop was FILEAPPEND fees from paid copies (305 HBAR across 48 appends in this round's E2E).
- The paid copy is still subsidised about 50:1 on testnet. Pricing it by size, or shrinking the package, is an owner decision.

## Result in one table

| Run | Before fixes | Final (9 Nov, 20:00–20:35 IST, build cc516ba–ee9dc0a) |
|---|---|---|
| /start, all 24 services, fresh MetaMask user | 18/24 (user A), 17/24 (user B) | **24/24** (account 0.0.11382016) |
| Sidebar pages, Quick run panel on each page, fresh user | about 14 pages stuck or failing; only bridge-fraud, royalty-gate, cage, fault and check passed | **30/30** (24 service pages + 6 info pages, account 0.0.11381945) |
| 22-wallet stress | S1 parallel onboarding 14/22, same-wallet parallel payments 7/10 | **all pass**: 22/22 onboarded on the first try, 10/10, refunds exactly once 6/6 |
| Wallet remembered on reload (M4) | no | yes, in every run |
| Account id shown right after setup (M2) | no | yes (setup 9 to 10 s) |

Earlier runs on the way: /start 24/24 on 497cb03 and on c491331; pages 30/30 on 497cb03 and 29/30 on 93bd275 (witness hit the old 12-a-day desk cap, credit refunded automatically).

## Final round (9 Nov 2026, 22:25–23:45 IST, build 8a0f413 and later)

Only one editor in the repo this round. SEAL-SPEC.md and `tools/verify.mjs` were not changed. Raw evidence is in `final-round/`, and the faucet logs are in `faucet-v2/`. M = `https://testnet.mirrornode.hedera.com/api/v1`.

| Run (production, qvitrn.vercel.app) | Result |
|---|---|
| Fresh MetaMask user: /start setup from PQFaucet2, then /seal 5 files, /verify, tools/verify.mjs | **PASS**. Main [#789](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/789), witness #1534..#1538. **4.3 s from pressing Seal to the result** (was about 40 s). The server took 2.6 s. /verify gave PASS, a one-byte edit gave FILE_FAIL, verify.mjs exit 0 |
| tools/verify.mjs mirror-only with `*.vercel.app` and vercel.com blocked | #789, #787 (4096 files), #788, #762 **PASS**. Vectors a–e give exactly their expected codes (`final-round/site-down-*`) |
| /start, all 24 services | **24/24** (`final-round/start.json`) |
| Sidebar pages | **31/31** HTTP 200, 0 page errors (`final-round/walk.json`) |
| Two-wallet bridge and royalty, API | **14/14** checks. Bond and royalty payouts come from PQFaucet2 `payOut` (`final-round/party.json`) |
| Two-wallet bridge and royalty, UI | **PASS** (`final-round/party-ui.json`) |
| Seal stress (`scripts/e2e/seal-stress.mjs`, W=22) | **14/14 checks, 0 failures** (below) |

### Seal stress (22:54–22:57 IST)

- **Onboarding:** 25 fresh wallets in parallel, 25/25 funded by PQFaucet2 `0.0.11383404`. The slowest took 8.2 s.
- **Parallel seals:** 22 batches of 5 files from 22 different wallets, 22/22 sealed (main #762–#783). Times: minimum 4.1 s, median 4.9 s, maximum 5.6 s.
- **Replays, none of which charged anything** (nonce 1→1, credit 49→49):
  - The same spend sent again to /api/seal returns the same seal (`already`).
  - The finished payment sent again returns `already`.
  - The same spend on /api/onboard is refused as stale.
  - The payment reused for another batch gets 409.
  - A refund of a sealed payment gets 409.
- **Refund once:** 5 parallel refunds of one payment pay out exactly once (credit 50→49→50). The backing comes from PQFaucet2 `fundGate` ([GateFunded tx](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0xb45cbee3df934cd3ce3631491f555111bd25d0fb4d4e4915fbc4cbc11b07c9ff)). A seal attempted with the refunded payment gets 409.
- **Parallel payments from one wallet:** 3 seals at once, 3/3 sealed, nonce 0→3, credit 50→47.
- **Large batches:**
  - **4096 files** (the maximum): main [#787](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/787), witness #1229..#1460, 26.8 s over 5 requests, one root and one signature.
  - **1200 files written over several requests** (drill header forces the continue path): main [#788](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/788), 2 requests.
- **Verification:** tools/verify.mjs gives **27/27 PASS** (`final-round/stress/verify-*.txt`).

### Gaps closed this round

1. **Refunds, gate top-ups and payouts no longer come from the operator's own funds.**
   - PQFaucet2 `0.0.11383404` adds `fundGate(amount, ref)` and `payOut(to, amount, ref)`. Only a desk can call them. Each ref is used once, and there are per-call and per-day caps. Limits change only with 2 of 3 guardians.
   - Refund backing, top-ups and bridge/royalty payouts now use these calls.
   - **Top-up drill:** the backup desk ran `fundGate(1000)`, tx [0xf5e68dca…](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0xf5e68dca58b8ae49b5dc361f52484a0802cb19796e9d85d7863f71142e48593a). The gate went from 14,954 to 15,954, the faucet dropped by 1,000, and the operator stayed at 364. Sending the same ref again reverts with `ref`.
   - **Income sweep:** spend income still lands on the operator because the gate is immutable. Anything above a 300 QVUSD float is swept into PQFaucet2: [1,295 QVUSD](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794243208-419131872), memo `qvitrn/sweep-income@1`.
2. **Second faucet trigger.**
   - Backup desk `0.0.11383399` was created by owner wallet 0.0.11353344.
   - Two owner guardians added it with `setDesk` (approval [0x68014bf8…](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0x68014bf88958b5167d3f9d0abef2bf26d2d275771f18bff0b217fa8a3427a4dc) by 0.0.11353312, executed by 0.0.11353344). The operator was not involved.
   - The server tries the operator first and falls back to the backup desk when the operator key or payer fails.
   - **Live drill:** setup with `x-qvitrn-failover-test` produced `fundDesk: backup`, fundTx [0.0.11383399@1794245065.372647983](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.11383399-1794245065-372647983).
3. **The stray v1 approval** `0x16de319d…` on v1 `0.0.11382694` can't be revoked, because v1 has no revoke function.
   - It is neutralized: v1 is paused and empty (0 HBAR, 0 QVUSD; drained to v2 by two owner guardians), and a dry run of the second approval reverts with `hbar-send`.
   - PQFaucet2 adds `revoke()`. Drill: approve → revoke (approvals 1→0) → approve by the other guardian → revoke. It never executed (`faucet-v2/revoke-drill.json`).
4. **Seal speed:** 5 files now take 4.3 s in the browser and 2.6–5.6 s on the server, down from about 40 s. Changes:
   - Pay and seal happen in one request.
   - Witness frames are pipelined to one node, and the order is checked against the receipts. If the order is wrong, the witness restarts after the old frames.
   - The key is announced at setup.
5. **The 256-file cap is gone.**
   - Up to 4096 files per batch, with witness writing spread over as many requests as needed. One root and one signature throughout; price 1 QVUSD.
   - 4096 and 1200 files were sealed and verified (above).
6. **Key announcement.**
   - The key is announced once, at setup. Its two K frames are pipelined and checked for order, and a seal reuses that announcement (`announcedNow: false`), so the witness holds only S and L frames.
   - A key with no clean announcement is announced once with a single-flight lock.
7. **/tools/SEAL-SPEC.md links.** `scripts/seal/publish-docs.mjs` publishes `/tools/seal-vectors/` and `/tools/seal-runs/`, each with an index page. The README link returns HTTP 200.

### Fix log (this round)

| # | Failure | Root cause | Fix |
|---|---|---|---|
| 1 | Local seal: the key announcement threw `Maximum call stack size exceeded` | A bulk replace made `remember()` call itself | Write the shared cache directly (caught before commit) |
| 2 | Sending the same spend to /api/seal again returned "nonce" `charged:false`, so the browser could pay a second time | authHash was derived only from `payment`, not from the spend signature | Derive authHash from the spend signature; answer from seal-paid, the job, or the cached spend (8a0f413) |
| 3 | A finished payment with a *different* batch returned the earlier seal | The seal-paid cache did not compare the batch | Compare root, n and bytes; return 409 (8a0f413) |
| 4 | A tiny write budget could return `continue` without progress | The budget was checked before the first burst | Write at least one burst per request (8a0f413) |
| 5 | The seal test reported 35 s | The full-page screenshot (about 30 s) was counted | Log the time at the result, before the screenshot |
| 6 | party-two-wallet syntax error | Duplicate identifier from the reuse edit | Renamed |
| 7 | start-user clicked a disabled setup button | The reused wallet was already set up | Skip the button when it is disabled |
| 8 | New setups refused after the stress runs ("already set up 120 wallets in the last 24 hours") | The desk's 24-hour cap of 120 was used up by our own runs (194 setup receipts in 24 h) | Cap left unchanged (owner safety limit). Later browser and party runs reuse wallets PQFaucet2 set up in this round's stress (`E2E_REUSE`). It frees up about 18:49 IST on 10 Nov |

## What was fixed (finding → fix → commit)

| Finding | Fix | Commit |
|---|---|---|
| C1 global hourly seal cap blocked six services for everyone | Limits per payee account (20/h) and per signing key (6/h), counted over the full hour of mirror pages; the global count is only a 600/h backstop. Messages say "Other accounts are not affected". | 497cb03 |
| C2 credit burned when a service refused after payment | `precheck` before paying (stamp, batch, consume, desk, rollup, job, witness); automatic refund if a service still refuses: same wallet only, within 30 min, max 20/day, backed transfer + `credit()` + side-topic receipt. Exactly once across instances via a side-topic claim. | 497cb03, c491331, c2eb7a1 |
| H1 per-IP onboarding cap not enforced | Durable per-IP count from salted IP tags in the onboarding receipts on the side topic (4/day), plus a 30 s per-IP lock; the 120/day desk cap stays; the gate is topped up from the operator when unallocated backing drops below 300 QVUSD. | 497cb03 |
| H2 stale reads after a spend, 502s | Consensus-node reads (ContractCallQuery) for nonce and credit, a nonce manager in the shared cache, 409 with `expectedNonce` and automatic re-sign, payments from one wallet queue instead of failing; clear 402/409 text with "Nothing was spent". | 497cb03, 93bd275 |
| H3 sidebar pages stuck for a fresh user | "Run it with your wallet" Quick run panel on every service page (connect, set up, run, evidence links), autofill from the connected account, browser keygen (ladder), demo data (job batch, job), relay/escrow over the EVM path. | 497cb03 |
| H4 auction2 draw failed | Draw pins one drand round (latest 20 accepted) and uses the user's account and an in-browser ML-DSA-65 key. | 497cb03 |
| M1 guide out of date | Getting started section added; Start section rewritten for the 3-step wizard (this commit). | this commit |
| M1 offer accepted 5,000,000 micro-USD | MCP `quote` refuses gross above 1,000,000 micro-USD (1 QVUSD). | 497cb03 |
| M2, M4, L1 | Account polled after setup; wallet remembered (silent `eth_accounts`); "MetaMask not found: install it" link to metamask.io/download. | 497cb03 |
| Prices | Every price 1 or 2 QVUSD (catalog, /start, pass note, guide, offer). | 497cb03 |
| New under load: 8/22 parallel onboards failed ("Transaction retry failed") | Fixed-id operator transactions with safe resend (DUPLICATE_TRANSACTION reads the first receipt), per-instance slots, THROTTLED_AT_CONSENSUS resent under a new id, per-wallet setup limit released on failure. | 93bd275, c491331 |
| New: reload left Run buttons disabled under load | Wallet status falls back to a consensus read; the page keeps reading for 20 s after reconnect. | c491331 |
| New: witness 12-a-day desk-wide cap | 6 per account per day, checked before charging; desk total 200/day as a cost backstop. | c491331 |
| New: per-IP set-up cap counted each set-up twice (a network hit "2 per day" instead of 4) | The in-flight layer now uses the same 4/day budget as the durable count. Repeat E2E runs from one machine send the desk header. | 8ef2480 |
| New: credit shown 1 lower for a few seconds after a refund | Consensus re-read after the refund. | ee9dc0a |
| New: operator HBAR drained by tests | Each seal wrote ML-DSA material to an HFS file (FileCreate 5.79 + FileAppend 1.48 = about 7.3 HBAR). Material now goes to the material topic in 1 KB chunks (about 0.07 HBAR) and `/api/verify` checks it free from the mirror. A full 24-service fresh-user run went from about 47 HBAR to about 7.3 HBAR. Starter HBAR 1 → 0.5, cheaper consensus queries. | f140cc1, 072d5d6, cea81dd |

## Stress (live, 22 fresh wallets; the desk stress header bypasses only the per-IP faucet cap)

| Test | Run 1 (497cb03) | Run 2 (93bd275) | **Final run 3 (cc516ba, 20:10 IST)** |
|---|---|---|---|
| S1 22 fresh wallets onboard in parallel | 14/22 | 17/22 (5 throttled at consensus) | **22/22, all on the first try**, wall 49 s, p50 13.8 s, every account id shown |
| S2 10 rapid sequential spends, naive client | 10/10 (before fixes: 6 OK, 4 reverted) | 10/10 | **10/10**, 0 reverts |
| S3 10 rapid sequential spends, browser client | 10/10 | 10/10 | **10/10**, credit 50 → 40 |
| S4 10 parallel spends from one wallet | 7/10 | 10/10 | **10/10**, credit 50 → 40, no double spend |
| S5 stale payment number | 409, expectedNonce 11 | same | **409** (not 502) |
| S6 amount 3 QVUSD | 400 | same | **400** "A payment is 1 to 2 QVUSD." |
| S7 drain with 2 QVUSD spends | 25 spends then 402 | same | **25 spends, then 402** "Nothing was spent." |
| S8 3 parallel refunds of one payment | 1 refund | **2 refunds (bug)** | **1 refund** (side #601); the second instance lost the claim and returned "already refunded" with the same credit tx |
| S8b 5 payments × 3 parallel refunds each (new) | – | – | **5/5 exactly once**, 0 double refunds (side #605, #608, #611, #614, #617; credit 39 → 40 each) |
| S9 refund from another wallet | 403 | 403 | **403** |
| S10 wallets × 3 rapid spends in parallel | 30/30 | 19/39 (operator out of HBAR) | **54/54** (18 wallets), max 1 attempt, wall 9.9 s |
| S11 per-account precheck | ok | refused (operator reserve) | **ok** |
| S12 5 parallel onboards of one wallet | exactly 1 funded | operator out of HBAR | **exactly 1 funded** (credit 50, 10 QVUSD, 0.5 HBAR) |

Extra live check after ee9dc0a (20:33 IST): a new wallet (0.0.11382243) paid, then 3 parallel refunds ran: one refund (side #677), credit 49 → 50 shown at once, and a repeat returned "already".

Evidence samples, run 3: S1 accounts 0.0.11382040 (funding `0.0.10015230@1794235315.265890565`, [mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235315-265890565); setup receipt side #524, [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/524)), 0.0.11382064 (side #538), 0.0.11382048 (side #527). S8 payment side #598, refund side #601 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/601)), refund credit `0.0.10015230@1794235551.001866215` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235551-001866215)). S8b refund credits `0.0.10015230@1794235568.601321302` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235568-601321302)) … `0.0.10015230@1794235638.825790766` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235638-825790766)).

## Evidence: /start, fresh MetaMask user, 24/24 (20:11 IST)

Setup: account [0.0.11382016](https://hashscan.io/testnet/account/0.0.11382016), funding `0.0.10015230@1794235143.639520699` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235143-639520699)), key bind + 50 credit `0.0.10015230@1794235143.335811312` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235143-335811312)), setup receipt side #502 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/502)).

| Service | Result | Time | Evidence |
|---|---|---|---|
| stamp | PASS | 7.7 s | payment receipt side #503 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/503)); spend `0.0.10015230@1794235154.966909383` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235154-966909383)); main #578 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/578) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/578)) |
| desk | PASS | 6.7 s | payment receipt side #504 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/504)); spend `0.0.10015230@1794235160.599827611` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235160-599827611)); main #579 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/579) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/579)) |
| batch | PASS | 6.8 s | payment receipt side #505 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/505)); spend `0.0.10015230@1794235168.633703529` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235168-633703529)); main #580 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/580) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/580)) |
| rollup | PASS | 11.9 s | payment receipt side #506 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/506)); spend `0.0.10015230@1794235178.907859238` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235178-907859238)); main #581 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/581) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/581)) |
| job | PASS | 6.2 s | payment receipt side #507 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/507)); spend `0.0.10015230@1794235188.325958819` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235188-325958819)); main #582 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/582) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/582)) |
| relay | PASS | 5.4 s | wallet-signed EVM tx `0xe99959235105f1c8…` ([Hashscan](https://hashscan.io/testnet/transaction/0xe99959235105f1c8c5cc0b35cd342f67d5e268d73a6bc58eb9c9b8229ef54503) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0xe99959235105f1c8c5cc0b35cd342f67d5e268d73a6bc58eb9c9b8229ef54503)) |
| escrow | PASS | 7.3 s | payment receipt side #508 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/508)); spend `0.0.10015230@1794235201.254426540` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235201-254426540)); main #583 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/583) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/583)) |
| tescrow | PASS | 7.7 s | payment receipt side #509 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/509)); spend `0.0.10015230@1794235207.029755686` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235207-029755686)); main #584 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/584) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/584)) |
| tthreshold | PASS | 8.7 s | payment receipt side #510 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/510)); spend `0.0.10015230@1794235217.180642466` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235217-180642466)); main #585 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/585) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/585)) |
| ladder | PASS | 7.1 s | payment receipt side #511 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/511)); spend `0.0.10015230@1794235226.105068958` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235226-105068958)); main #586 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/586) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/586)) |
| custody | PASS | 3.3 s | main #587 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/587) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/587)) |
| migrate | PASS | 6.5 s | payment receipt side #512 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/512)); spend `0.0.10015230@1794235237.353379191` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235237-353379191)); main #588 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/588) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/588)) |
| guard | PASS | 6.3 s | payment receipt side #513 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/513)); spend `0.0.10015230@1794235238.363405755` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235238-363405755)); main #589 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/589) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/589)) |
| jobbatch | PASS | 5.7 s | payment receipt side #514 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/514)); spend `0.0.10015230@1794235245.760987641` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235245-760987641)); main #590 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/590) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/590)) |
| attest | PASS | 7.0 s | payment receipt side #515 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/515)); spend `0.0.10015230@1794235255.609749733` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235255-609749733)); main #591 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/591) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/591)) |
| auction2 | PASS | 7.6 s | payment receipt side #516 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/516)); spend `0.0.10015230@1794235260.128823230` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235260-128823230)); main #592 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/592) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/592)); main #593 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/593) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/593)) |
| bridge | PASS | 7.4 s | payment receipt side #517 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/517)); spend `0.0.10015230@1794235267.908796508` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235267-908796508)); main #594 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/594) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/594)); main #595 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/595) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/595)) |
| royalty | PASS | 5.7 s | payment receipt side #518 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/518)); spend `0.0.10015230@1794235275.179523178` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235275-179523178)); main #596 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/596) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/596)); main #597 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/597) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/597)) |
| witness | PASS | 12.8 s | payment receipt side #519 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/519)); spend `0.0.10015230@1794235282.289440564` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235282-289440564)); main #598 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/598) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/598)); main #604 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/604) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/604)) |
| cage | PASS | 0.5 s | main #225 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/225) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/225)) |
| check | PASS | 0.6 s | free check, no write |
| consume | PASS | 6.9 s | payment receipt side #520 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/520)); spend `0.0.10015230@1794235294.662083364` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794235294-662083364)); main #605 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/605) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/605)) |
| fault | PASS | 0.6 s | free check, no write |
| offer | PASS | 1.0 s | free check, no write |

PASS 24/24 · wallet 0x5e227dec7c941ee1fdf18836cceed4cf7f8abf0b · account 0.0.11382016 · at 2026-11-09T14:41:49.174Z

## Evidence: every sidebar page, Quick run panel, fresh user, 30/30 (20:05 IST)

Setup: account [0.0.11381945](https://hashscan.io/testnet/account/0.0.11381945), setup receipt side #483 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/483)). Each service page reconnected the wallet without a click (`reconnected=true`). Info pages /start, /stages, /ready, /guide, /compare and /papers loaded with HTTP 200 (6 of the 30 checks).

| Page | Result | Time | Evidence |
|---|---|---|---|
| / | PASS | 6.4 s | payment receipt side #484 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/484)); spend `0.0.10015230@1794234745.153718800` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794234745-153718800)); main #550 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/550) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/550)) |
| /stamp | PASS | 6.0 s | payment receipt side #485 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/485)); spend `0.0.10015230@1794234752.201981727` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794234752-201981727)); main #551 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/551) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/551)) |
| /batch | PASS | 6.4 s | payment receipt side #486 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/486)); spend `0.0.10015230@1794234760.896792647` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794234760-896792647)); main #552 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/552) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/552)) |
| /rollup | PASS | 11.7 s | payment receipt side #487 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/487)); spend `0.0.10015230@1794234769.838897304` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794234769-838897304)); main #553 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/553) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/553)) |
| /job | PASS | 6.3 s | payment receipt side #488 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/488)); spend `0.0.10015230@1794234784.626678526` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794234784-626678526)); main #554 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/554) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/554)) |
| /relay | PASS | 4.6 s | wallet-signed EVM tx `0x208677fe79159a3a…` ([Hashscan](https://hashscan.io/testnet/transaction/0x208677fe79159a3a0d63da4cabb3263289238c68d16d072717ce685db7fd96ec) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0x208677fe79159a3a0d63da4cabb3263289238c68d16d072717ce685db7fd96ec)) |
| /escrow | PASS | 6.4 s | payment receipt side #489 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/489)); spend `0.0.10015230@1794234799.029114305` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794234799-029114305)); main #555 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/555) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/555)) |
| /tescrow | PASS | 6.3 s | payment receipt side #490 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/490)); spend `0.0.10015230@1794234807.183035530` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794234807-183035530)); main #556 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/556) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/556)) |
| /tthreshold | PASS | 8.7 s | payment receipt side #491 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/491)); spend `0.0.10015230@1794234821.319378638` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794234821-319378638)); main #557 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/557) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/557)) |
| /ladder | PASS | 5.8 s | payment receipt side #492 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/492)); spend `0.0.10015230@1794234831.024028079` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794234831-024028079)); main #558 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/558) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/558)) |
| /custody | PASS | 3.2 s | main #559 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/559) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/559)) |
| /migrate | PASS | 5.9 s | payment receipt side #493 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/493)); spend `0.0.10015230@1794234842.298296310` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794234842-298296310)); main #560 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/560) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/560)) |
| /guard | PASS | 9.4 s | payment receipt side #494 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/494)); spend `0.0.10015230@1794234851.588368711` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794234851-588368711)); main #561 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/561) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/561)) |
| /jobbatch | PASS | 5.2 s | payment receipt side #495 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/495)); spend `0.0.10015230@1794234865.647682890` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794234865-647682890)); main #562 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/562) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/562)) |
| /attest | PASS | 4.9 s | payment receipt side #496 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/496)); spend `0.0.10015230@1794234870.307045114` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794234870-307045114)); main #563 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/563) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/563)) |
| /auction2 | PASS | 7.4 s | payment receipt side #497 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/497)); spend `0.0.10015230@1794234881.169052956` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794234881-169052956)); main #564 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/564) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/564)); main #565 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/565) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/565)) |
| /bridge-fraud | PASS | 6.1 s | payment receipt side #498 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/498)); spend `0.0.10015230@1794234889.132209143` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794234889-132209143)); main #566 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/566) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/566)); main #567 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/567) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/567)) |
| /royalty-gate | PASS | 6.1 s | payment receipt side #499 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/499)); spend `0.0.10015230@1794234896.059658952` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794234896-059658952)); main #568 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/568) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/568)); main #569 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/569) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/569)) |
| /segwit | PASS | 11.0 s | payment receipt side #500 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/500)); spend `0.0.10015230@1794234907.392804071` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794234907-392804071)); main #570 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/570) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/570)); main #576 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/576) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/576)) |
| /cage | PASS | 0.5 s | main #225 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/225) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/225)) |
| /fault | PASS | 0.6 s | free check, no write |
| /check | PASS | 0.6 s | free check, no write |
| /consume | PASS | 7.0 s | payment receipt side #501 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/501)); spend `0.0.10015230@1794234932.022072354` ([mirror](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794234932-022072354)); main #577 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/577) · [Hashscan](https://hashscan.io/testnet/topic/0.0.11345042/message/577)) |
| /offer | PASS | 1.0 s | free check, no write |
| /start | PASS | NaN s | free check, no write |
| /stages | PASS | NaN s | free check, no write |
| /ready | PASS | NaN s | free check, no write |
| /guide | PASS | NaN s | free check, no write |
| /compare | PASS | NaN s | free check, no write |
| /papers | PASS | NaN s | free check, no write |

PASS 30/30 · wallet 0xde1115dc5c6bf8bb8210839050646ba369e18a44 · account 0.0.11381945 · at 2026-11-09T14:35:57.914Z

## Material topic check (f140cc1)

Live: the /start stamp above, seq 578, carries `mat: 0.0.11381220/63/6/1794235156.793527073`; `/api/verify?sequence=578` returned `verified: true` from the mirror. Local check before deploy: Seal seq 522 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/522)) carries `mat: 0.0.11381220/1/6/1794230686.832761866`; `/api/verify?sequence=522` read the six chunks from the mirror and returned `verified: true`. The six chunk messages cost about 0.012 HBAR each.

## Faucet build (9 Nov 2026, 21:30–21:55 IST, commits 3ca3682 and 1a8bd47)

Set-up money now comes from the PQFaucet contract [`0.0.11382694`](https://hashscan.io/testnet/contract/0.0.11382694) (`claim()` by the desk, once per wallet, 2-of-3 guardians; see `FAUCET.md`), not from an operator transfer. Every wallet below is brand new.

| Run | Result |
|---|---|
| /start, 24 services, fresh MetaMask wallet | **24/24** (account 0.0.11383102, 21:49 IST) |
| Sidebar pages via Quick run, fresh wallet | **30/30** (account 0.0.11383149, 21:54 IST) |
| Two-wallet bridge + royalty, API (`scripts/e2e/party-two-wallet.mjs`) | **14/14 checks** (A 0.0.11382970, B 0.0.11382971, 21:34 IST) |
| Two-wallet bridge + royalty, two browsers (`scripts/e2e/party-ui.mjs`) | **pass** (A 0.0.11383103, B 0.0.11383106, 21:46 IST) |
| 20-wallet faucet stress (`scripts/e2e/stress-faucet.mjs`) | **pass**: 20/20 faucet-funded, 0 operator transfers, every second claim refused |

### /start, 24 services (one fresh MetaMask wallet)

Wallet `0x1aecf682c5f6c84f99e6235202322a0cd7b1530c`, account [0.0.11383102](https://hashscan.io/testnet/account/0.0.11383102), **24/24 pass**, run 9 Nov 2026, 21:49 IST.

Setup (PQFaucet claim, key bind, receipt): [0.0.10015230@1794241011.581721749](https://hashscan.io/testnet/transaction/0.0.10015230@1794241011.581721749) · [0.0.10015230@1794241014.909775533](https://hashscan.io/testnet/transaction/0.0.10015230@1794241014.909775533) · [topic 0.0.11380093 #730](https://hashscan.io/testnet/topic/0.0.11380093/message/730)

| Service / page | Result | Main topic 0.0.11345042 | Side topic 0.0.11380093 (payment) | Other evidence |
|---|---|---|---|---|
| stamp | ok | [#661](https://hashscan.io/testnet/topic/0.0.11345042/message/661) | [#731](https://hashscan.io/testnet/topic/0.0.11380093/message/731) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241021.584986025) |
| desk | ok | [#662](https://hashscan.io/testnet/topic/0.0.11345042/message/662) | [#733](https://hashscan.io/testnet/topic/0.0.11380093/message/733) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241028.071114667) |
| batch | ok | [#664](https://hashscan.io/testnet/topic/0.0.11345042/message/664) | [#736](https://hashscan.io/testnet/topic/0.0.11380093/message/736) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241037.881087086) |
| rollup | ok | [#665](https://hashscan.io/testnet/topic/0.0.11345042/message/665) | [#737](https://hashscan.io/testnet/topic/0.0.11380093/message/737) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241040.843608934) |
| job | ok | [#667](https://hashscan.io/testnet/topic/0.0.11345042/message/667) | [#739](https://hashscan.io/testnet/topic/0.0.11380093/message/739) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241051.059507508) |
| relay | ok | – | – | [tx](https://hashscan.io/testnet/transaction/0x889b832935b48c0aacb90839630848c69fbf59185b4147c120bddc1b7c5ce14a) |
| escrow | ok | [#669](https://hashscan.io/testnet/topic/0.0.11345042/message/669) | [#741](https://hashscan.io/testnet/topic/0.0.11380093/message/741) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241064.361099644) |
| tescrow | ok | [#671](https://hashscan.io/testnet/topic/0.0.11345042/message/671) | [#743](https://hashscan.io/testnet/topic/0.0.11380093/message/743) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241068.859310256) |
| tthreshold | ok | [#672](https://hashscan.io/testnet/topic/0.0.11345042/message/672) | [#744](https://hashscan.io/testnet/topic/0.0.11380093/message/744) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241078.671962450) |
| ladder | ok | [#673](https://hashscan.io/testnet/topic/0.0.11345042/message/673) | [#746](https://hashscan.io/testnet/topic/0.0.11380093/message/746) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241081.180075916) |
| custody | ok | [#675](https://hashscan.io/testnet/topic/0.0.11345042/message/675) | – | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241087.189784713) |
| migrate | ok | [#676](https://hashscan.io/testnet/topic/0.0.11345042/message/676) | [#747](https://hashscan.io/testnet/topic/0.0.11380093/message/747) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241091.293935790) |
| guard | ok | [#677](https://hashscan.io/testnet/topic/0.0.11345042/message/677) | [#748](https://hashscan.io/testnet/topic/0.0.11380093/message/748) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241097.230198125) |
| jobbatch | ok | [#678](https://hashscan.io/testnet/topic/0.0.11345042/message/678) | [#749](https://hashscan.io/testnet/topic/0.0.11380093/message/749) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241105.968042574) |
| attest | ok | [#679](https://hashscan.io/testnet/topic/0.0.11345042/message/679) | [#750](https://hashscan.io/testnet/topic/0.0.11380093/message/750) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241112.578602101) |
| auction2 | ok | [#680](https://hashscan.io/testnet/topic/0.0.11345042/message/680) [#681](https://hashscan.io/testnet/topic/0.0.11345042/message/681) | [#751](https://hashscan.io/testnet/topic/0.0.11380093/message/751) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241116.445046346) |
| bridge | ok | [#682](https://hashscan.io/testnet/topic/0.0.11345042/message/682) [#683](https://hashscan.io/testnet/topic/0.0.11345042/message/683) | [#752](https://hashscan.io/testnet/topic/0.0.11380093/message/752) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241123.792941187) |
| royalty | ok | [#684](https://hashscan.io/testnet/topic/0.0.11345042/message/684) [#685](https://hashscan.io/testnet/topic/0.0.11345042/message/685) | [#753](https://hashscan.io/testnet/topic/0.0.11380093/message/753) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241131.996011876) |
| witness | ok | [#686](https://hashscan.io/testnet/topic/0.0.11345042/message/686) [#692](https://hashscan.io/testnet/topic/0.0.11345042/message/692) | [#754](https://hashscan.io/testnet/topic/0.0.11380093/message/754) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241137.673953510) |
| cage | ok | [#225](https://hashscan.io/testnet/topic/0.0.11345042/message/225) | – | [contract](https://hashscan.io/testnet/contract/0.0.11375395) |
| check | ok | – | – | – |
| consume | ok | [#693](https://hashscan.io/testnet/topic/0.0.11345042/message/693) | [#755](https://hashscan.io/testnet/topic/0.0.11380093/message/755) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241151.880925968) |
| fault | ok | – | – | – |
| offer | ok | – | – | – |

### Sidebar pages (another fresh MetaMask wallet)

Wallet `0xa62f2acb27ad4b9f072ffe5591d3d3c1d0c92d09`, account [0.0.11383149](https://hashscan.io/testnet/account/0.0.11383149), **30/30 pass**, run 9 Nov 2026, 21:54 IST.

Setup (PQFaucet claim, key bind, receipt): [0.0.10015230@1794241236.091540029](https://hashscan.io/testnet/transaction/0.0.10015230@1794241236.091540029) · [0.0.10015230@1794241236.906677654](https://hashscan.io/testnet/transaction/0.0.10015230@1794241236.906677654) · [topic 0.0.11380093 #756](https://hashscan.io/testnet/topic/0.0.11380093/message/756)

| Service / page | Result | Main topic 0.0.11345042 | Side topic 0.0.11380093 (payment) | Other evidence |
|---|---|---|---|---|
| desk on / | ok | [#700](https://hashscan.io/testnet/topic/0.0.11345042/message/700) | [#757](https://hashscan.io/testnet/topic/0.0.11380093/message/757) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241248.501333505) |
| stamp on /stamp | ok | [#701](https://hashscan.io/testnet/topic/0.0.11345042/message/701) | [#758](https://hashscan.io/testnet/topic/0.0.11380093/message/758) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241257.770229297) |
| batch on /batch | ok | [#702](https://hashscan.io/testnet/topic/0.0.11345042/message/702) | [#759](https://hashscan.io/testnet/topic/0.0.11380093/message/759) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241266.166994847) |
| rollup on /rollup | ok | [#703](https://hashscan.io/testnet/topic/0.0.11345042/message/703) | [#760](https://hashscan.io/testnet/topic/0.0.11380093/message/760) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241279.150315169) |
| job on /job | ok | [#704](https://hashscan.io/testnet/topic/0.0.11345042/message/704) | [#761](https://hashscan.io/testnet/topic/0.0.11380093/message/761) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241289.267482744) |
| relay on /relay | ok | – | – | [tx](https://hashscan.io/testnet/transaction/0x974c28ea9329287fd8c533bb2347aa2a2517455be6e1758fc720f75b4ad1b63e) |
| escrow on /escrow | ok | [#705](https://hashscan.io/testnet/topic/0.0.11345042/message/705) | [#762](https://hashscan.io/testnet/topic/0.0.11380093/message/762) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241307.715695338) |
| tescrow on /tescrow | ok | [#706](https://hashscan.io/testnet/topic/0.0.11345042/message/706) | [#763](https://hashscan.io/testnet/topic/0.0.11380093/message/763) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241314.461340722) |
| tthreshold on /tthreshold | ok | [#707](https://hashscan.io/testnet/topic/0.0.11345042/message/707) | [#764](https://hashscan.io/testnet/topic/0.0.11380093/message/764) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241327.709649338) |
| ladder on /ladder | ok | [#708](https://hashscan.io/testnet/topic/0.0.11345042/message/708) | [#765](https://hashscan.io/testnet/topic/0.0.11380093/message/765) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241334.036659080) |
| custody on /custody | ok | [#709](https://hashscan.io/testnet/topic/0.0.11345042/message/709) | – | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241346.332891670) |
| migrate on /migrate | ok | [#710](https://hashscan.io/testnet/topic/0.0.11345042/message/710) | [#766](https://hashscan.io/testnet/topic/0.0.11380093/message/766) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241350.963219582) |
| guard on /guard | ok | [#711](https://hashscan.io/testnet/topic/0.0.11345042/message/711) | [#767](https://hashscan.io/testnet/topic/0.0.11380093/message/767) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241357.558056289) |
| jobbatch on /jobbatch | ok | [#712](https://hashscan.io/testnet/topic/0.0.11345042/message/712) | [#768](https://hashscan.io/testnet/topic/0.0.11380093/message/768) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241370.829460630) |
| attest on /attest | ok | [#713](https://hashscan.io/testnet/topic/0.0.11345042/message/713) | [#769](https://hashscan.io/testnet/topic/0.0.11380093/message/769) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241377.452826332) |
| auction2 on /auction2 | ok | [#714](https://hashscan.io/testnet/topic/0.0.11345042/message/714) [#715](https://hashscan.io/testnet/topic/0.0.11345042/message/715) | [#770](https://hashscan.io/testnet/topic/0.0.11380093/message/770) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241384.960793872) |
| bridge on /bridge-fraud | ok | [#716](https://hashscan.io/testnet/topic/0.0.11345042/message/716) [#717](https://hashscan.io/testnet/topic/0.0.11345042/message/717) | [#771](https://hashscan.io/testnet/topic/0.0.11380093/message/771) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241397.077690327) |
| royalty on /royalty-gate | ok | [#718](https://hashscan.io/testnet/topic/0.0.11345042/message/718) [#719](https://hashscan.io/testnet/topic/0.0.11345042/message/719) | [#772](https://hashscan.io/testnet/topic/0.0.11380093/message/772) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241407.918952712) |
| witness on /segwit | ok | [#720](https://hashscan.io/testnet/topic/0.0.11345042/message/720) [#726](https://hashscan.io/testnet/topic/0.0.11345042/message/726) | [#773](https://hashscan.io/testnet/topic/0.0.11380093/message/773) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241418.373327398) |
| cage on /cage | ok | [#225](https://hashscan.io/testnet/topic/0.0.11345042/message/225) | – | [contract](https://hashscan.io/testnet/contract/0.0.11375395) |
| fault on /fault | ok | – | – | – |
| check on /check | ok | – | – | – |
| consume on /consume | ok | [#727](https://hashscan.io/testnet/topic/0.0.11345042/message/727) | [#774](https://hashscan.io/testnet/topic/0.0.11380093/message/774) | [tx](https://hashscan.io/testnet/transaction/0.0.10015230@1794241437.667252085) |
| offer on /offer | ok | – | – | – |
| /start (load) | ok | – | – | HTTP 200 |
| /stages (load) | ok | – | – | HTTP 200 |
| /ready (load) | ok | – | – | HTTP 200 |
| /guide (load) | ok | – | – | HTTP 200 |
| /compare (load) | ok | – | – | HTTP 200 |
| /papers (load) | ok | – | – | HTTP 200 |


### Two-wallet mode (second real wallet is the challenger or beneficiary)

API run, both wallets funded by faucet claims ([0.0.10015230@1794240257.606243981](https://hashscan.io/testnet/transaction/0.0.10015230@1794240257.606243981), [0.0.10015230@1794240261.264237206](https://hashscan.io/testnet/transaction/0.0.10015230@1794240261.264237206)):

| Step | Result | Evidence |
|---|---|---|
| A pays a 1 QVUSD bond from its gate credit | ok | side [#688](https://hashscan.io/testnet/topic/0.0.11380093/message/688), [0.0.10015230@1794240268.548943630](https://hashscan.io/testnet/transaction/0.0.10015230@1794240268.548943630) |
| A opens the claim | ok | main [#622](https://hashscan.io/testnet/topic/0.0.11345042/message/622), [0.0.10015230@1794240274.562121278](https://hashscan.io/testnet/transaction/0.0.10015230@1794240274.562121278) |
| Same payment reused | refused 409 | – |
| A challenges its own claim | refused 403 | – |
| Challenge signed with a key not bound to the wallet | refused 401 | – |
| B challenges with a fraud proof | ok, bond paid to B | main [#623](https://hashscan.io/testnet/topic/0.0.11345042/message/623), payout [0.0.10015230@1794240282.579441955](https://hashscan.io/testnet/transaction/0.0.10015230@1794240282.579441955) |
| B challenges again | refused 409 (settled at #623) | – |
| Finalize while the window is open | refused 425 | – |
| A anchors a checkpoint | ok | main [#624](https://hashscan.io/testnet/topic/0.0.11345042/message/624), [0.0.10015230@1794240288.412336335](https://hashscan.io/testnet/transaction/0.0.10015230@1794240288.412336335) |
| A pays and offers 1 QVUSD royalty to B | ok | side [#691](https://hashscan.io/testnet/topic/0.0.11380093/message/691), main [#625](https://hashscan.io/testnet/topic/0.0.11345042/message/625), [0.0.10015230@1794240300.667053499](https://hashscan.io/testnet/transaction/0.0.10015230@1794240300.667053499) |
| A tries to collect | refused 403 | – |
| B collects with its own lattice key | ok | main [#626](https://hashscan.io/testnet/topic/0.0.11345042/message/626), payout [0.0.10015230@1794240305.199721532](https://hashscan.io/testnet/transaction/0.0.10015230@1794240305.199721532) |
| B collects again | refused 409 | – |

Two-browser UI run (each wallet in its own browser, `?mode=two`): bridge claim [#663](https://hashscan.io/testnet/topic/0.0.11345042/message/663) (bond side [#734](https://hashscan.io/testnet/topic/0.0.11380093/message/734)), B's fraud proof resolves at [#666](https://hashscan.io/testnet/topic/0.0.11345042/message/666) with payout [0.0.10015230@1794241053.493488568](https://hashscan.io/testnet/transaction/0.0.10015230@1794241053.493488568); royalty checkpoint [#668](https://hashscan.io/testnet/topic/0.0.11345042/message/668), offer [#670](https://hashscan.io/testnet/topic/0.0.11345042/message/670) (side [#740](https://hashscan.io/testnet/topic/0.0.11380093/message/740)), B collects at [#674](https://hashscan.io/testnet/topic/0.0.11345042/message/674) with payout [0.0.10015230@1794241083.487776711](https://hashscan.io/testnet/transaction/0.0.10015230@1794241083.487776711). A's self-challenge, a second challenge, A's collect and a second collect were all refused on screen. Screenshots: `screenshots/two-wallet-*.png`.

### 20-wallet faucet stress (21:54 IST)

| Test | Result |
|---|---|
| S1: 20 fresh wallets set up in parallel | 20/20 on the first try, 8.2 s wall time |
| S1b: mirror type of each funding tx | 20 `CONTRACTCALL` on `0.0.11382694`, 0 operator transfers |
| S2: second set-up of each wallet | 20 × "already set up", nothing sent |
| S3: direct second `claim` on chain for each | 20 × reverted `claimed` |
| S4: 5 parallel set-ups of one wallet | exactly 1 claim, [0.0.10015230@1794241491.128204635](https://hashscan.io/testnet/transaction/0.0.10015230@1794241491.128204635) |
| S5: accounting | `totalClaims` +21 (expected 21); faucet −52.5 HBAR, −1,260 QVUSD; operator +0.04 HBAR |

Raw JSON for these runs: `faucet-evidence/` (live-party.json, live-party-ui.json, live-stress.json, guards.json).

## Still failing or open

Nothing in the runs above failed. Open items:

1. **ServicePass legacy faucet: closed.** `0.0.11377253` is empty (the last 98 claims were forwarded to PQFaucet), marked deprecated in `/papers/service-pass.json`, and `POST /api/pass` answers 410.
2. **Bridge fraud and royalty gate: closed.** A selectable two-wallet mode lets a second real wallet be the challenger or beneficiary; the desk test wallet stays the default.
3. **Operator QVUSD runway: closed.** Setups, refund backing, gate top-ups and party payouts are paid by PQFaucet2 `0.0.11383404`. It holds about 985,000 QVUSD and 1,390 HBAR and has two desks (operator and backup `0.0.11383399`). v1 `0.0.11382694` is paused and empty. Still needs the owner:
   - more QVUSD cannot be minted without the key of `0.0.10729772`;
   - the two non-operator guardians are owner test wallets;
   - PQSpendGate `0.0.11380194` is immutable, so its desk and treasury stay the operator: spends, binds and credits need the operator key, and income is swept into the faucet above a 300 QVUSD float;
   - the material and side topics need the operator's submit key, so failover covers faucet calls only;
   - desk demo services still pay small amounts from the operator float;
   - the desk's 24-hour setup cap of 120 is below the contract's 150 per UTC day.
4. **Funding.** On 9 Nov the owner added testnet HBAR: 500 HBAR from 0.0.11353312 to the operator (`0.0.11353312@1794234670.335104778`, memo `qvitrn/refill@owner`). The keys given for 0.0.6255927 and 0.0.6255880 do not match their on-chain keys (INVALID_SIGNATURE), so that refill came from 0.0.11353312. Separately, 509.41 HBAR arrived from 0.0.10721162 at 19:53 IST (`0.0.10721162@1794234122.335813817`). After the final runs, test-wallet HBAR was swept back to the operator (memo `qvitrn/e2e-sweep@1`).

## Commits (author BikramBiswas786, noreply)

497cb03, 93bd275, c491331, f140cc1, 072d5d6, cea81dd, c2eb7a1, cc516ba (report and guide), 8ef2480, ee9dc0a, 3ca3682 (PQFaucet, two-wallet mode, ServicePass deprecation), 1a8bd47 (exactly-once fix for a second challenge), 8a0f413 (PQFaucet2, backup desk, seal speed and big batches), b2a3eb5, e80182e and later (drills, e2e reuse, this report).

## 14 Nov 2026 (afternoon): audit fixes H1-H3, M1-M3, M6, attacked on testnet

Commits (all on main, no force-push): `775f2fb` H1-H3, M1, M2, daily cap; `4f28c61` begin limit; `065ffac` legacy-claim resolution, FILECREATE allowlist; `9ede834` mirror-counted read and predicate caps; `01acdc6` typecheck 282 -> 0 (JSDoc and casts, no runtime change); `2aaf074` single h1, sourced pitch market, vault storage notice; `de10f8e` copy wording; `f4a104c` TESTNET_IDS and this report's paused-line fix; `f9aa299` CDN-cached package reads, one URL per id; `f3f1122` burst coalescing for reads; `5968237` journey QV_DESK option.

| Attack run | Result | Evidence |
|---|---|---|
| 1 (on 4f28c61) | legacy raw-hash claim bypassed once (probe payment opened 0.0.11453414) -> fixed 065ffac | `/workspace/e2e/nov14/audit-attack/attack.json` |
| 2 (on 065ffac) | 14/18: all spend attacks held (0 files); known files 404 and per-IP limits not durable -> fixed 9ede834 | `attack2.json` |
| 3 (on f4a104c) | 22/23 held; the 1 "breach" was a wrong expectation (file A holds attack bytes, 400 is right) | `attack3.json` |
| 3b (append gate driven directly) | 9/11: H1 413 on every past-size append (incl. 6 parallel), cross-payment 403 x3; prefix-only resume refused 409 (correct); 10 parallel reads of one package cost 2.3 HBAR -> fixed f9aa299 | `attack3b.json` |
| 3c (on f9aa299) | repeats are CDN HITs, bypass query strings 400; a 12-way cold burst still cost 6.36 HBAR -> fixed f3f1122 (singleFlight + serialized paid reads + unseen count) | `attack3c-run2.log` |

Not yet re-verified live: the cold-burst fix, because the read cap itself is now closed (16 paid reads in the last hour, 34 in 24 h; caps 6 and 30). Unit tests: `scripts/read-flight.test.mjs` (12 parallel -> 1 read; a 20-read burst stops at the cap). Residual: with no durable shared store, each concurrently warm instance can still make reads up to the cap before the mirror lists them.

Regression on the live site (`/workspace/e2e/nov14/final3`): desk-walk 45/45, user-all start 24/24, seal-user PASS (seq 1156, verify.mjs PASS), vault-desk PASS, vault-repeat 8/8, journey 7/9: the paid copy is refused before payment by the 24 h cap (expected; nothing sent) and /recovery does not render (see below).

/recovery regression from commit `5db3629` (another author, 14:53 IST): `src/lib/continuity/lattice.mjs:42-43` reads `secp256k1.Point.Fn` (the @noble/curves v2 API) but package.json pins `@noble/curves ^1.9.1`, where `secp256k1.Point` is undefined, so the module throws on import (`TypeError: Cannot read properties of undefined (reading 'Fn')`), the page never hydrates and `lattice.test.mjs` passes 0. The same commit adds 623 typecheck errors in its new .mjs files (typecheck was 0 at f9aa299). Left to its author.

Operator `0.0.10015230`: about 60.24 HBAR at 15:10 IST (78.10 before the attacks). Not topped up.
