import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createHash } from "node:crypto";
import { appendLeafQueue, readLeafQueue } from "./leaf-queue.ts";

describe("leaf queue", () => {
  it("keeps leaves after a new reader opens the same file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "qvitrn-queue-"));
    const path = join(dir, "queue.json");
    const leaf = createHash("sha384").update("leaf-a").digest("hex");
    await appendLeafQueue(path, [leaf]);
    const again = await readLeafQueue(path);
    assert.deepEqual(again, [leaf]);
    await rm(dir, { recursive: true });
  });
});
