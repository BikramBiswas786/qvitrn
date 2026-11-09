/* eslint-disable no-undef -- fragment: concatenated after seal-core.mjs into tools/verify.mjs by build-verify.mjs */
// ---------------------------------------------------------------- CLI
const USAGE = `usage: node verify.mjs <mirror-url> <main-topic-sequence>
  e.g. node verify.mjs https://testnet.mirrornode.hedera.com 700
Checks the q-vitrn/seal@1 commitment at ${MAIN_TOPIC}#<sequence> against its witness on
${MATERIAL_TOPICS.join(" or ")}, reading only from the mirror. Allowed mirror hosts: ${MIRROR_ALLOWLIST.join(", ")}.
Exit 0 = PASS, 1 = a rule failed, 2 = usage error, refused host or mirror unreachable.
Needs Node 18+ and: npm i @noble/post-quantum@0.7.1 @noble/hashes@2.4.0`;

// Host allowlist for the whole process: any fetch to a host not on the list throws before connecting.
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  assertMirrorHost(url);
  return realFetch(input, init);
};

async function main(argv) {
  if (argv.length !== 2 || !/^[1-9]\d{0,11}$/.test(argv[1])) {
    console.error(USAGE);
    return 2;
  }
  const [mirror, seqText] = argv;
  const seq = Number(seqText);
  console.log(`verify.mjs q-vitrn/seal@1  mirror=${mirror}  seq=${MAIN_TOPIC}#${seq}`);
  try {
    const r = await verifySeal({ mirror, seq });
    for (const s of r.steps) console.log("  ok  " + s);
    const show = r.leaves.length <= 32 ? r.leaves : [...r.leaves.slice(0, 16), null, ...r.leaves.slice(-4)];
    console.log("  leaves (index, declared bytes, leaf):");
    for (const l of show) console.log(l ? `    ${String(l.index).padStart(4)}  ${String(l.length).padStart(9)}  ${l.leaf}` : "    …");
    console.log(`  hosts contacted: ${[...new Set(r.contacted.map((u) => new URL(u).host))].join(", ")} (${r.contacted.length} requests)`);
    console.log(`PASS ${MAIN_TOPIC}#${seq}`);
    return 0;
  } catch (err) {
    if (err instanceof SealError) {
      console.log(`FAIL ${err.code}: ${err.detail}`);
      return ["NON_MIRROR_HOST", "MIRROR_UNREACHABLE", "MIRROR_HTTP"].includes(err.code) ? 2 : 1;
    }
    console.log(`ERROR ${err?.message ?? err}`);
    return 2;
  }
}

main(process.argv.slice(2)).then((c) => process.exit(c));
