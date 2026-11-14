// @ts-nocheck
/**
 * qv-ceremony@1
 * Three OS processes deal a file. They exchange JSON files only.
 * This is not three witnessed devices and not an audit.
 * The browser cannot spawn these processes. The node test does.
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Fn } from "../secp-compat.mjs";
import { dkgBody, finishDkg } from "./dkg.mjs";

const worker = fileURLToPath(new URL("./ceremony-worker.mjs", import.meta.url));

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

function unb64(value) {
  const text = atob(value);
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i);
  return out;
}

async function readJson(dir, name) {
  return JSON.parse(await readFile(join(dir, name), "utf8"));
}

function loadJoint(raw) {
  return {
    index: raw.index,
    jointShare: unb64(raw.jointShare),
    jointFeldman: Fn.fromBytes(unb64(raw.jointFeldman)),
    shareHash: raw.shareHash,
  };
}

export async function rehearseCeremony(plaintext = "ceremony-canary-kappa") {
  const started = Date.now();
  const dir = await mkdtemp(join(tmpdir(), "qv-ceremony-"));
  const steps = [];
  const push = (id, ok, detail) => steps.push({ id, ok: Boolean(ok), detail });
  try {
    const cards = await Promise.all([1, 2, 3].map((index) => run(["card", dir, String(index)])));
    push("three-processes-card", cards.every((item) => item.code === 0), "Three processes wrote public cards.");
    const contributions = await Promise.all([1, 2, 3].map((index) => run(["contribute", dir, String(index)])));
    push("three-processes-contribute", contributions.every((item) => item.code === 0), contributions.find((item) => item.code !== 0)?.err || "Three processes wrote contributions.");
    const joints = await Promise.all([1, 2, 3].map((index) => run(["joint", dir, String(index)])));
    push("three-processes-joint", joints.every((item) => item.code === 0), joints.find((item) => item.code !== 0)?.err || "Each process checked Feldman on its own file.");
    const contributionFiles = await Promise.all([1, 2, 3].map((index) => readJson(dir, `contrib-${index}.json`)));
    const jointFiles = await Promise.all([1, 2, 3].map((index) => readJson(dir, `joint-${index}.json`)));
    const leaked = contributionFiles.some((item) => JSON.stringify(item).includes(plaintext));
    push("files-hide-plaintext", leaked === false, "The contribution files do not contain the plaintext.");
    const body = await dkgBody(plaintext, jointFiles.map(loadJoint), contributionFiles);
    push("body", body.ok === true, body.detail || "Body assembled from the files.");
    if (body.ok) await writeFile(join(dir, "body.json"), JSON.stringify(body.body));
    const signed = body.ok ? await Promise.all([run(["sign-ml", dir, "1"]), run(["sign-slh", dir, "2"])]) : [];
    push("split-signatures", signed.length === 2 && signed.every((item) => item.code === 0), "Process 1 signed ML-DSA-65. Process 2 signed SLH-DSA-SHA2-128f.");
    let packed = { ok: false, detail: "pack missing" };
    if (body.ok && signed.every((item) => item.code === 0)) {
      const ml = await readJson(dir, "sig-ml.json");
      const slh = await readJson(dir, "sig-slh.json");
      packed = finishDkg(body.body, ml, slh);
      if (packed.ok) await writeFile(join(dir, "pack.json"), JSON.stringify(packed.pack));
    }
    const opened = packed.ok ? await run(["open", dir, "0"]) : { code: 1, err: "" };
    const openedFile = packed.ok ? await readJson(dir, "opened.json") : { ok: false, plaintext: "" };
    push("opened-in-another-process", opened.code === 0 && openedFile.plaintext === plaintext, openedFile.detail || opened.err || "Open process failed.");
    const pids = [];
    for (const name of ["card-1", "card-2", "card-3", "contribute-1", "joint-2", "sign-ml-1", "open-0"]) {
      try {
        pids.push(Number(await readFile(join(dir, `pid-${name}.txt`), "utf8")));
      } catch {
        pids.push(0);
      }
    }
    push("distinct-pids", new Set(pids.filter((pid) => pid > 0)).size >= 3, "At least three process ids. Not a witnessed room.");
    const tamper = JSON.parse(JSON.stringify(contributionFiles[1]));
    tamper.boxes = tamper.boxes.map((box) => ({ ...box, shareHash: "00" }));
    await writeFile(join(dir, "contrib-2.json"), JSON.stringify(tamper));
    const refused = await run(["joint", dir, "1"]);
    push("tampered-file-refused", refused.code !== 0, "A tampered contribution file was refused.");
    const ok = steps.every((step) => step.ok);
    return {
      ok,
      steps,
      ms: Date.now() - started,
      witnessed: false,
      processes: 3,
      status: ok
        ? "Three processes opened the file. A tampered contribution was refused. Not a witnessed room. Not an audit."
        : `Ceremony failed. ${steps.filter((step) => !step.ok).map((step) => step.id).join(", ")}`,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
