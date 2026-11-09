/**
 * Threshold ML-DSA (ePrint 2026/013 Go PoC, vendored CIRCL fork) compiled to WebAssembly.
 * Runs every party's share in this browser: a real T-of-N threshold signature with
 * FIPS-204 wire format, but all parties are simulated in one tab (testnet demo).
 */
type Go = { importObject: WebAssembly.Imports; run: (i: WebAssembly.Instance) => Promise<void> };
let ready: Promise<(cmd: string, payload: string) => string> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if ((globalThis as { Go?: unknown }).Go) return resolve();
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Could not load the WebAssembly runtime."));
    document.head.appendChild(s);
  });
}

export function thresholdWasm(): Promise<(cmd: string, payload: string) => string> {
  if (!ready) {
    ready = (async () => {
      await loadScript("/wasm/wasm_exec.js");
      const GoCtor = (globalThis as unknown as { Go: new () => Go }).Go;
      const go = new GoCtor();
      const res = await fetch("/wasm/qv-threshold.wasm");
      const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), go.importObject);
      void go.run(instance);
      for (let i = 0; i < 50 && !(globalThis as { qvThreshold?: unknown }).qvThreshold; i++) await new Promise((r) => setTimeout(r, 20));
      const fn = (globalThis as unknown as { qvThreshold?: (c: string, p: string) => string }).qvThreshold;
      if (!fn) throw new Error("The threshold module did not start.");
      return fn;
    })();
    ready.catch(() => {
      ready = null;
    });
  }
  return ready;
}

export type ThresholdKeygen = { pkHex: string; shareHex: string[]; level: number; t: number; n: number };
export type ThresholdSign = { signatureHex: string; roundTranscripts: { round1Hash: string; round2Hash: string; round3Hash: string; roundsRoot: string } };

function parse<T>(text: string): T {
  const v = JSON.parse(text) as T & { error?: string };
  if (v.error) throw new Error(`Threshold: ${v.error}`);
  return v;
}

export async function thresholdKeygen(level = 65, t = 2, n = 3): Promise<ThresholdKeygen> {
  const fn = await thresholdWasm();
  return parse<ThresholdKeygen>(fn("keygen", `${level},${t},${n}`));
}

export async function thresholdSign(kg: ThresholdKeygen, active: number[], messageHex: string): Promise<ThresholdSign> {
  const fn = await thresholdWasm();
  return parse<ThresholdSign>(fn("sign-json", JSON.stringify({ level: kg.level, pkHex: kg.pkHex, shareHex: kg.shareHex, active, messageHex, maxRetries: 5000 })));
}
