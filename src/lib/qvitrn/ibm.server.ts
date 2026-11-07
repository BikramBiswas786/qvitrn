export const IBM_FAILED_JOB_ID = "dbnhnloqtr0c73ad3vdg";
export const IBM_TRACKED_JOB_ID = "dbnipo0ou4as73b4ll9g";
export const IBM_BACKEND = "ibm_fez";
export const IBM_JOB_ID = IBM_TRACKED_JOB_ID;

/** Heron r2 basis. Textbook h and cx are not in this set. */
export const IBM_FEZ_BASIS = ["cz", "id", "rz", "sx", "x", "xslow"] as const;

const IBM_CRN =
  "crn:v1:bluemix:public:quantum-computing:us-east:a/7e59cc6d2f944868a3ab5c26f29b1085:52f4663b-6904-4679-882a-0694b99b9f94::";

export type IbmJobView = {
  ok: boolean;
  jobId: string;
  backend: string;
  status: string;
  counts: Record<string, number> | null;
  provesHardware: false;
  detail: string;
};

export const FAILED_JOB = {
  id: IBM_FAILED_JOB_ID,
  backend: IBM_BACKEND,
  status: "Failed",
  counts: null,
  provesHardware: false as const,
  resubmitted: false,
  basis: IBM_FEZ_BASIS,
  detail:
    "IBM error 1517. The instruction h is not in the ibm_fez basis. That circuit was not transpiled. This id was not resubmitted. Counts are null.",
};

function view(status: string, counts: Record<string, number> | null, detail: string, ok: boolean): IbmJobView {
  return { ok, jobId: IBM_TRACKED_JOB_ID, backend: IBM_BACKEND, status, counts, provesHardware: false, detail };
}

async function ibmHeaders(apiKey: string): Promise<{ ok: true; headers: Headers } | { ok: false; detail: string }> {
  const tokenResponse = await fetch("https://iam.cloud.ibm.com/identity/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "urn:ibm:params:oauth:grant-type:apikey",
      apikey: apiKey,
    }),
  });
  if (!tokenResponse.ok) return { ok: false, detail: `IBM identity returned ${tokenResponse.status}.` };
  const tokenBody = (await tokenResponse.json()) as { access_token?: string };
  if (!tokenBody.access_token) return { ok: false, detail: "IBM identity returned no token." };
  return {
    ok: true,
    headers: new Headers({
      Authorization: `Bearer ${tokenBody.access_token}`,
      "Service-CRN": process.env.IBM_QUANTUM_CRN?.trim() || IBM_CRN,
      "IBM-API-Version": "2026-04-15",
      Accept: "application/json",
      "User-Agent": "qvitrn/1",
    }),
  };
}

export async function readIbmJob(): Promise<IbmJobView> {
  const apiKey = process.env.IBM_QUANTUM_API_KEY?.trim();
  if (!apiKey) {
    return view(
      "unpolled",
      null,
      "IBM_QUANTUM_API_KEY is not set on this server. Status was not invented. The failed job was not resubmitted.",
      false,
    );
  }
  const auth = await ibmHeaders(apiKey);
  if (!auth.ok) return view("unknown", null, auth.detail, false);
  const jobResponse = await fetch(`https://quantum.cloud.ibm.com/api/v1/jobs/${IBM_TRACKED_JOB_ID}`, {
    headers: auth.headers,
  });
  if (!jobResponse.ok) return view("unknown", null, `IBM jobs returned ${jobResponse.status}.`, false);
  const job = (await jobResponse.json()) as { status?: string };
  const status = job.status ?? "unknown";
  if (status !== "Completed") {
    return view(status, null, "IBM has not returned counts for the transpiled job. Nothing from it is on the topic.", true);
  }
  const resultsResponse = await fetch(`https://quantum.cloud.ibm.com/api/v1/jobs/${IBM_TRACKED_JOB_ID}/results`, {
    headers: auth.headers,
  });
  if (!resultsResponse.ok) return view(status, null, `Results returned ${resultsResponse.status}.`, false);
  const results = (await resultsResponse.json()) as { results?: Array<{ data?: { counts?: Record<string, number> } }> };
  const counts = results.results?.[0]?.data?.counts ?? null;
  if (!counts) return view(status, null, "IBM marked the job completed and returned no counts.", false);
  return view(status, counts, "These counts are what IBM returned. They are not yet on the topic.", true);
}
