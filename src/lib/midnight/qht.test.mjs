import assert from "node:assert/strict";
import test from "node:test";
import { QHT, holderWitness } from "./qht.mjs";

const PHRASE = Array.from({ length: 32 }, (_, index) => `word${index}`).join(" ");

test("holder witness is 32 bytes and stable", () => {
  const first = holderWitness(PHRASE);
  const second = holderWitness(`  ${PHRASE.toUpperCase()}  `);
  assert.equal(first.witness.length, 32);
  assert.equal(first.witnessHex, second.witnessHex);
  assert.equal(first.witnessHex.length, 64);
});

test("a short phrase is refused", () => {
  assert.throws(() => holderWitness("only a few words"), /32 words/);
});

test("the live Preview address is set and the circuit list is the interface", () => {
  assert.equal(QHT.contractAddress, "671410eb82d1d8b5207972c0f8831dda380be6b61bb287d56ff93bd040d07006");
  assert.equal(QHT.recordsAddress, "77d6ab31f9eedf4163914e13045d08327272f7b5c05c63a019e8956364a51b17");
  assert.ok(QHT.circuits.includes("claimPayment"));
  assert.ok(QHT.circuits.includes("mint"));
  assert.ok(QHT.circuits.includes("mintPublicColor"));
  assert.ok(QHT.circuits.includes("buy"));
  assert.equal(QHT.network, "preview");
});
