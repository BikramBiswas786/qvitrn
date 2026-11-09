/* eslint-disable no-undef -- fragment: concatenated after seal-core.mjs into tools/verify.mjs by build-verify.mjs */
// ---------------------------------------------------------------- CLI
const USAGE = `verify.mjs: check a q-vitrn/seal@1 batch seal using only a Hedera mirror node.

  node verify.mjs --seq <main-topic sequence> [--mirror URL] [--topic 0.0.x]
                  [--file path ...] [--proof file.proof.json ...] [--json]

  --mirror  mirror node base URL (default https://testnet.mirrornode.hedera.com)
  --topic   main topic id (default 0.0.11345042)
  --file    a file that must be fully covered by the seal (repeatable)
  --proof   a seal-proof@1 JSON to check against the root (repeatable)
  --json    print the report as JSON

Exit 0 only if every rule passes. Exit 1 on a failed rule (the code says which),
2 on bad usage or an unreachable mirror, 3 when the message predates seal@1.
Needs: npm i @noble/post-quantum@0.7.1 @noble/hashes@2.4.0 (Node 18+). It contacts
no host except the mirror you name; any other host is refused before connecting.`;

async function legacyReport(m, note) {
  const out = { schema: note?.v ?? "unknown", lattice: "not checked", gaps: [] };
  const mat = /^(0\.0\.\d+)\/(\d+)\/(\d+)\/(\d+\.\d+)$/.exec(String(note?.mat ?? ""));
  if (!mat) {
    out.gaps.push("no mirror witness (mat:) field");
  } else {
    const [, topic, first, total, validStart] = mat;
    const body = await m.get(`/api/v1/topics/${topic}/messages?sequencenumber=gte:${first}&limit=${Number(total) + 20}&order=asc`);
    const parts = [];
    for (const r of body?.messages ?? []) {
      const ci = r.chunk_info;
      if (ci?.initial_transaction_id?.transaction_valid_start === validStart && ci.total === Number(total)) parts[ci.number - 1] = b64(r.message);
    }
    if (parts.filter(Boolean).length !== Number(total)) out.lattice = "witness chunks not all on the mirror";
    else {
      const bytes = concat(...parts);
      const magic = utf8("q-vitrn/material@1\n");
      if (!eq(bytes.subarray(0, magic.length), magic)) out.lattice = "witness is not q-vitrn/material@1";
      else {
        const len = (bytes[magic.length] << 8) | bytes[magic.length + 1];
        const s = magic.length + 2;
        const msg = bytes.subarray(s, s + len);
        const pk = bytes.subarray(s + len, s + len + 1952);
        const sg = bytes.subarray(s + len + 1952);
        // anchor@1 commits to "q-vitrn/roster@1\n<sha384 pk>" and "q-vitrn/sigs@1\n<sha384 pk> <sha384 sig>".
        const pkOk = toHex(sha384(utf8(`q-vitrn/roster@1\n${toHex(sha384(pk))}`))) === note.pk;
        const sgOk = toHex(sha384(utf8(`q-vitrn/sigs@1\n${toHex(sha384(pk))} ${toHex(sha384(sg))}`))) === note.sig;
        let v = false;
        try {
          v = ml_dsa65.verify(sg, msg, pk);
        } catch {
          v = false;
        }
        out.lattice = v && pkOk && sgOk ? "ML-DSA-65 signature in the mirror witness verifies, and its pk/sig hashes match the note" : `witness check failed (verify=${v}, pk=${pkOk}, sig=${sgOk})`;
      }
    }
  }
  out.gaps.push(
    "signs a job/intent record, not SHA-384(domain || length || every file byte)",
    "no Merkle root or leaf list on the mirror (one record, no batch)",
    "public key travels inside the same witness; it was not announced in an earlier sequence",
    "commitment does not name profile, chunk range and key id in the seal@1 form",
  );
  return out;
}

async function main(argv) {
  const args = { mirror: "https://testnet.mirrornode.hedera.com", topic: "0.0.11345042", files: [], proofs: [], json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === "--mirror") args.mirror = v().replace(/\/+$/, "").replace(/\/api\/v1$/, "");
    else if (a === "--topic") args.topic = v();
    else if (a === "--seq") args.seq = v();
    else if (a === "--file") args.files.push(v());
    else if (a === "--proof") args.proofs.push(v());
    else if (a === "--json") args.json = true;
    else if (a === "-h" || a === "--help") {
      console.log(USAGE);
      return 0;
    } else throw new Error(`unknown argument ${a}`);
  }
  if (!/^[1-9]\d{0,11}$/.test(args.seq ?? "") || !/^0\.0\.\d+$/.test(args.topic)) {
    console.error(USAGE);
    return 2;
  }
  const { readFileSync } = await import("node:fs");
  const { basename } = await import("node:path");
  const files = args.files.map((p) => ({ name: basename(p), bytes: new Uint8Array(readFileSync(p)) }));
  const proofs = args.proofs.map((p) => JSON.parse(readFileSync(p, "utf8")));
  const print = (o) => console.log(args.json ? JSON.stringify(o, null, 2) : o.text);
  try {
    const r = await verifySeal({ mirror: args.mirror, topic: args.topic, seq: Number(args.seq), files, proofs });
    print({ ok: true, code: "PASS", seq: Number(args.seq), commitment: r.commitment, files: r.files, steps: r.steps, contacted: [...new Set(r.contacted.map((u) => new URL(u).origin))], text: ["PASS " + args.topic + "#" + args.seq, ...r.steps.map((s) => "  ok  " + s), "  hosts contacted: " + [...new Set(r.contacted.map((u) => new URL(u).origin))].join(", ")].join("\n") });
    return 0;
  } catch (err) {
    if (err instanceof SealError && err.code === "NOT_A_SEAL" && err.legacy) {
      const m = mirrorClient(args.mirror);
      const rep = await legacyReport(m, err.note).catch((e) => ({ schema: err.legacy, lattice: String(e.message ?? e), gaps: [] }));
      print({ ok: false, code: "LEGACY", detail: err.detail, legacy: rep, text: [`LEGACY ${args.topic}#${args.seq}: ${err.detail}`, `  lattice: ${rep.lattice}`, ...rep.gaps.map((g) => "  does not meet seal@1: " + g)].join("\n") });
      return 3;
    }
    if (err instanceof SealError) {
      const code = ["MIRROR_UNREACHABLE", "MIRROR_HTTP"].includes(err.code) ? 2 : 1;
      print({ ok: false, code: err.code, detail: err.detail, text: `FAIL ${err.code}: ${err.detail}` });
      return code;
    }
    print({ ok: false, code: "ERROR", detail: String(err?.message ?? err), text: `ERROR ${err?.message ?? err}` });
    return 2;
  }
}

const isMain = typeof process !== "undefined" && process.argv[1] && import.meta.url === (await import("node:url")).pathToFileURL(process.argv[1]).href;
if (isMain) main(process.argv.slice(2)).then((c) => process.exit(c));
