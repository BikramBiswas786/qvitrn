#!/usr/bin/env node
/**
 * Stage 8: publish simulator-vs-hardware comparison.
 * Re-decodes IBM ibm_fez counts with bit 0 rightmost (Qiskit).
 * Does not rewrite sequence 29. Writes public/papers/stage8-binding.json and
 * anchors a NEW topic message via the external signer.
 */
import { createHash } from "node:crypto";
import { writeFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

if (process.env.STAGE8_ANCHOR !== "1") {
  console.error("refusing");
  process.exit(1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const stage3 = JSON.parse(readFileSync(join(root, "public/papers/stage3-binding.json"), "utf8"));

// Local Bell simulator (exact ideal |Φ+⟩): 500000 ppm on 00 and 11.
const simPpm = { "00": 500000, "01": 0, "10": 0, "11": 500000 };
const simProb = Object.fromEntries(
  Object.entries(simPpm).map(([k, v]) => [k, v / 1_000_000]),
);

// Hardware counts from ibm_fez job (bit 0 = rightmost character).
const hwCounts = stage3.counts; // {"00":53,"10":2,"11":45}
const shots = stage3.shots; // 100
const bases = ["00", "01", "10", "11"];
const hwProb = {};
for (const b of bases) hwProb[b] = (hwCounts[b] || 0) / shots;

// Total variation distance between simulator and hardware.
let sumAbs = 0;
for (const b of bases) sumAbs += Math.abs((simProb[b] || 0) - (hwProb[b] || 0));
const tvd = sumAbs / 2;

const binding = {
  v: "q-vitrn/stage8-binding@1",
  label: "simulator-vs-hardware comparison recorded",
  bitOrder: "qiskit get_counts, bit 0 rightmost",
  bitOrderEvidenceJob: "dbnlojgou4as73b4psk0",
  simulator: {
    circuit: "bell",
    ppm: simPpm,
    probabilities: simProb,
    priorSequence: 22,
  },
  hardware: {
    backend: stage3.backend,
    jobId: stage3.jobId,
    shots,
    counts: hwCounts,
    probabilities: hwProb,
    priorSequence: 29,
    ibmFinishedAt: stage3.ibmFinishedAt,
  },
  totalVariationDistance: tvd,
  tvdExact: "0.05",
  provesHardware: false,
  note: "TVD between local Bell simulator and ibm_fez counts. Different measurements; comparison only.",
};

const outPath = join(root, "public/papers/stage8-binding.json");
const json = `${JSON.stringify(binding, null, 2)}\n`;
writeFileSync(outPath, json);
const sha384 = createHash("sha384").update(json).digest("hex");

const note = JSON.stringify({
  v: "q-vitrn/stage@2",
  stage: 8,
  path: "sim-vs-hw",
  sha384,
  tvd: "0.05",
  provesHardware: false,
  bitOrder: "bit 0 rightmost",
  priorSequences: [22, 29],
  label: "simulator-vs-hardware comparison recorded",
});
if (Buffer.byteLength(note) > 1024) {
  console.error("note too long", Buffer.byteLength(note));
  process.exit(1);
}

const url = (process.env.SIGNER_URL || "http://127.0.0.1:8787").replace(/\/$/, "");
const token = process.env.SIGNER_TOKEN || "";
const headers = { "content-type": "application/json" };
if (token) headers.authorization = `Bearer ${token}`;

const res = await fetch(`${url}/submit-topic`, {
  method: "POST",
  headers,
  body: JSON.stringify({ message: note }),
});
const body = await res.json();
console.log(JSON.stringify({ bindingPath: "public/papers/stage8-binding.json", sha384, tvd, anchor: body }));
if (!body.ok) process.exit(1);
