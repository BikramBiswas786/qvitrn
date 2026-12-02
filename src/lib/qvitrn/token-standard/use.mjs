import { writeFileSync } from "node:fs";
import { assetFamily } from "./assets.mjs";
import { revFamily } from "./rev.mjs";

const family = assetFamily();
const rev = revFamily();
const lines = [
  "Q-VITRN asset family. Enforcement: application. Compact does not verify ML-DSA-65.",
  "",
  "Why a bank uses the fungible profile",
  family.why.bank,
  "",
  "Why an artist or an NFT project uses qvitrn-nft-1",
  family.why.artist,
  `Minted: ${family.nft.minted}. One signature: ${family.nft.oneSignature}. Transferred: ${family.nft.transferred}.`,
  "",
  "Why a lab, a journalist, or an activist uses qvitrn-data-1",
  family.why.lab,
  family.why.journalist,
  `Anchored: ${family.data.anchored}. File stored on the ledger: ${family.data.storesContent}. Raw content: ${family.data.rawContent}. Revoked: ${family.data.revoked}.`,
  "",
  "Why a batch, an edition, or a ticket class uses qvitrn-sft-1",
  family.why.batch,
  `Issued: ${family.sft.issued}. Buyer holds: ${family.sft.buyerBalance}. Other lot: ${family.sft.otherLot}.`,
  "",
  "A signature from one profile does not authorize another.",
  `NFT signature on a fungible intent: ${family.isolation.nftSignatureIsNotFungible ? "refused" : "ACCEPTED"}.`,
  `Fungible signature on an NFT intent: ${family.isolation.fungibleSignatureIsNotNft ? "refused" : "ACCEPTED"}.`,
  "",
  "Pretzel and the proof-wrapped verifier are not implemented. REV is not ML-DSA. This is not mainnet.",
  "",
  "REV in front of the same four profiles",
  `Bank balance issued: ${rev.fungible}. Artist minted: ${rev.nft}. Lab anchored: ${rev.data}. Batch issued: ${rev.semi}.`,
  `A fungible REV on the lab record: ${rev.crossProfile}. A replaced root: ${rev.badRev}. Receipt: ${rev.receipt}.`,
];
process.stdout.write(`${lines.join("\n")}\n`);
writeFileSync(new URL("./evidence/asset-family.json", import.meta.url), `${JSON.stringify(family, null, 2)}\n`);
const ok = family.nft.minted && family.nft.oneSignature === "hybrid_signature" && family.nft.transferred
  && family.data.anchored && family.data.storesContent === false && family.data.rawContent === "content" && family.data.revoked
  && family.sft.paid && family.sft.buyerBalance === "40" && family.sft.otherLot === "balance"
  && family.isolation.nftSignatureIsNotFungible && family.isolation.fungibleSignatureIsNotNft
  && rev.fungible && rev.nft && rev.data && rev.semi && rev.crossProfile === "profile" && rev.badRev === "rev";
process.exit(ok ? 0 : 1);
