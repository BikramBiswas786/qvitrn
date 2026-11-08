#ifndef FALCON_WASM_GLUE_H
#define FALCON_WASM_GLUE_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Sizes (PQClean Falcon-padded clean) */
#define FALCON512_PK_BYTES  897
#define FALCON512_SK_BYTES  1281
#define FALCON512_SIG_BYTES 666
#define FALCON1024_PK_BYTES  1793
#define FALCON1024_SK_BYTES  2305
#define FALCON1024_SIG_BYTES 1280

void falcon_wasm_nist_kat_init(uint8_t *entropy_input /* 48 bytes */);
void falcon_wasm_use_system_rng(void);
int falcon_wasm_kat_mode(void);

int falcon512_keypair(uint8_t *pk, uint8_t *sk);
int falcon512_sign(uint8_t *sig, size_t *siglen, const uint8_t *m, size_t mlen, const uint8_t *sk);
int falcon512_verify(const uint8_t *sig, size_t siglen, const uint8_t *m, size_t mlen, const uint8_t *pk);

int falcon1024_keypair(uint8_t *pk, uint8_t *sk);
int falcon1024_sign(uint8_t *sig, size_t *siglen, const uint8_t *m, size_t mlen, const uint8_t *sk);
int falcon1024_verify(const uint8_t *sig, size_t siglen, const uint8_t *m, size_t mlen, const uint8_t *pk);

#ifdef __cplusplus
}
#endif
#endif
