/**
 * End-to-end of the local desk plus the three-process deal.
 *   node scripts/e2e/continuity-all.mjs
 */
import { rehearseAll } from "../../src/lib/continuity/alldesk.mjs";
import { rehearseCeremony } from "../../src/lib/continuity/ceremony.mjs";

const desk = await rehearseAll();
const ceremony = await rehearseCeremony();
const failed = [...desk.steps, ...ceremony.steps].filter((step) => !step.ok);
if (!desk.ok || !ceremony.ok) {
  console.error(JSON.stringify(failed, null, 2));
  process.exit(1);
}
console.log(`${desk.status} Ceremony ${ceremony.ms} ms. ${ceremony.steps.length} steps.`);
