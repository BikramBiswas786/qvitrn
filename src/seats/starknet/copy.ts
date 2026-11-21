/** Every Starknet seat sentence in one place. No Midnight or Hedera wording here. */
export const STARKNET_COPY = {
  seatLine: "Person 2 · Starknet Sepolia · ML-DSA-65 signed in this browser · the desk account submits · not mainnet · ",
  shellRun: "Person 2 · Starknet Sepolia. Each record is signed in this browser with ML-DSA-65; the server checks the signature, then the desk account writes the digest and the signature binding on Sepolia. The secret key never leaves this browser. Not mainnet.",
  deskPrivacy:
    "This Starknet desk signs each record in this browser with ML-DSA-65 and sends only the public key and the signature. The Sepolia desk account then writes the digest and a hash binding it to that signature as two readable Approval events. No token moves. It does not call any other chain.",
  anchorHelp:
    "These buttons ask Starknet Sepolia only. Each press is signed in this browser with ML-DSA-65 over the exact digest, verified by the server, and written as readable Approval events on the Sepolia QVUSD rail (value = digest, then the signature binding). No token moves. The seal paragraph stays in this browser; it is not sent on chain.",
  archive:
    "On Starknet each record pressed on this desk carries an ML-DSA-65 signature made in this browser. The digest and the hash of that signature are readable on Sepolia. The category-5 pairs above are separate and are not written on chain.",
  noteOk: (tx: string, digest: string) => `Starknet Sepolia transaction ${tx}. Digest ${digest} is readable in the Approval events. No token moved.`,
  noteFail: (detail: string) => `Starknet Sepolia did not record this. ${detail}`,
  sessionNeeded: "Live Starknet writes need the Person 2 desk code once per browser session. Without it every press is a signed dry run.",
  bridgeHidden: "Starknet is not a bridge rail.",
} as const;
