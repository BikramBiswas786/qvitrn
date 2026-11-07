#!/usr/bin/env node
// Poll one IBM Quantum job. Prints an HCS payload only when counts exist.
// Does not submit to Hedera. Does not resubmit a failed job.
import { createHash } from "node:crypto";

const jobId = process.argv[2] || "dbnipo0ou4as73b4ll9g";
const apiKey = process.env.IBM_QUANTUM_API_KEY?.trim();
const crn =
  process.env.IBM_QUANTUM_CRN?.trim() ||
  "crn:v1:bluemix:public:quantum-computing:us-east:a/7e59cc6d2f944868a3ab5c26f29b1085:52f4663b-6904-4679-882a-0694b99b9f94::";

if (!apiKey) {
  console.log(JSON.stringify({ ok: false, detail: "Set IBM_QUANTUM_API_KEY. No anchor." }));
  process.exit(1);
}

const tokenRes = await fetch("https://iam.cloud.ibm.com/identity/token", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
  body: new URLSearchParams({
    grant_type: "urn:ibm:params:oauth:grant-type:apikey",
    apikey: apiKey,
  }),
});
if (!tokenRes.ok) {
  console.log(JSON.stringify({ ok: false, detail: `IBM identity returned ${tokenRes.status}. No anchor.` }));
  process.exit(1);
}
const token = (await tokenRes.json()).access_token;
const headers = {
  Authorization: `Bearer ${token}`,
  "Service-CRN": crn,
  "IBM-API-Version": "2026-04-15",
  Accept: "application/json",
  "User-Agent": "qvitrn/1",
};
const jobRes = await fetch(`https://quantum.cloud.ibm.com/api/v1/jobs/${jobId}`, { headers });
if (!jobRes.ok) {
  console.log(JSON.stringify({ ok: false, detail: `IBM job returned ${jobRes.status}. No anchor.` }));
  process.exit(1);
}
const job = await jobRes.json();
const status = job.status ?? "unknown";
let counts = job.results?.counts ?? job.counts ?? null;
if (status === "Completed" && !counts) {
  const resultsRes = await fetch(`https://quantum.cloud.ibm.com/api/v1/jobs/${jobId}/results`, { headers });
  if (resultsRes.ok) {
    const results = await resultsRes.json();
    counts = results.counts ?? results.results?.[0]?.data?.counts ?? null;
  }
}
if (!counts) {
  console.log(
    JSON.stringify({
      ok: true,
      jobId,
      failedJobId: "dbnhnloqtr0c73ad3vdg",
      backend: job.backend?.name ?? job.backend ?? "ibm_fez",
      status,
      counts: null,
      provesHardware: false,
      anchor: null,
      detail: "No counts. The failed job was not resubmitted.",
    }),
  );
  process.exit(0);
}
const canonical = ["q-vitrn/qpu@1", jobId, status, JSON.stringify(counts)].join("\n");
const sha384 = createHash("sha384").update(canonical).digest("hex");
console.log(
  JSON.stringify({
    ok: true,
    jobId,
    status,
    counts,
    provesHardware: false,
    anchor: { topic: "0.0.11345042", message: canonical, sha384, submitted: false },
    detail: "Counts exist. This payload was not submitted.",
  }),
);
