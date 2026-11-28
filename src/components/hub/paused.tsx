import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getWriteState } from "@/lib/qvitrn/fns";
import { PAUSED_BANNER, isWritePaused } from "@/lib/hub/paused.mjs";

type State = "paused" | "open" | "unknown";

/**
 * Reads the same rule as /ready (operator set, balance at or above the 5 HBAR reserve).
 * "unknown" means the balance could not be read: nothing is claimed either way.
 */
export function useWriteState(): State {
  const load = useServerFn(getWriteState);
  const [state, setState] = useState<State>("unknown");
  useEffect(() => {
    let live = true;
    void load()
      .then((status) => {
        if (live) setState(isWritePaused(status));
      })
      .catch(() => {
        if (live) setState("unknown");
      });
    return () => {
      live = false;
    };
  }, [load]);
  return state;
}

/** A status bar for hub pages. It renders nothing unless writing is paused. */
export function WritePausedBanner() {
  const state = useWriteState();
  return (
    <div role="status" aria-live="polite" data-testid="write-paused">
      {state === "paused" ? (
        <p id="write-paused-reason" className="border-b border-[#9a3412] bg-[#1a0d09] px-4 py-1.5 text-center font-mono text-[11px] text-[#ffd7b8]">
          {PAUSED_BANNER}
        </p>
      ) : null}
    </div>
  );
}
