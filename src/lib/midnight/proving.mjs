/**
 * Who builds a Compact proof.
 * 1AM exposes getProvingProvider and proves in the wallet (WASM).
 * Lace forwards to http://localhost:6300.
 * A remote URL is refused. The proof server sees private witnesses.
 */
import { isLocalProofServer } from "./proof-server.mjs";

/** @param {{ hasWalletProver?: boolean; proofServerUrl?: string }} input */
export function provingDecision({ hasWalletProver, proofServerUrl }) {
  if (hasWalletProver) {
    return {
      mode: "wallet",
      ok: true,
      line: "This wallet proves itself. 1AM does that with WASM. The witness stays in the wallet. Q-VITRN does not receive it.",
    };
  }
  if (isLocalProofServer(proofServerUrl)) {
    return {
      mode: "local",
      ok: true,
      line: "This wallet has no built-in prover. Lace needs proof server 9.0.2 at http://localhost:6300 on this machine.",
    };
  }
  return {
    mode: "refused",
    ok: false,
    line: "Remote proof server refused. It would see private inputs. Use 1AM, or run proof server 9.0.2 on localhost. A hosted server is only for a deploy job you control, never for user witnesses.",
  };
}
