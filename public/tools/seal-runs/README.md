# Seal verification runs

Proof that the proof survives us: the same five checks, run once on a normal network and once with every Q-VITRN website blocked, gave identical results.

Each file holds the full stdout+stderr of `node tools/verify.mjs https://testnet.mirrornode.hedera.com <seq>` and its exit code. Cases are listed in [../seal-vectors/README.md](../seal-vectors/README.md).

- [run-online/](run-online/): normal network.
- [run-site-down/](run-site-down/): made by `sudo scripts/seal/run-site-down.sh`. The run happens in a private mount namespace:
  - `/etc/resolv.conf` points at [scripts/seal/dns-sinkhole.mjs](../../../scripts/seal/dns-sinkhole.mjs), which answers 0.0.0.0 for `vercel.app`, `vercel.com` and every subdomain. That covers `*.vercel.app`, including `qvitrn.vercel.app` and `qvitrn-desk.vercel.app`.
  - `/etc/hosts` maps both sites to 0.0.0.0.
  - [site-blocked-proof.txt](run-site-down/site-blocked-proof.txt) is written in the same namespace, just before the five runs. It shows curl failing for `qvitrn.vercel.app`, `qvitrn-desk.vercel.app`, a random `*.vercel.app` name and `vercel.com`, and the mirror answering 200.
  - [dns-sinkhole.log](run-site-down/dns-sinkhole.log) shows every name the namespace resolved. Only `testnet.mirrornode.hedera.com` was passed through.
  - The Vercel deployment was not paused or changed.

Result: online and site-down outputs are byte-identical apart from the timestamp line. (a) PASS, exit 0; (b) to (e) FAIL, exit 1.
