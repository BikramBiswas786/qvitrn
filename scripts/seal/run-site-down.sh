#!/usr/bin/env bash
# Site-down run: in a private mount namespace, point DNS at a sinkhole that answers 0.0.0.0 for
# vercel.app, vercel.com and every subdomain, add /etc/hosts 0.0.0.0 entries for the two sites,
# prove the site is unreachable from the same shell, then run the five cases.
# The box's global /etc/hosts and resolv.conf are untouched; the Vercel deployment is untouched.
#   sudo scripts/seal/run-site-down.sh <out-dir>
set -u
OUT="$1"; ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
mkdir -p "$OUT"
node "$ROOT/scripts/seal/dns-sinkhole.mjs" > "$OUT/dns-sinkhole.log" 2>&1 &
DNS=$!; sleep 1
unshare -m bash -c '
  set -u
  OUT="$1"; ROOT="$2"
  T=$(mktemp -d)
  { cat /etc/hosts; printf "0.0.0.0 qvitrn.vercel.app\n0.0.0.0 qvitrn-desk.vercel.app\n0.0.0.0 vercel.app\n0.0.0.0 vercel.com\n"; } > $T/hosts
  echo "nameserver 127.0.0.1" > $T/resolv.conf
  mount --bind $T/hosts /etc/hosts && mount --bind $T/resolv.conf /etc/resolv.conf
  {
    echo "# site-down proof, $(date "+%Y-%m-%d %H:%M:%S %Z"), same mount namespace as the five runs"
    echo "\$ cat /etc/resolv.conf"; cat /etc/resolv.conf
    echo "\$ grep vercel /etc/hosts"; grep vercel /etc/hosts
    for h in qvitrn.vercel.app qvitrn-desk.vercel.app any-other-name.vercel.app vercel.com; do
      echo "\$ getent ahostsv4 $h"; getent ahostsv4 $h | head -1 || echo "(no address)"
      echo "\$ curl -sS -m 10 -o /dev/null -w \"%{http_code}\" https://$h/"; curl -sS -m 10 -o /dev/null -w "%{http_code}\n" "https://$h/" 2>&1; echo "curl exit code: $?"
    done
    echo "\$ curl -sS -m 10 -o /dev/null -w \"%{http_code}\" https://testnet.mirrornode.hedera.com/api/v1/network/nodes?limit=1"
    curl -sS -m 10 -o /dev/null -w "%{http_code}\n" "https://testnet.mirrornode.hedera.com/api/v1/network/nodes?limit=1" 2>&1; echo "curl exit code: $?"
  } > "$OUT/site-blocked-proof.txt" 2>&1
  cat "$OUT/site-blocked-proof.txt"
  SEQS="$3" "$ROOT/scripts/seal/run-five.sh" "$OUT"
' _ "$OUT" "$ROOT" "${SEQS:-}"
kill $DNS
