import { config } from "zod";

// zod probes `Function("")` to decide whether it may compile validators. The production CSP has no
// 'unsafe-eval', so in a browser that probe is a CSP violation on every page. Import this module
// before any module that builds a zod schema so the browser uses the interpreted path instead.
if (typeof window !== "undefined") config({ jitless: true });
