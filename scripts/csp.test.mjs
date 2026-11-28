import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createHeadInjector, injectGrokPwaHead } from "./grok-pwa-shared.mjs";

const root = new URL("../", import.meta.url);

/** The Content-Security-Policy that vercel.json sends on every route, as { directive: [sources] }. */
export function readCsp() {
  const config = JSON.parse(readFileSync(new URL("vercel.json", root), "utf8"));
  const rules = (config.headers ?? []).filter((rule) => rule.source === "/(.*)" || rule.source === "/:path*" || rule.source === "/(.*)/");
  const rows = rules.flatMap((rule) => rule.headers).filter((header) => header.key.toLowerCase() === "content-security-policy");
  assert.equal(rows.length, 1, "exactly one CSP header is expected in vercel.json");
  const out = {};
  for (const part of rows[0].value.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) out[name] = sources;
  }
  return { value: rows[0].value, directives: out };
}

test("the CSP header has no unsafe-eval", () => {
  const { value } = readCsp();
  assert.doesNotMatch(value, /'unsafe-eval'/);
});

test("the CSP header allows no grok.com origin", () => {
  const { value } = readCsp();
  assert.doesNotMatch(value, /grok\.com/i);
});

test("loopback is allowed only for the local IPFS API the Midnight file cabinet calls", () => {
  const { value, directives } = readCsp();
  const ipfs = new Set(["http://127.0.0.1:5001", "http://localhost:5001"]);
  for (const [name, sources] of Object.entries(directives)) {
    for (const source of sources) {
      if (!/localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0/i.test(source)) continue;
      assert.equal(name, "connect-src", `loopback source ${source} outside connect-src`);
      assert.ok(ipfs.has(source), `unexpected loopback source ${source}`);
    }
  }
  assert.doesNotMatch(value, /\[::1\]|0\.0\.0\.0/);
});

test("script-src has only self, inline and the narrow wasm allowance", () => {
  const { directives } = readCsp();
  const allowed = new Set(["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'"]);
  for (const source of directives["script-src"]) {
    assert.ok(allowed.has(source), `script-src has an unexpected source: ${source}`);
  }
  assert.ok(directives["script-src"].includes("'self'"));
});

test("connect-src keeps the Hedera and Midnight origins the app calls", () => {
  const { directives } = readCsp();
  for (const origin of ["'self'", "https://testnet.mirrornode.hedera.com", "https://testnet.hashio.io"]) {
    assert.ok(directives["connect-src"].includes(origin), `connect-src lost ${origin}`);
  }
});

test("the deployed server never injects the grok.com extensions script", () => {
  const middleware = readFileSync(new URL("server/middleware/grok-pwa.ts", root), "utf8");
  assert.match(middleware, /extensions:\s*false/);
  const injector = createHeadInjector({ appName: "Demo", projectId: "proj-123", site: {}, extensions: false });
  const out = Buffer.concat([...injector.push("<html><head></head><body></body></html>"), ...injector.flush()]).toString("utf8");
  assert.doesNotMatch(out, /grok-app-builder\/extensions\.js/);
  // A baked-in copy is stripped too, whatever the environment says.
  const baked = '<html><head><script src="https://grok.com/grok-app-builder/extensions.js" defer></script></head></html>';
  assert.doesNotMatch(injectGrokPwaHead(baked, { appName: "Demo", extensions: false }), /extensions\.js/);
});

test("the browser build tells zod not to probe Function(), so the CSP has nothing to block", () => {
  const router = readFileSync(new URL("src/router.tsx", root), "utf8");
  assert.match(router.split("\n")[0], /^import "@\/lib\/zod-no-eval";/, "zod-no-eval must be the first import in router.tsx");
  assert.match(readFileSync(new URL("src/lib/zod-no-eval.ts", root), "utf8"), /config\(\{ jitless: true \}\)/);
});
