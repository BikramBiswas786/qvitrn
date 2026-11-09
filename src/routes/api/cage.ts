import { createFileRoute } from "@tanstack/react-router";
import { CAGE_HONESTY, checkCageWitness } from "@/lib/qvitrn/lattice-cage";
import { fromHex } from "@/lib/qvitrn/bytes";
import report from "../../../public/papers/lattice-cage.json";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export const Route = createFileRoute("/api/cage")({
  server: {
    handlers: {
      GET: async () => {
        const checked = checkCageWitness({
          message: report.message,
          publicKey: fromHex(report.pk),
          signature: fromHex(report.sig),
          toEvm: report.toEvm,
          amount: report.amount,
          nonce: report.nonce,
          leafHex: report.leaf,
        });
        return json({
          ok: checked.ok,
          detail: checked.ok ? "ML-DSA-65 matches the sealed leaf." : checked.detail,
          contractId: report.contractId,
          fileId: report.fileId,
          sequence: report.sequence,
          classicalDrain: report.classicalDrain.status,
          badLeaf: report.badLeaf.status,
          release: report.release.status,
          releaseTx: report.release.tx,
          cageAfter: report.release.cageAfter,
          replay: report.replay.status,
          adminRotate: report.adminRotate,
          onChainMldsa: false,
          baseLayerPostQuantum: false,
          honesty: CAGE_HONESTY,
        });
      },
    },
  },
});
