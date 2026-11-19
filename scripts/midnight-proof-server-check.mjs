/**
 * Confirm proof server 9.0.2 is on loopback.
 * Used by GitHub Actions, where the image is a service container on 127.0.0.1:6300.
 * Refuses any other host. Does not deploy and does not send a witness.
 */
const url = process.env.PROOF_SERVER_URL || "http://127.0.0.1:6300";
const parsed = new URL(url);
const loopback = parsed.protocol === "http:" && (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
if (!loopback) {
  console.error("REFUSED remote proof server. Deploy jobs use 127.0.0.1 only.");
  process.exit(1);
}

const deadline = Date.now() + 90_000;
let version = "";
let lastError = "no response";
while (Date.now() < deadline) {
  try {
    const sent = await fetch(new URL("/version", url), { signal: AbortSignal.timeout(4000) });
    version = (await sent.text()).trim();
    if (sent.ok && version.includes("9.0.2")) break;
    lastError = `HTTP ${sent.status} body ${version}`;
  } catch (cause) {
    lastError = cause instanceof Error ? cause.message : "fetch failed";
  }
  await new Promise((resolve) => setTimeout(resolve, 3000));
}

if (!version.includes("9.0.2")) {
  console.error(`FAIL proof server. Expected 9.0.2 at ${url}/version. Last: ${lastError}`);
  process.exit(1);
}
console.log(`PASS proof server ${version} at ${url}`);
console.log("NOT RUN commit(digest). This job only proves the container is 9.0.2 on loopback. It does not deploy a cell and it does not accept user witnesses.");
