import { runCustodyCli } from "./custody.ts";

const result = await runCustodyCli(process.argv.slice(2));
process.stdout.write(`${result.line}\n`);
process.exit(result.code);
