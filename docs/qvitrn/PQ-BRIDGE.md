# Equal-rail post-quantum bridge

Date: 18 November 2026. Test networks only. Test credit is not money.

Hedera, Starknet, and Midnight are equal legs. There is no ranking.

A bridge move:

1. Builds one intent: source, destination, the third rail, and an amount.
2. Seals that intent with ML-DSA-65 and checks the seal before any write.
3. Locks on the source, mints on the destination, and writes the same SHA-384 on the third rail.

Units stay native to each rail: Hedera QVUSD, Starknet QVUSD, Midnight tNIGHT. The shared thing is the digest, not a claim that the three tokens are the same asset on mainnet.

What this does not do: it is not a light client, it does not replace classical account keys, and it does not stop a stolen desk key. ML-DSA-65 is the NIST lattice signature on the intent. A changed byte fails that check.
