#include "glue.h"
#include "falcon512_api.h"
#include "falcon1024_api.h"

int falcon512_keypair(uint8_t *pk, uint8_t *sk) {
    return PQCLEAN_FALCONPADDED512_CLEAN_crypto_sign_keypair(pk, sk);
}

int falcon512_sign(uint8_t *sig, size_t *siglen, const uint8_t *m, size_t mlen, const uint8_t *sk) {
    return PQCLEAN_FALCONPADDED512_CLEAN_crypto_sign_signature(sig, siglen, m, mlen, sk);
}

int falcon512_verify(const uint8_t *sig, size_t siglen, const uint8_t *m, size_t mlen, const uint8_t *pk) {
    return PQCLEAN_FALCONPADDED512_CLEAN_crypto_sign_verify(sig, siglen, m, mlen, pk);
}

int falcon1024_keypair(uint8_t *pk, uint8_t *sk) {
    return PQCLEAN_FALCONPADDED1024_CLEAN_crypto_sign_keypair(pk, sk);
}

int falcon1024_sign(uint8_t *sig, size_t *siglen, const uint8_t *m, size_t mlen, const uint8_t *sk) {
    return PQCLEAN_FALCONPADDED1024_CLEAN_crypto_sign_signature(sig, siglen, m, mlen, sk);
}

int falcon1024_verify(const uint8_t *sig, size_t siglen, const uint8_t *m, size_t mlen, const uint8_t *pk) {
    return PQCLEAN_FALCONPADDED1024_CLEAN_crypto_sign_verify(sig, siglen, m, mlen, pk);
}
