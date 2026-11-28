import { getRequest } from "@tanstack/react-start/server";
import { OPERATOR_ID } from "@/lib/qvitrn/constants";
import { hubClientIp, hubIpLimiter, isHubJob, takeHubWrite } from "./limits.mjs";

/**
 * Per-address limit on hub writes. Returns the refusal text, or null when the write may go on.
 * Only hub-tool jobs paid by the shared operator account are counted; paid jobs are not.
 */
export async function guardHubWrite(job: unknown): Promise<string | null> {
  if (!isHubJob(job, OPERATOR_ID)) return null;
  let ip = "unknown";
  try {
    const request = getRequest();
    if (request) ip = hubClientIp(request);
  } catch {
    /* no request in scope: all such calls share the "unknown" bucket, which is the strict choice */
  }
  try {
    const result = await takeHubWrite(await hubIpLimiter(), ip);
    return result.ok ? null : result.detail;
  } catch {
    return "The hub write limit did not answer. Nothing was written.";
  }
}
