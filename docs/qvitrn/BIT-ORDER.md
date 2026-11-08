# Stage 8 bit-order note

Status of Stage 8 is **live** as a simulator-vs-hardware comparison recorded (not as proof the tapes are the same).

## Two measurements, labeled

- **Sequence 22** — local Bell tape from the desk simulator: 500000 ppm on `00` and on `11`.
- **Sequence 29** — IBM `ibm_fez` job `dbnipo0ou4as73b4ll9g`, 100 shots, counts 53 on `00`, 45 on `11`, 2 on `10` (binding in `public/papers/stage3-binding.json`).

## Bit 0 is rightmost

A separate ibm_fez job `dbnlojgou4as73b4psk0` prepared `X` on qubit 0 and measured both qubits. Dominant count string was `01` (97 of 100). Under Qiskit’s `get_counts` convention that means **bit 0 is the rightmost character** in the decoded count string (little-endian / Qiskit).

Sequence 29 was not rewritten. The comparison is in `public/papers/stage8-binding.json`, anchored as **Sequence 45**.

## TVD

Total variation distance between the local simulator distribution and the hardware counts is **0.05** (exact).

`provesHardware` remains **false**.
