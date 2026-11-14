import { Link } from "@tanstack/react-router";
import { MODELS, modelStatusCopy, type Model } from "@/lib/models/models.mjs";
import { useModel } from "./use-model";

export const MODEL_LABELS: Record<Model, { name: string; line: string }> = {
  classic: { name: "Classic", line: "ML-DSA-65 seal pinned on the ledger. Checkable by anyone from a public mirror." },
  new: { name: "New", line: "Category-5 pair: ML-DSA-87 and SLH-DSA-SHA2-256f, checked against your trust root. No ledger." },
  both: { name: "Both", line: "Make each one separately and see two verdicts side by side." },
  hybrid: { name: "Hybrid", line: "One receipt. The pair signs the ledger seal. It passes only when both halves pass." },
};

/** Pick a model. The stored preference is separate from the fresh-install default. */
export function ModelSelector({ where }: { where: string }) {
  const [model, setModel] = useModel();
  const status = modelStatusCopy(model);
  return (
    <fieldset className="mt-4 border border-line bg-surface px-3 py-2" data-testid={`model-selector-${where}`}>
      <legend className="px-1 font-mono text-xs">
        Model · <Link to="/models" className="underline">what these mean</Link>
      </legend>
      <div className="flex flex-wrap gap-3">
        {MODELS.map((name) => (
          <label key={name} className="flex min-h-11 cursor-pointer items-center gap-2 font-mono text-xs" title={MODEL_LABELS[name].line}>
            <input type="radio" name={`qv-model-${where}`} value={name} checked={model === name} onChange={() => setModel(name)} data-testid={`model-${name}`} />
            {MODEL_LABELS[name].name}
          </label>
        ))}
      </div>
      <p className="mt-1 text-xs text-muted" data-testid="model-default-line">{status.defaultLine}</p>
      <p className="mt-1 text-xs" data-testid="model-line">{status.activeLine} {MODEL_LABELS[model].line}</p>
    </fieldset>
  );
}
