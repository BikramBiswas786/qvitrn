import { useEffect, useState, type ReactNode } from "react";

/** Mode picker: desk test wallet (default) or a second real wallet (two-wallet). */
export function PartyMode({ role, children }: { role: string; children: ReactNode }) {
  const [mode, setMode] = useState<"desk" | "two">("desk");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("mode") === "two") setMode("two");
  }, []);
  return (
    <div className="mt-6">
      <fieldset className="flex flex-wrap gap-4 font-mono text-xs" data-testid="party-mode">
        <legend className="mb-1 text-muted">Who plays the {role}?</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name="party-mode" checked={mode === "desk"} onChange={() => setMode("desk")} /> Desk test wallet (default, below)
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="party-mode" data-testid="party-mode-two" checked={mode === "two"} onChange={() => setMode("two")} /> A second real wallet (two-wallet mode)
        </label>
      </fieldset>
      {mode === "two" ? children : null}
    </div>
  );
}
