import { createServerFn } from "@tanstack/react-start";

export const getDesk = createServerFn({ method: "GET" }).handler(async () => {
  const { readDeskStatus } = await import("./ledger.server");
  return readDeskStatus();
});

export const anchorTrace = createServerFn({ method: "POST" })
  .validator((data: { intent: unknown; publicKeyHex: string; signatureHex: string }) => {
    if (!data || typeof data !== "object") throw new Error("Missing envelope.");
    if (typeof data.publicKeyHex !== "string" || typeof data.signatureHex !== "string") {
      throw new Error("Missing lattice material.");
    }
    return data;
  })
  .handler(async ({ data }) => {
    const { submitAnchor } = await import("./ledger.server");
    return submitAnchor(data);
  });
