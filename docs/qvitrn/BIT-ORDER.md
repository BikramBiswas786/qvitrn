# Stage 8 bit-order note

Status of Stage 8 stays **partial**. This file is documentation only. It does not change the stage board.

## Two measurements, labeled

- **Sequence 22** — local Bell tape from the desk simulator: 500000 ppm on `00` and on `11`.
- **Sequence 29** — IBM `ibm_fez` job `dbnipo0ou4as73b4ll9g`, 100 shots, counts 53 on `00`, 45 on `11`, 2 on `10` (binding in `public/papers/stage3-binding.json`).

Those are different distributions. No credential is issued that pretends they are the same result.

## Bit 0 is rightmost

A separate ibm_fez job `dbnlojgou4as73b4psk0` prepared `X` on qubit 0 and measured both qubits. Dominant count string was `01` (97 of 100). Under Qiskit’s `get_counts` convention that means **bit 0 is the rightmost character** in the decoded count string (little-endian / Qiskit).

Do not rewrite sequence 29. If hardware bits are re-decoded later, publish a new binding file and a new sequence.

`provesHardware` remains **false**.
