/**
 * End-to-end of the local desk plus the three-process deal.
 *   node scripts/e2e/continuity-all.mjs
 */
import { rehearseAll } from "../../src/lib/continuity/alldesk.mjs";
import { rehearseCeremony } from "../../src/lib/continuity/ceremony.mjs";
import { serveIcs } from "../../src/lib/continuity/calserver.mjs";
import { listenLocal } from "../../src/lib/continuity/localnet.mjs";

const desk = await rehearseAll();
const ceremony = await rehearseCeremony();
const calendar = await serveIcs("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR");
const bound = await listenLocal({ type: "qv-alias-directory@1", cards: [{ id: "bo-desk", state: "active" }] });
if (bound.ok) bound.close();
const failed = [...desk.steps, ...ceremony.steps].filter((step) => !step.ok);
if (!desk.ok || !ceremony.ok || !calendar.ok || !bound.ok) {
  console.error(JSON.stringify({ failed, calendar }, null, 2));
  process.exit(1);
}
console.log(`${desk.status} Ceremony ${ceremony.ms} ms. ${ceremony.steps.length} steps. ${calendar.detail} ${bound.detail}`);
