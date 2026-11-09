/**
 * Publish the seal test vectors and run logs next to /tools/SEAL-SPEC.md, so the spec's relative
 * links (seal-vectors/README.md, and that README's ../seal-runs/... and files/ links) resolve on the
 * site. Copies docs/qvitrn/seal-vectors and docs/qvitrn/seal-runs to public/tools/ unchanged and adds
 * an index.html to every directory. Run after adding a run log: node scripts/seal/publish-docs.mjs
 */
import { cpSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const root = new URL("../../", import.meta.url).pathname;
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function index(dir, rel) {
  const names = readdirSync(dir).filter((n) => n !== "index.html").sort();
  const rows = names.map((n) => (statSync(join(dir, n)).isDirectory() ? `<li><a href="${esc(n)}/">${esc(n)}/</a></li>` : `<li><a href="${esc(n)}">${esc(n)}</a></li>`)).join("\n");
  writeFileSync(join(dir, "index.html"), `<!doctype html><meta charset="utf-8"><title>${esc(rel)}</title><body style="font-family:monospace"><h1>${esc(rel)}</h1><p><a href="../">..</a> · copied unchanged from docs/qvitrn/ in the repository</p><ul>\n${rows}\n</ul></body>\n`);
  for (const n of names) if (statSync(join(dir, n)).isDirectory()) index(join(dir, n), `${rel}${n}/`);
}
for (const name of ["seal-vectors", "seal-runs"]) {
  const dst = join(root, "public/tools", name);
  rmSync(dst, { recursive: true, force: true });
  cpSync(join(root, "docs/qvitrn", name), dst, { recursive: true });
  index(dst, `/tools/${name}/`);
}
console.log("published public/tools/seal-vectors and public/tools/seal-runs");
