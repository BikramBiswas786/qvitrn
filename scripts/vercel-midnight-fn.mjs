import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, ".vercel/output");
const server = join(out, "functions/__server.func");
if (!existsSync(server)) {
  console.log("vercel midnight function skipped: no server output");
  process.exit(0);
}
const dest = join(out, "functions/midnight-seal.func");
rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(join(server, "node_modules"), join(dest, "node_modules"), { recursive: true, dereference: true });
cpSync(join(root, "node_modules/@midnightntwrk/zkir-v3"), join(dest, "node_modules/@midnightntwrk/zkir-v3"), { recursive: true, dereference: true });
cpSync(join(root, "node_modules/@electric-sql/pglite"), join(dest, "node_modules/@electric-sql/pglite"), { recursive: true, dereference: true });

// One file: the desk handlers (session, statement, nonce, quota), the store and the wallet submit.
// Packages already copied into node_modules stay external; the rest is bundled.
const migrations = {};
for (const name of readdirSync(join(root, "migrations")).filter((file) => file.endsWith(".sql")).sort()) {
  migrations[`/migrations/${name}`] = readFileSync(join(root, "migrations", name), "utf8");
}
const { build } = await import("rolldown");
await build({
  input: join(root, "scripts/midnight-seal-entry.mjs"),
  platform: "node",
  external: [/^@midnightntwrk\//, /^rxjs(\/|$)/, /^@electric-sql\/pglite(\/|$)/, "pg-native", /^node:/],
  transform: { define: { __QV_MIGRATIONS__: JSON.stringify(migrations) } },
  output: { file: join(dest, "index.mjs"), format: "esm", codeSplitting: false },
  logLevel: "warn",
});
writeFileSync(join(dest, "package.json"), JSON.stringify({ type: "module" }));
writeFileSync(join(dest, ".vc-config.json"), JSON.stringify({
  handler: "index.mjs",
  launcherType: "Nodejs",
  shouldAddHelpers: false,
  supportsResponseStreaming: true,
  maxDuration: 300,
  memory: 3008,
  runtime: "nodejs22.x",
}, null, 2));
const configPath = join(out, "config.json");
const config = JSON.parse(readFileSync(configPath, "utf8"));
const route = { src: "/api/rail/midnight", dest: "/midnight-seal" };
config.routes = (config.routes || []).filter((item) => item.dest !== "/midnight-seal");
const catchIdx = config.routes.findIndex((item) => item.dest === "/__server");
if (catchIdx === -1) config.routes.push(route);
else config.routes.splice(catchIdx, 0, route);
writeFileSync(configPath, JSON.stringify(config, null, 2));
console.log("vercel midnight seal function routed to /api/rail/midnight");
