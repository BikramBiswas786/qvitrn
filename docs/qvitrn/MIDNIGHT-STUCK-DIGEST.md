# Stuck Midnight digest — reconciled without a new write

Date: 24 November 2026. Source revision at the start of this note: `761121f`.

## What was clicked

A browser press of **On-chain Recovery rehearsal digest** stayed on “Asking Midnight…” for more than a minute. No transaction id, receipt, or error was shown. That press was not repeated.

## What this checkout can prove

- The button at `761121f` did not save a request id, nonce, or statement. The evidence digest included `Date.now()`, so the exact bytes of that press were not kept.
- This environment has no desk log for that browser press.
- Transaction `940af70ea9fe696bbe53cd221440f9c8e7e19aace4e800ed76d7edc8056cf258` (block 240576) is an earlier scripted rehearsal of a different digest. It is not evidence that the stuck press was confirmed.
- A read of the indexer was not used to guess a match. A height change would not identify this press.

## Outcome of that press

**Unknown.** It was not submitted again. The page now keeps an unresolved press in this browser and will not send it a second time.

## What changed

- The button leaves “Asking Midnight…” after 45 seconds and says the outcome is unknown.
- A timeout or a lost response does not start another transaction.
- If the desk already has a receipt for the same nonce, it returns that receipt and does not submit again.
- If the nonce was started and has no receipt, the desk refuses a second submit.
- The statement is shown before the seal request leaves the browser. The text says the chain gets the statement, not the file, and that the desk pays in test tokens.
