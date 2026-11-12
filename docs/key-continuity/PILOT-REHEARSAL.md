# Pilot rehearsal

This is a rehearsal for a future pilot. It is not a pilot.

1. Open /recovery.
2. Read the banner. The environment is synthetic and the live provider is off.
3. Run the synthetic recovery. The page runs ML-KEM-768, HKDF-SHA-384, AES-KW, AES-KWP, Shamir 2-of-3, AES-256-GCM, ML-DSA-65, and SLH-DSA-SHA2-128f in the browser.
4. Download the bundle. Verify it with node src/lib/continuity/verify-bundle.mjs while the site is closed.
5. Reset deletes only the result in that tab.

A real ceremony needs three browser profiles. Each guardian keeps a secret key locally and returns a share encrypted to the claimant's one-time ML-KEM key. This page performs that hop in one process and says so.

Action Guard, separately: secrets/deploy.pem stays denied. .github/workflows/ci.yml stays held until the marked demo maintainer. src/receipt.ts can reach MOCK_STAGED. Nothing is written to GitHub.
