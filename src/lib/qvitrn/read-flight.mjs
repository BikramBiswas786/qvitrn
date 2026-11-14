/**
 * In-process guards for paid Hedera file reads (FileContentsQuery costs the desk about 0.58 HBAR for 32 KB).
 * The mirror-counted cap lags a burst by a few seconds, so inside one instance:
 *  - singleFlight: parallel requests for one key share one promise. The entry is set synchronously,
 *    before any await, so a burst cannot all pass the "already reading?" check.
 *  - makeSerial: paid reads run one at a time, so each cap check sees the read before it.
 *  - makeUnseen: reads this instance paid for that the mirror may not list yet are added to the count.
 */

/**
 * @template T
 * @param {Map<string, Promise<T>>} map
 * @param {string} key
 * @param {() => Promise<T>} start
 * @returns {Promise<T>}
 */
export function singleFlight(map, key, start) {
  const hit = map.get(key);
  if (hit) return hit;
  /** @type {Promise<T>} */
  const p = Promise.resolve()
    .then(start)
    .finally(() => {
      if (map.get(key) === p) map.delete(key);
    });
  map.set(key, p);
  return p;
}

/** @returns {<T>(fn: () => Promise<T>) => Promise<T>} */
export function makeSerial() {
  /** @type {Promise<unknown>} */
  let tail = Promise.resolve();
  return (fn) => {
    const run = tail.then(fn, fn);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
}

/**
 * @param {number} [windowMs]
 * @returns {{ add: (now?: number) => void, count: (now?: number) => number }}
 */
export function makeUnseen(windowMs = 90_000) {
  /** @type {number[]} */
  const at = [];
  return {
    add(now = Date.now()) {
      at.push(now);
    },
    count(now = Date.now()) {
      while (at.length && now - at[0] > windowMs) at.shift();
      return at.length;
    },
  };
}
