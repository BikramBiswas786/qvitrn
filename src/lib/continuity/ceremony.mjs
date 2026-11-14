/**
 * qv-ceremony@2
 * Three guardian OS processes and one opener process deal and open a file. They exchange JSON files only.
 * Each process has its own private temp directory; only public files go to the shared directory.
 * The parent never reads a joint share or a key. Sealing runs in guardian 1 with two joint shares (the threshold),
 * and the second share arrives sealed to guardian 1's card. That sealing process holds the file key briefly.
 * Each process signs with keys it made itself. The opener pins those keys in its own trust root when the contributions
 * arrive and refuses a pack signed by any other keys. Not three witnessed devices. Not an audit.
 * The browser cannot spawn these processes. The node test does.
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { finishDkg, reSignedDkg } from "./dkg.mjs";

const worker = fileURLToPath(new URL("./ceremony-worker.mjs", import.meta.url));

/** @param {any} [args] */
function run(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [worker, ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let err = "";
    child.stderr.on("data", (chunk) => {
      err += chunk;
    });
    child.on("close", (code) => resolve({ code: code ?? 1, err }));
  });
}

/** @param {any} [dir] @param {any} [name] */
async function readJson(dir, name) {
  return JSON.parse(await readFile(join(dir, name), "utf8"));
}

export async function rehearseCeremony(plaintext = "ceremony-canary-kappa") {
  const started = Date.now();
  const shared = await mkdtemp(join(tmpdir(), "qv-ceremony-shared-"));
  /** @type {Record<string | number, any>} */
  const own = {};
  for (const index of [0, 1, 2, 3]) own[index] = await mkdtemp(join(tmpdir(), `qv-ceremony-p${index}-`));
  const go = /** @param {any} [command] @param {any} [index] @param {any} [to] */ (command, index, to) => run([command, shared, own[index], String(index), ...(to === undefined ? [] : [String(to)])]);
  /** @type {any} */
  const steps = [];
  const push = /** @param {any} [id] @param {any} [ok] @param {any} [detail] */ (id, ok, detail) => steps.push({ id, ok: Boolean(ok), detail });
  try {
    push("separate-directories", new Set(Object.values(own)).size === 4 && !Object.values(own).includes(shared), "Each process has its own private directory. Only public files are shared.");
    const cards = await Promise.all([0, 1, 2, 3].map((index) => go("card", index)));
    push("three-processes-card", cards.every((item) => item.code === 0), "Three guardians and one opener wrote public cards.");
    const contributions = await Promise.all([1, 2, 3].map((index) => go("contribute", index)));
    push("three-processes-contribute", contributions.every((item) => item.code === 0), contributions.find((item) => item.code !== 0)?.err || "Three processes wrote contributions.");
    const pinned = await go("pin", 0);
    push("opener-pins-signers", pinned.code === 0, pinned.err || "The opener pinned contribution 1's ML-DSA key and contribution 2's SLH-DSA key in its own trust root.");
    const joints = await Promise.all([1, 2, 3].map((index) => go("joint", index)));
    push("three-processes-joint", joints.every((item) => item.code === 0), joints.find((item) => item.code !== 0)?.err || "Each process checked every share against the Pedersen commitments.");
    const contributionFiles = await Promise.all([1, 2, 3].map((index) => readJson(shared, `contrib-${index}.json`)));
    const leaked = contributionFiles.some((item) => JSON.stringify(item).includes(plaintext));
    push("files-hide-plaintext", leaked === false, "The contribution files do not contain the plaintext.");
    await writeFile(join(own[1], "plain.json"), JSON.stringify({ plaintext }));
    const toSealer = await go("handoff", 2, 1);
    const sealed = toSealer.code === 0 ? await go("seal", 1, 2) : { code: 1, err: "handoff failed" };
    push("body", sealed.code === 0, sealed.code === 0 ? "Guardian 1 sealed the file from two joint shares." : sealed.err || "seal failed");
    const signed = sealed.code === 0 ? await Promise.all([go("sign-ml", 1), go("sign-slh", 2)]) : [];
    push("split-signatures", signed.length === 2 && signed.every((item) => item.code === 0), "Process 1 signed ML-DSA-65. Process 2 signed SLH-DSA-SHA2-128f, each with keys it made itself.");
    /** @type {any} */
    let packed = { ok: false, detail: "pack missing" };
    if (sealed.code === 0 && signed.every((item) => item.code === 0)) {
      packed = finishDkg(await readJson(shared, "body.json"), await readJson(shared, "sig-ml.json"), await readJson(shared, "sig-slh.json"));
      if (packed.ok) await writeFile(join(shared, "pack.json"), JSON.stringify(packed.pack));
    }
    const handoffs = packed.ok ? await Promise.all([go("handoff", 1, 0), go("handoff", 2, 0)]) : [];
    const opened = packed.ok && handoffs.every((item) => item.code === 0) ? await go("open", 0) : { code: 1, err: "" };
    const openedFile = opened.code === 0 ? await readJson(own[0], "opened.json") : { ok: false, plaintext: "", detail: "" };
    push("opened-in-another-process", opened.code === 0 && openedFile.plaintext === plaintext, openedFile.detail || opened.err || "Open process failed.");
    if (packed.ok) {
      await writeFile(join(shared, "pack.json"), JSON.stringify(reSignedDkg(packed.pack)));
      const forged = handoffs.every((item) => item.code === 0) ? await go("open", 0) : { code: 0, err: "" };
      const said = forged.code !== 0 ? (await readJson(shared, "result-open-0.json")).detail : "";
      push("re-signed-pack-refused", forged.code !== 0 && said === "key-deal signer keys are not pinned in your trust root", said || "A re-signed pack was opened.");
    }
    const sharedNames = await readdir(shared);
    const sharedText = (await Promise.all(sharedNames.filter((name) => name.endsWith(".json")).map((name) => readFile(join(shared, name), "utf8")))).join("\n");
    push("parent-holds-no-share", !sharedText.includes("jointShare") && !sharedText.includes("kemSk") && !sharedText.includes("dsaSk"), "The shared directory holds no joint share and no key in the clear. The parent never read one.");
    const pids = [];
    for (const name of ["card-1", "card-2", "card-3", "contribute-1", "joint-2", "sign-ml-1", "open-0"]) {
      try {
        pids.push(Number(await readFile(join(shared, `pid-${name}.txt`), "utf8")));
      } catch {
        pids.push(0);
      }
    }
    push("distinct-pids", new Set(pids.filter((pid) => pid > 0)).size >= 3, "At least three process ids. Not a witnessed room.");
    const tamper = JSON.parse(JSON.stringify(contributionFiles[1]));
    tamper.boxes = tamper.boxes.map(/** @param {any} [box] */ (box) => ({ ...box, shareHash: "00" }));
    await writeFile(join(shared, "contrib-2.json"), JSON.stringify(tamper));
    const refused = await go("joint", 1);
    push("tampered-file-refused", refused.code !== 0, "A tampered contribution file was refused.");
    const ok = steps.every(/** @param {any} [step] */ (step) => step.ok);
    return {
      ok,
      steps,
      ms: Date.now() - started,
      witnessed: false,
      processes: 3,
      status: ok
        ? "Three processes opened the file. Separate private directories. A tampered contribution was refused. Signing keys are made by those processes and pinned by the opener; a re-signed pack was refused. Not a witnessed room. Not an audit."
        : `Ceremony failed. ${steps.filter(/** @param {any} [step] */ (step) => !step.ok).map(/** @param {any} [step] */ (step) => step.id).join(", ")}`,
    };
  } finally {
    await rm(shared, { recursive: true, force: true });
    for (const dir of Object.values(own)) await rm(dir, { recursive: true, force: true });
  }
}
