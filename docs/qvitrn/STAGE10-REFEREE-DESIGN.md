# Stage 10 referee design (design only)

**Do not deploy this contract from this note.** The current Stage 10 path is the bond vault `0.0.11354662` (2-of-3: operator, `0.0.10728892`, `0.0.10729772`) holding 10000 QVUSD, plus sequence 34 naming an omitted leaf. A slash today requires a non-desk co-sign after a human reads sequence 34. The desk does not slash itself.

A later referee, if built and tested on testnet, is a **new stage**, not a recolor of the current vault.

## Goal

Hold a bond so a caller who proves a receipt’s Merkle claim fails can be paid from that bond, and a caller who cannot prove failure is paid nothing.

## Required shape

1. **Bond held by the contract.** Not by an account the desk can empty alone.
2. **Root committed to the contract** at lock time (the SHA-384 Merkle root the receipt claims).
3. **Caller submits:**
   - an operator-signed receipt (fee-clerk signature over the canonical receipt bytes), and
   - a Merkle proof for a named leaf against the committed root.
4. **Pay only if the proof fails** — i.e. the leaf cannot be shown inside the committed root under the published sorted-pair fold. A successful proof means no slash payment.
5. **Reject** any design that pays when “any two hashes differ,” or that pays on a bare string inequality without a failed inclusion proof against the committed root.

## Explicit rejects

- A contract that pays whenever `claimedRoot != observedRoot` with no Merkle check.
- A contract that lets the operator slash without an outside key.
- Moving the current vault’s 10000 QVUSD into a contract without a non-desk signature on that move.
- Calling the current vault “the referee” without the above checks.

## Testnet plan (future)

1. Publish the exact sorted-pair fold and domain labels the contract will use.
2. Deploy on testnet with a tiny bond funded by a throwaway account.
3. Case A: valid proof → call reverts / pays 0.
4. Case B: omitted leaf / failed proof → pays the configured slash amount once.
5. Case C: replay / second call → refused.
6. Only after those receipts exist on the mirror may a later stage cite this referee.

## Current Stage 10 test (unchanged)

The mirror must show the bond moving, and one signature on that move must not be a desk key. Until then Stage 10 stays **partial**.
