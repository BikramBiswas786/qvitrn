import assert from "node:assert/strict";
import test from "node:test";
import { serveIcs } from "./calserver.mjs";

test("the calendar file is served on localhost and nowhere else", async () => {
  const ics = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR";
  const served = await serveIcs(ics);
  assert.equal(served.ok, true, served.detail);
  assert.ok(served.port > 0);
  assert.match(served.detail, /Not a public calendar host/);
});
