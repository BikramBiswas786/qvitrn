export const CIRCUITS = ["bell", "deutsch", "ghz", "maxcut"] as const;
export type CircuitId = (typeof CIRCUITS)[number];

export const MAX_QUBITS = 3;

type Amp = { re: number; im: number };

export type Gate =
  | { op: "H" | "X" | "Rx"; q: number; angle?: number }
  | { op: "CX"; c: number; t: number }
  | { op: "ZZ"; a: number; b: number; angle: number };

export type Experiment = {
  id: CircuitId;
  qubits: number;
  gates: Gate[];
  label: string;
  claim: string;
  outcome: string;
  ppm: number[];
  note: string;
};

const H_SCALE = Math.SQRT1_2;

function blank(n: number): Amp[] {
  const state = Array.from({ length: 1 << n }, () => ({ re: 0, im: 0 }));
  state[0] = { re: 1, im: 0 };
  return state;
}

function apply1(state: Amp[], q: number, mix: (a0: Amp, a1: Amp) => [Amp, Amp]): Amp[] {
  const bit = 1 << q;
  const next = state.map((amp) => ({ re: amp.re, im: amp.im }));
  for (let i = 0; i < state.length; i += 1) {
    if ((i & bit) !== 0) continue;
    const j = i | bit;
    const [b0, b1] = mix(state[i], state[j]);
    next[i] = b0;
    next[j] = b1;
  }
  return next;
}

function hadamard(a0: Amp, a1: Amp): [Amp, Amp] {
  return [
    { re: H_SCALE * (a0.re + a1.re), im: H_SCALE * (a0.im + a1.im) },
    { re: H_SCALE * (a0.re - a1.re), im: H_SCALE * (a0.im - a1.im) },
  ];
}

function pauliX(a0: Amp, a1: Amp): [Amp, Amp] {
  return [
    { re: a1.re, im: a1.im },
    { re: a0.re, im: a0.im },
  ];
}

function rotateX(angle: number): (a0: Amp, a1: Amp) => [Amp, Amp] {
  const c = Math.cos(angle / 2);
  const s = Math.sin(angle / 2);
  return (a0, a1) => [
    { re: c * a0.re + s * a1.im, im: c * a0.im - s * a1.re },
    { re: s * a0.im + c * a1.re, im: -s * a0.re + c * a1.im },
  ];
}

function cnot(state: Amp[], control: number, target: number): Amp[] {
  const cbit = 1 << control;
  const tbit = 1 << target;
  const next = state.map((amp) => ({ re: amp.re, im: amp.im }));
  for (let i = 0; i < state.length; i += 1) {
    if ((i & cbit) === 0 || (i & tbit) !== 0) continue;
    const j = i | tbit;
    next[i] = { re: state[j].re, im: state[j].im };
    next[j] = { re: state[i].re, im: state[i].im };
  }
  return next;
}

function phaseZZ(state: Amp[], a: number, b: number, angle: number): Amp[] {
  const half = angle / 2;
  const agree = { re: Math.cos(-half), im: Math.sin(-half) };
  const differ = { re: Math.cos(half), im: Math.sin(half) };
  const abit = 1 << a;
  const bbit = 1 << b;
  return state.map((amp, i) => {
    const phase = (i & abit) === 0 === ((i & bbit) === 0) ? agree : differ;
    return {
      re: phase.re * amp.re - phase.im * amp.im,
      im: phase.re * amp.im + phase.im * amp.re,
    };
  });
}

export function applyGate(state: Amp[], gate: Gate): Amp[] {
  if (gate.op === "H") return apply1(state, gate.q, hadamard);
  if (gate.op === "X") return apply1(state, gate.q, pauliX);
  if (gate.op === "Rx") return apply1(state, gate.q, rotateX(gate.angle ?? 0));
  if (gate.op === "CX") return cnot(state, gate.c, gate.t);
  if (gate.op === "ZZ") return phaseZZ(state, gate.a, gate.b, gate.angle);
  throw new Error("Unknown gate.");
}

export function probabilitiesPpm(state: Amp[]): number[] {
  const scaled = state.map((amp) => Math.round((amp.re * amp.re + amp.im * amp.im) * 1_000_000));
  let drift = 1_000_000;
  let peak = 0;
  for (let i = 0; i < scaled.length; i += 1) {
    drift -= scaled[i];
    if (scaled[i] > scaled[peak]) peak = i;
  }
  scaled[peak] += drift;
  return scaled;
}

function program(id: CircuitId): { qubits: number; gates: Gate[] } {
  if (id === "bell") {
    return { qubits: 2, gates: [{ op: "H", q: 0 }, { op: "CX", c: 0, t: 1 }] };
  }
  if (id === "deutsch") {
    return {
      qubits: 2,
      gates: [
        { op: "X", q: 1 },
        { op: "H", q: 0 },
        { op: "H", q: 1 },
        { op: "CX", c: 0, t: 1 },
        { op: "H", q: 0 },
      ],
    };
  }
  if (id === "ghz") {
    return {
      qubits: 3,
      gates: [
        { op: "H", q: 0 },
        { op: "CX", c: 0, t: 1 },
        { op: "CX", c: 0, t: 2 },
      ],
    };
  }
  const gamma = 0.8;
  const beta = 0.4;
  return {
    qubits: 3,
    gates: [
      { op: "H", q: 0 },
      { op: "H", q: 1 },
      { op: "H", q: 2 },
      { op: "ZZ", a: 0, b: 1, angle: gamma },
      { op: "ZZ", a: 1, b: 2, angle: gamma },
      { op: "ZZ", a: 0, b: 2, angle: gamma },
      { op: "Rx", q: 0, angle: beta },
      { op: "Rx", q: 1, angle: beta },
      { op: "Rx", q: 2, angle: beta },
    ],
  };
}

const COPY: Record<CircuitId, { label: string; claim: string; note: string }> = {
  bell: {
    label: "Bell pair",
    claim: "Two amplitudes, equal weight, on |00> and |11>.",
    note: "Entanglement on two qubits. A laptop can recompute this exactly.",
  },
  deutsch: {
    label: "Deutsch bit",
    claim: "Balanced oracle. The data qubit should land on 1.",
    note: "One query distinguishes a balanced bit from a constant one.",
  },
  ghz: {
    label: "GHZ parity",
    claim: "Weight only on |000> and |111>.",
    note: "A three-qubit parity check. Still small enough to rerun.",
  },
  maxcut: {
    label: "Triangle cut",
    claim: "One-layer QAOA on a triangle. The cut value is an expectation, not a sample.",
    note: "Angles are fixed: gamma 0.8, beta 0.4. Same code, same number.",
  },
};

export function isCircuit(value: string): value is CircuitId {
  return (CIRCUITS as readonly string[]).includes(value);
}

export function runCircuit(id: CircuitId): Experiment {
  const { qubits, gates } = program(id);
  if (qubits > MAX_QUBITS) {
    throw new Error("Circuit is above the recomputation ceiling.");
  }
  let state = blank(qubits);
  for (const gate of gates) state = applyGate(state, gate);
  const ppm = probabilitiesPpm(state);
  const copy = COPY[id];
  return {
    id,
    qubits,
    gates,
    label: copy.label,
    claim: copy.claim,
    note: copy.note,
    ppm,
    outcome: ppm.join(","),
  };
}

export function gateLabel(gate: Gate): string {
  if (gate.op === "H" || gate.op === "X") return `${gate.op} ${gate.q}`;
  if (gate.op === "Rx") return `Rx ${gate.q}`;
  if (gate.op === "CX") return `CX ${gate.c}→${gate.t}`;
  if (gate.op === "ZZ") return `ZZ ${gate.a},${gate.b}`;
  return gate.op;
}

export function basisLabel(index: number, qubits: number): string {
  let bits = "";
  for (let q = qubits - 1; q >= 0; q -= 1) bits += (index >> q) & 1 ? "1" : "0";
  return `|${bits}>`;
}

const TRIANGLE_CUT = [0, 2, 2, 2, 2, 2, 2, 0];

export function expectationMicro(id: CircuitId, ppm: number[]): number | null {
  if (id !== "maxcut") return null;
  let sum = 0;
  for (let i = 0; i < ppm.length; i += 1) sum += ppm[i] * TRIANGLE_CUT[i];
  return sum;
}
