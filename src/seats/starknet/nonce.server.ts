/**
 * One Starknet write at a time per account, in this server instance.
 * The next nonce is never lower than the last nonce this instance used plus one.
 * Another instance can still race; the chain then rejects the duplicate nonce and nothing is charged twice.
 */
const queues = new Map<string, Promise<unknown>>();
const lastUsed = new Map<string, bigint>();

export function serializeFor<T>(account: string, task: () => Promise<T>): Promise<T> {
  const key = account.toLowerCase();
  const previous = queues.get(key) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(task);
  queues.set(key, run.catch(() => undefined));
  return run;
}

export function nextNonce(account: string, fetched: bigint): bigint {
  const last = lastUsed.get(account.toLowerCase());
  return last !== undefined && last + 1n > fetched ? last + 1n : fetched;
}

export function markNonceUsed(account: string, nonce: bigint) {
  lastUsed.set(account.toLowerCase(), nonce);
}

export function forgetNonce(account: string) {
  lastUsed.delete(account.toLowerCase());
}
