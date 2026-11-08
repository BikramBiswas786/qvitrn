# Stage 1

Status: **live** (signer type: desk-held external signer). Caveats below.

## The portal could mint alone — fixed

The supply key and the admin key are a 2-of-2 list: `0.0.10015230` and `0.0.10729772`. A mint signed only by the operator returned `INVALID_SIGNATURE`. The stamp route does not mint.

## A paid movement signed by the payer — done

`0.0.10729772` signed a transfer of 1 QVUSD (sequence 31 era). Paid stamps still require the payee's `personal_sign`; the route only anchors.

## Operator key out of the main publish path — closest real version

`scripts/signer-service.mjs` is a desk-held external signer process. It alone holds `HEDERA_OPERATOR_KEY`. The main app (or a script) sends the topic message body over HTTP (`POST /submit-topic`) or raw bytes (`POST /sign-bytes`) and receives a signature or a submitted transaction. Auth is `SIGNER_TOKEN`.

Evidence on the mirror:

| Field | Value |
| --- | --- |
| Sequence | **44** |
| Tx | `0.0.10015230@1794101223.948088368` |
| Path | `external-signer` |
| Signer type | desk-held external signer |
| kms | false |

App wiring: `src/lib/qvitrn/operator-signer.server.ts` prefers `HEDERA_SIGNER_URL` for topic submits. It never uses AWS `ECDSA_SHA_256`.

### Caveat (honest)

File-create and some transfer routes in the main Vercel app still need `HEDERA_OPERATOR_KEY` in that environment (the external signer covers topic submit and raw body signing, not every SDK client call yet). Removing the key from Vercel entirely would break those routes until they are also moved behind the signer. Stage 1 is live with that caveat stated.

Run locally:

```bash
HEDERA_OPERATOR_KEY=… SIGNER_TOKEN=… node scripts/signer-service.mjs
STAGE1_SIGNER_ANCHOR=1 SIGNER_URL=http://127.0.0.1:8787 SIGNER_TOKEN=… node scripts/stage1-external-anchor.mjs
```
