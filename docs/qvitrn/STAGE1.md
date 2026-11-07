# Stage 1

The three gaps, and what happened to each.

## The portal could mint alone

The supply key and the admin key were the operator's single ECDSA key. They are now a 2-of-2 list: `0.0.10015230` and `0.0.10729772`. A mint signed only by the operator, transaction `0.0.10015230@1794071859.591295012`, came back `INVALID_SIGNATURE`. The portal cannot mint, and it cannot put the old key back, unless both keys sign.

This is not two independent parties. Both keys are known to this desk.

## A paid movement had not been signed by the payer

`0.0.10729772` signed a transfer of 1 QVUSD to `0.0.10728892`. The signature recovered to that account's mirror key. The transfer is `0.0.10729772@1794071856.470966729`. No mint was involved. The balances moved from 1113050 to 1113049, and from 11 to 12. Sequence 31 is the note.

The website route no longer mints. A paid stamp still has to carry the payee's `personal_sign`, and even then the route only anchors. It does not create tokens.

## The operator key is still an environment variable

This one is not fixed. There is no cloud KMS on this account. AWS KMS can hold a secp256k1 key (`ECC_SECG_P256K1`) and sign a 32-byte hash without returning the key. That is the actual next step, and it needs an AWS account. A config file would not remove the key.

Until that exists, stage 1 stays partial. The topic note says `kms: false`.
