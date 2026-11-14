# Status, 12 November 2026

What we checked ourselves, what we fixed, and what is still open, all in one page. This is an author review by the team that ships the code, not a third-party audit; an independent review is the next step and has not happened yet.

Checked: `vault-core.mjs`, `vault-pay.mjs`, `vault-ledger.mjs`, `SEAL-SPEC.md`, `verify.mjs`, `check-predicate.mjs`, and the threshold page.

Closed in this pass:

verify.mjs is in the release list with its SHA-384. Its `.sig` is not here: the operator private key cannot be exported from Vercel, and this desk will not invent a signature. `open-vault` and `check-predicate` do recover to 0.0.10015230.
- Crash matrix: payment accepted while the mirror is late, a used payment refused, an interrupted append that must resume at the ledger size, a key-clear failure that still returns the file, a body over the HTTP cap, a package over the Hedera file cap, and a second tab on the same payment.
- Threshold Quick run stays labeled a one-tab demo, not a three-device ceremony. `hybridAesKey` was not changed.
- Security headers were already on the site. `robots.txt` and `sitemap.xml` include the product pages and Action Guard. The apple icon is `/icon-180.png`.
- The vault receipt names the payment, the file id, the topic sequence, the package hash, and whether the file key was cleared.
- Predicate re-check is `check-predicate.mjs` plus the `.qpredicate` file. The topic stores hashes, not the signature bytes.
- Testnet credit, the HBAR network fee, and the absence of a commercial invoice are on the bar and on the products page.

Mirror file route: `https://testnet.mirrornode.hedera.com/api/v1/files/0.0.11396236` returns 404. That is Hedera. The route does not serve file bytes. `/api/vault?file=0.0.11396236` returns the package because the server runs a FileContentsQuery. The response says `mirrorFileRoute: 404` and `retrieval: FileContentsQuery`.

Not closed, and not claimed:

- No independent security firm has reviewed this repository.
- Hedera is not post-quantum. The paying account is classical.
- QVUSD is testnet credit, not a dollar.
- Mainnet is not deployed.
- Action Guard is a local synthetic desk. Recovery Readiness is not a product.
