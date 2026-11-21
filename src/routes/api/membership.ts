import { createFileRoute } from "@tanstack/react-router";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

/** SHA-256 membership rehearsal. Not a deployed Compact circuit. */
export const Route = createFileRoute("/api/membership")({
  server: {
    handlers: {
      GET: async () =>
        json({
          ok: true,
          standard: "qvitrn/member-rehearsal/sha256/v1",
          chainChecked: false,
          deployed: false,
          depth: 8,
          op: "POST { leaf, root, nullifier, path: [{ side: 'L' | 'R', sibling }], spent?: string[] }",
          detail: "SHA-256 rehearsal, not on-chain. The Compact source compiles with toolchain 0.36.1 and has no Preview address. A proof server on localhost:6300 does not by itself submit this circuit.",
        }),
      POST: async ({ request }) => {
        if (Number(request.headers.get("content-length") ?? 0) > 64_000) return json({ ok: false, chainChecked: false, detail: "Body too large." }, 413);
        let body: { leaf?: string; root?: string; nullifier?: string; path?: { side?: string; sibling?: string }[]; spent?: unknown };
        try {
          body = await request.json();
        } catch {
          return json({ ok: false, chainChecked: false, detail: "Send JSON." }, 400);
        }
        const spent = new Set(Array.isArray(body.spent) ? body.spent.filter((item): item is string => typeof item === "string") : []);
        const { checkMembershipPack } = await import("@/seats/midnight/lib/membership.mjs");
        const checked = await checkMembershipPack(body, spent);
        return json(checked, checked.ok ? 200 : 422);
      },
    },
  },
});
