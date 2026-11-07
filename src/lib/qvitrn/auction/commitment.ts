import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { OrderFields } from "./types.ts";

function sha384Text(value: string): string {
  return bytesToHex(sha384(new TextEncoder().encode(value)));
}

/**
 * Order commitment. Salt and account bind the reveal to one trader.
 * Schema: q-vitrn/auction-order@1
 */
export function commitAuctionOrder(order: OrderFields): string {
  return sha384Text(
    [
      "q-vitrn/auction-order@1",
      order.side,
      String(order.price),
      String(order.size),
      order.salt,
      order.account,
    ].join("\n"),
  );
}
