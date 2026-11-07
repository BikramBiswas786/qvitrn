import { utf8 } from "./bytes";
import { verifyMerkle } from "./merkle";

export type ReceiptBody = {
  v: "q-vitrn/receipt@1";
  leaf: string;
  root: string;
};

export function receiptCanonical(body: ReceiptBody): Uint8Array {
  return utf8(`q-vitrn/receipt@1\n${body.leaf}\n${body.root}`);
}

export function judgeReceipt(input: {
  leaf: string;
  claimedRoot: string;
  anchoredRoot: string;
  proof: string[];
  signatureOk: boolean;
}): { fault: boolean; detail: string } {
  if (!input.signatureOk) {
    return { fault: false, detail: "The receipt signature did not verify. That is not a fault proof." };
  }
  if (input.claimedRoot !== input.anchoredRoot) {
    return { fault: true, detail: "The signed receipt names a different root from the one on the topic." };
  }
  if (!verifyMerkle(input.leaf, input.proof, input.anchoredRoot)) {
    return {
      fault: true,
      detail: "A valid receipt names a leaf that is not in the anchored root. No bond moved. There is no referee contract.",
    };
  }
  return { fault: false, detail: "The signed leaf is in the anchored root." };
}
