import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("verdict region shows a focus ring when it takes focus", () => {
  const src = read("components/hub/verdict.tsx");
  const line = src.split("\n").find((l) => l.includes('id="hub-verdict"'));
  assert.ok(line, "verdict region exists");
  assert.match(line, /focus:outline-2/);
  assert.match(line, /FOCUS_CLASS\[verdict\.tone\]/);
  for (const tone of ["idle", "pass", "amber", "fail", "pending"]) {
    assert.match(src, new RegExp(`${tone}: "focus:outline-`));
  }
});

test("Escape on the drawer returns focus to the Menu button", () => {
  const src = read("components/qvitrn/shell.tsx");
  assert.match(src, /e\.key === "Escape"\) closeToMenu\(\)/);
  assert.match(src, /menuButton\.current\?\.focus\(\)/);
  assert.match(src, /ref=\{menuButton\}[\s\S]{0,400}data-testid="menu-button"/);
});
