# @qvitrn/falcon-wasm

PQClean **Falcon-padded-512** and **Falcon-padded-1024** (`clean`, constant-time, portable) compiled to WebAssembly for Q-VITRN.

## Honesty (read this)

| Claim | Reality |
|---|---|
| Algorithm | NIST Round-3 **Falcon** (padded signature encoding) |
| Source | [PQClean](https://github.com/PQClean/PQClean) `crypto_sign/falcon-padded-{512,1024}/clean` |
| FIPS 206 FN-DSA | **Not yet.** FIPS 206 was unpublished/draft as of Nov 2026. This package must be revisited when FN-DSA is final — encodings or APIs may differ. |
| Sizes | Falcon-512: pk **897**, sk **1281**, sig **666** (padded). Falcon-1024: pk **1793**, sk **2305**, sig **1280** (padded). |

## API

```js
import { loadFalcon, FALCON_512, FALCON_1024 } from "@qvitrn/falcon-wasm";

const falcon = await loadFalcon();
const { publicKey, secretKey } = falcon.keygen(512); // or 1024
const sig = falcon.sign(secretKey, messageBytes, 512);
const ok = falcon.verify(publicKey, messageBytes, sig, 512);
```

## Build WASM

```bash
# needs emscripten (emcc) on PATH
npm run build:wasm
```

Prebuilt `dist/falcon.wasm` is committed so Vercel serverless does not need emcc.

## Tests

```bash
npm test
```

Runs PQClean NIST KAT replay (`.rsp` files whose SHA-256 match `META.yml`) plus random round-trips and tamper checks.
