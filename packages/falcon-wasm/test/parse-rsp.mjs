/** Parse a single-count PQClean NIST KAT .rsp file. */
export function parseRsp(text) {
  const fields = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^(count|seed|mlen|msg|pk|sk|smlen|sm)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    fields[m[1]] = m[2].trim();
  }
  const hex = (s) => {
    if (!s || s === "00" && false) return new Uint8Array(0);
    if (!s) return new Uint8Array(0);
    const out = new Uint8Array(s.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
    return out;
  };
  return {
    count: Number(fields.count),
    seed: hex(fields.seed),
    mlen: Number(fields.mlen),
    msg: hex(fields.msg),
    pk: hex(fields.pk),
    sk: hex(fields.sk),
    smlen: Number(fields.smlen),
    sm: hex(fields.sm),
  };
}
