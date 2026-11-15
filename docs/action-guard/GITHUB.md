# Action Guard repository mode

This is the first useful GitHub path. It is not an audit, and it does not protect a repository by itself.

## What you can do

1. Open `/action-guard`.
2. Leave the synthetic demo where it is. `MOCK_STAGED` only happens there, on repository `demo/ledger`.
3. Press **Connect GitHub**. GitHub asks you to create an app named `QV Action Guard` plus four letters, then install it on the repositories you choose.
4. Permissions requested: metadata read, contents read (workflow files included), pull requests read, checks write. Workflows is not requested: GitHub treats that permission as write-only, and contents read is enough to inspect a workflow file. Secrets, administration, and deployments are not requested.
5. Pick a public or private repository, a base branch, a head branch, or an open pull request.
6. **Run read-only evaluation.** The server fetches the compare from GitHub, classifies paths, and builds a SHA-384 digest. The page shows `DENIED`, `HELD`, `PROPOSED`, or `FAILED`.
7. **Publish GitHub check** creates a check named `Q-VITRN Action Guard` on that head commit. It does not merge and does not deploy.
8. **Download evidence JSON** saves the decision, digest, and file list. Full source is not stored on this server.

A public repository can also be read with **Read public repository** and no token. **Anchor evidence on Hedera** on a public compare writes only the Classic-style commitment (digest, decision, commits) to topic `0.0.11345042`. It does not write source or secret text. New, the category-5 half, stays local. A private repository returns a not-public error until you connect.

## Decisions

| Decision | Meaning |
| --- | --- |
| PROPOSED | Ordinary paths. Policy does not deny them. Category-5 signatures and FROST are not on this result, so it is not called PASSED. |
| HELD | A workflow or deploy path needs a named maintainer. This app does not grant that approval. |
| DENIED | A secret or private-key path. The patch text is dropped before the digest and before the response. |
| FAILED | The provider failed, the file list was truncated, or an attached verifier refused the trust root, a category-5 signature, or a 2-of-3 FROST quorum. |
| STALE | The previous head, base, digest, policy, trust-root fingerprint, approver set, or expiry no longer matches. The old result is not reused. |
| GITHUB_CHECKED | A check run was published. It is not a merge. |
| MOCK_STAGED | Synthetic desk only. |

The digest is SHA-384 over canonical JSON `qv-action-guard-patch@1`: provider, owner, repository, pull request number, base ref, base SHA, head ref, head SHA, and the changed files sorted by path. Each file contributes path, status, blob SHA, previous path, and the unified patch. Secret paths contribute an empty patch and `contentOmitted: true`, so the blob SHA still changes when the bytes change, and the secret text is not in the evidence.

## Private repository

Install the app on that repository. The installation token is kept in an httpOnly cookie for this browser, for about the hour GitHub issued it. It is not returned to page JavaScript.

If `ACTION_GUARD_COOKIE_KEY` is set on the server, the cookie is AES-256-GCM. If it is not set, the cookie is httpOnly but not encrypted. Set the key before other people use the site. The page says which mode is active.

## Branch protection

In the repository settings, require the check `Q-VITRN Action Guard` before merging. This app will not merge for you.

## What is not done

- No automatic merge and no deployment.
- No draft pull request button yet.
- Webhooks are refused unless `ACTION_GUARD_WEBHOOK_SECRET` is set, and even then they only acknowledge the event. They do not re-evaluate, because installation tokens are not stored on the server. Run the evaluation again after a new commit.
- No independent security audit.
- ML-DSA-87 and SLH-DSA-SHA2-256f sign every archive record (category 5). FROST stays on the synthetic desk. The GitHub check does not claim a FROST quorum ran.
- `unsafe-inline` remains in the site CSP because the framework emits inline scripts. `form-action` allows `https://github.com` so the app-creation form can post there.

## Troubleshooting

- **That repository is not public.** Connect GitHub and install the app on it.
- **Connect GitHub first.** The installation cookie expired. Connect again.
- **GitHub truncated the file list at 300.** The decision is FAILED on purpose.
- **State did not match.** Start Connect GitHub again from this site. Do not reuse an old GitHub tab.

## Quantum resistance and years-long archive

Each archive record is signed with a category-5 dual signature:

- **ML-DSA-87** (NIST FIPS 204)
- **SLH-DSA-SHA2-256f** (NIST FIPS 205)

Category 5 is the highest NIST post-quantum security level. The signatures authenticate the record subject (desk, repository, commits, digest, decision, paths). The patch text is never included in the record and never written to the Hedera topic.

There is **no zero-knowledge proof**. A ZK proof would hide the decision or the paths. This design keeps the decision so a company can look it up. What is hidden is the patch text itself — it stays on GitHub and is not collected for secret paths.

**Storage**

- Hedera HCS topic is the ordered, immutable log. One message per commit (or one Merkle root covering a day).
- When `DATABASE_URL` is set, a Postgres table indexes the records for this account. That is the years-long lookup store.
- 100 commits/day is about 36 500 records/year. This volume is trivial for HCS. Full patches are not stored.
- Records are isolated by desk (`github:login` or `public:owner/repo`). Another account does not see them.

Testnet is not a forever vault. The same record schema works on mainnet.
