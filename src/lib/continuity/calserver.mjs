/**
 * qv-calserver@1
 * One ICS file on 127.0.0.1. Not a public calendar host.
 */
import http from "node:http";

/** @param {any} [ics] */
export function serveIcs(ics) {
  if (typeof ics !== "string" || !ics.includes("BEGIN:VCALENDAR")) return Promise.resolve({ ok: false, detail: "calendar refused" });
  return new Promise((resolve) => {
    const server = http.createServer((request, response) => {
      if (request.method === "GET" && request.url === "/calendar.ics") {
        response.writeHead(200, { "content-type": "text/calendar" });
        response.end(ics);
        return;
      }
      response.writeHead(404);
      response.end();
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      const reader = http.get(`http://127.0.0.1:${port}/calendar.ics`, (response) => {
        /** @type {any} */
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf8");
          server.close(() => resolve({ ok: body === ics && response.statusCode === 200, port, detail: "ICS served on 127.0.0.1. Not a public calendar host." }));
        });
      });
      reader.on("error", () => {
        server.close(() => resolve({ ok: false, detail: "calendar refused" }));
      });
    });
  });
}
