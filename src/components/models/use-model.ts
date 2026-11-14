import { useEffect, useState } from "react";
import { DEFAULT_MODEL, MODEL_KEY, readModel, writeModel, type Model } from "@/lib/models/models.mjs";

const EVENT = "qv-model-change";

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** The picked model, shared by every page in this browser. A preference only: nothing secret is stored. */
export function useModel(): [Model, (next: Model) => void] {
  const [model, setModelState] = useState<Model>(DEFAULT_MODEL);
  useEffect(() => {
    setModelState(readModel(storage()));
    const onChange = () => setModelState(readModel(storage()));
    const onStorage = (event: StorageEvent) => {
      if (event.key === MODEL_KEY) onChange();
    };
    window.addEventListener(EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  const setModel = (next: Model) => {
    const saved = writeModel(storage(), next);
    if (!saved.ok) return;
    setModelState(saved.model);
    window.dispatchEvent(new Event(EVENT));
  };
  return [model, setModel];
}
