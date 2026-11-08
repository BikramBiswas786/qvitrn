/*
 * Dual-mode randombytes for Falcon WASM:
 *  - production: Web Crypto / Node crypto.getRandomValues
 *  - KAT: NIST AES-256-CTR DRBG (same as PQClean test/common/nistkatrng.c)
 */
#include <stdint.h>
#include <stddef.h>
#include <string.h>
#include <assert.h>
#include <stdio.h>

#include "randombytes.h"
#include "aes.h"

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

static int kat_mode = 0;

typedef struct {
    uint8_t Key[32];
    uint8_t V[16];
    int reseed_counter;
} AES256_CTR_DRBG_struct;

static AES256_CTR_DRBG_struct DRBG_ctx;
static void AES256_CTR_DRBG_Update(const uint8_t *provided_data, uint8_t *Key, uint8_t *V);

static void AES256_ECB(uint8_t *key, uint8_t *ctr, uint8_t *buffer) {
    aes256ctx ctx;
    aes256_ecb_keyexp(&ctx, key);
    aes256_ecb(buffer, ctr, 1, &ctx);
    aes256_ctx_release(&ctx);
}

void falcon_wasm_nist_kat_init(uint8_t *entropy_input) {
    uint8_t seed_material[48];
    memcpy(seed_material, entropy_input, 48);
    memset(DRBG_ctx.Key, 0x00, 32);
    memset(DRBG_ctx.V, 0x00, 16);
    AES256_CTR_DRBG_Update(seed_material, DRBG_ctx.Key, DRBG_ctx.V);
    DRBG_ctx.reseed_counter = 1;
    kat_mode = 1;
}

void falcon_wasm_use_system_rng(void) {
    kat_mode = 0;
}

int falcon_wasm_kat_mode(void) {
    return kat_mode;
}

#ifdef __EMSCRIPTEN__
EM_JS(void, falcon_js_fill_random, (uint8_t *buf, size_t n), {
  const view = HEAPU8.subarray(buf, buf + n);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(view);
  } else if (typeof require !== 'undefined') {
    const nodeCrypto = require('crypto');
    const filled = nodeCrypto.randomBytes(n);
    view.set(filled);
  } else {
    throw new Error('No CSPRNG available for Falcon WASM');
  }
});
#endif

static int system_randombytes(uint8_t *buf, size_t n) {
#ifdef __EMSCRIPTEN__
    falcon_js_fill_random(buf, n);
    return 0;
#else
    /* Host build fallback: /dev/urandom */
    FILE *f = fopen("/dev/urandom", "rb");
    if (!f) return -1;
    size_t got = fread(buf, 1, n, f);
    fclose(f);
    return got == n ? 0 : -1;
#endif
}

static int kat_randombytes(uint8_t *buf, size_t n) {
    uint8_t block[16];
    size_t i = 0;

    while (n > 0) {
        for (int j = 15; j >= 0; j--) {
            if (DRBG_ctx.V[j] == 0xff) {
                DRBG_ctx.V[j] = 0x00;
            } else {
                DRBG_ctx.V[j]++;
                break;
            }
        }
        AES256_ECB(DRBG_ctx.Key, DRBG_ctx.V, block);
        if (n > 15) {
            memcpy(buf + i, block, 16);
            i += 16;
            n -= 16;
        } else {
            memcpy(buf + i, block, n);
            n = 0;
        }
    }
    AES256_CTR_DRBG_Update(NULL, DRBG_ctx.Key, DRBG_ctx.V);
    DRBG_ctx.reseed_counter++;
    return 0;
}

int randombytes(uint8_t *buf, size_t n) {
    if (kat_mode) return kat_randombytes(buf, n);
    return system_randombytes(buf, n);
}

static void AES256_CTR_DRBG_Update(const uint8_t *provided_data, uint8_t *Key, uint8_t *V) {
    uint8_t temp[48];

    for (int i = 0; i < 3; i++) {
        for (int j = 15; j >= 0; j--) {
            if (V[j] == 0xff) {
                V[j] = 0x00;
            } else {
                V[j]++;
                break;
            }
        }
        AES256_ECB(Key, V, temp + 16 * i);
    }
    if (provided_data != NULL) {
        for (int i = 0; i < 48; i++) {
            temp[i] ^= provided_data[i];
        }
    }
    memcpy(Key, temp, 32);
    memcpy(V, temp + 32, 16);
}
