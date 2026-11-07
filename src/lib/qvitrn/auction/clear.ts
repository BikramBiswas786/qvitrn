import type { ClearingResult, Fill, OrderSide, RevealPayload } from "./types.ts";

export type RevealedOrder = RevealPayload & { orderId: string };

/**
 * Uniform-price call auction.
 *
 * Clearing price maximises matched volume over candidate prices drawn from
 * submitted order prices. When several prices share that maximum volume, the
 * tie-break is the midpoint of the closed interval of maximising prices
 * (integer floor of the average of the low and high ends). That rule is
 * deterministic and does not favour bids or asks.
 *
 * At the chosen price, orders strictly better than the clearing price fill
 * first; residual size at the clearing price is allocated pro-rata (floor),
 * with any leftover unit going to the earliest orderId lexicographically.
 *
 * Privacy model: plain integers after reveal. No ciphertext comparison.
 */
export function clearUniformPrice(orders: RevealedOrder[]): ClearingResult {
  const bids = orders.filter((o) => o.side === "bid");
  const asks = orders.filter((o) => o.side === "ask");
  if (bids.length === 0 || asks.length === 0) {
    return {
      clearingPrice: null,
      matchedVolume: 0,
      fills: [],
      tieBreak: "midpoint-of-max-volume-prices",
    };
  }

  const prices = [...new Set(orders.map((o) => o.price))].sort((a, b) => a - b);
  let bestVolume = 0;
  let maximisers: number[] = [];

  for (const price of prices) {
    const demand = sumSize(bids.filter((b) => b.price >= price));
    const supply = sumSize(asks.filter((a) => a.price <= price));
    const volume = Math.min(demand, supply);
    if (volume > bestVolume) {
      bestVolume = volume;
      maximisers = [price];
    } else if (volume === bestVolume && volume > 0) {
      maximisers.push(price);
    }
  }

  if (bestVolume <= 0 || maximisers.length === 0) {
    return {
      clearingPrice: null,
      matchedVolume: 0,
      fills: [],
      tieBreak: "midpoint-of-max-volume-prices",
    };
  }

  maximisers.sort((a, b) => a - b);
  const clearingPrice = Math.floor((maximisers[0]! + maximisers[maximisers.length - 1]!) / 2);
  const fills = allocateFills(bids, asks, clearingPrice, bestVolume);
  const matchedVolume = fills.reduce((n, f) => n + f.size, 0);

  return {
    clearingPrice,
    matchedVolume,
    fills,
    tieBreak: "midpoint-of-max-volume-prices",
  };
}

function sumSize(orders: RevealedOrder[]): number {
  return orders.reduce((n, o) => n + o.size, 0);
}

function allocateFills(
  bids: RevealedOrder[],
  asks: RevealedOrder[],
  clearingPrice: number,
  targetVolume: number,
): Fill[] {
  const bidAlloc = allocateSide(
    bids.filter((b) => b.price >= clearingPrice),
    clearingPrice,
    "bid",
    targetVolume,
  );
  const askAlloc = allocateSide(
    asks.filter((a) => a.price <= clearingPrice),
    clearingPrice,
    "ask",
    targetVolume,
  );
  const volume = Math.min(
    bidAlloc.reduce((n, x) => n + x.size, 0),
    askAlloc.reduce((n, x) => n + x.size, 0),
    targetVolume,
  );

  const fills: Fill[] = [];
  let bi = 0;
  let ai = 0;
  let bLeft = bidAlloc[0]?.size ?? 0;
  let aLeft = askAlloc[0]?.size ?? 0;
  let remaining = volume;

  while (remaining > 0 && bi < bidAlloc.length && ai < askAlloc.length) {
    const take = Math.min(bLeft, aLeft, remaining);
    if (take <= 0) break;
    const b = bidAlloc[bi]!;
    const a = askAlloc[ai]!;
    fills.push({
      bidOrderId: b.orderId,
      askOrderId: a.orderId,
      price: clearingPrice,
      size: take,
      bidAccount: b.account,
      askAccount: a.account,
    });
    remaining -= take;
    bLeft -= take;
    aLeft -= take;
    if (bLeft === 0) {
      bi += 1;
      bLeft = bidAlloc[bi]?.size ?? 0;
    }
    if (aLeft === 0) {
      ai += 1;
      aLeft = askAlloc[ai]?.size ?? 0;
    }
  }
  return fills;
}

type Alloc = { orderId: string; account: string; size: number };

function allocateSide(
  eligible: RevealedOrder[],
  clearingPrice: number,
  side: OrderSide,
  targetVolume: number,
): Alloc[] {
  const better = eligible
    .filter((o) => (side === "bid" ? o.price > clearingPrice : o.price < clearingPrice))
    .sort((a, b) => a.orderId.localeCompare(b.orderId));
  const atPrice = eligible
    .filter((o) => o.price === clearingPrice)
    .sort((a, b) => a.orderId.localeCompare(b.orderId));

  const out: Alloc[] = [];
  let remaining = targetVolume;

  for (const o of better) {
    if (remaining <= 0) break;
    const take = Math.min(o.size, remaining);
    out.push({ orderId: o.orderId, account: o.account, size: take });
    remaining -= take;
  }

  if (remaining > 0 && atPrice.length > 0) {
    const totalAt = sumSize(atPrice);
    if (totalAt <= remaining) {
      for (const o of atPrice) out.push({ orderId: o.orderId, account: o.account, size: o.size });
      remaining -= totalAt;
    } else {
      // Pro-rata floor, then assign leftover units by orderId.
      const floors = atPrice.map((o) => ({
        orderId: o.orderId,
        account: o.account,
        size: Math.floor((o.size * remaining) / totalAt),
        raw: o.size,
      }));
      let used = floors.reduce((n, f) => n + f.size, 0);
      let leftover = remaining - used;
      for (const f of floors) {
        if (leftover <= 0) break;
        if (f.size < f.raw) {
          f.size += 1;
          leftover -= 1;
          used += 1;
        }
      }
      for (const f of floors) {
        if (f.size > 0) out.push({ orderId: f.orderId, account: f.account, size: f.size });
      }
      remaining -= used;
    }
  }

  return out;
}
