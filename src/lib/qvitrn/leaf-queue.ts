import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const LEAF = /^[0-9a-f]{96}$/;

export async function readLeafQueue(path: string): Promise<string[]> {
  try {
    const raw = await readFile(path, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === "string" && LEAF.test(item))) {
      throw new Error("Leaf queue is not a list of SHA-384 hex.");
    }
    return parsed;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

export async function appendLeafQueue(path: string, leaves: string[]): Promise<string[]> {
  if (!leaves.every((leaf) => LEAF.test(leaf))) {
    throw new Error("Each leaf must be lowercase SHA-384 hex.");
  }
  const prior = await readLeafQueue(path);
  const next = [...prior, ...leaves];
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(next), "utf8");
  return next;
}
