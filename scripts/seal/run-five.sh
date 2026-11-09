#!/usr/bin/env bash
# Run the five seal cases with tools/verify.mjs; save stdout+stderr and exit code per case.
#   scripts/seal/run-five.sh <out-dir>
set -u
OUT="$1"; MIRROR="https://testnet.mirrornode.hedera.com"
cd "$(dirname "$0")/../.."
mkdir -p "$OUT"
V=docs/qvitrn/seal-vectors/vectors.json
# SEQS="id:seq:expect ..." checks other seals instead of the five cases (e.g. seals made through /seal and /api/seal).
CASES="${SEQS:-a b c d e}"
for c in $CASES; do
  if [[ "$c" == *:* ]]; then IFS=: read -r id seq exp <<< "$c"; else
  id=$c
  seq=$(node -e "console.log(JSON.parse(require('fs').readFileSync('$V','utf8')).vectors['$id'].seq)")
  exp=$(node -e "console.log(JSON.parse(require('fs').readFileSync('$V','utf8')).vectors['$id'].expect)"); fi
  f="$OUT/$id-seq$seq.txt"
  { echo "\$ node tools/verify.mjs $MIRROR $seq"; echo "# case ($id), expected $exp, run $(date '+%Y-%m-%d %H:%M:%S %Z')"; node tools/verify.mjs "$MIRROR" "$seq" 2>&1; echo "exit code: $?"; } > "$f"
  echo "($id) #$seq expected $exp -> $(grep -E '^(PASS|FAIL|ERROR)' "$f" | head -1) [$(tail -1 "$f")]"
done | tee "$OUT/summary.txt"
