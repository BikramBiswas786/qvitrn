/**
 * DNS sinkhole for the site-down run. Answers 0.0.0.0 (A) and no address (AAAA) for vercel.app,
 * vercel.com and every subdomain of them (so *.vercel.app, including qvitrn.vercel.app and
 * qvitrn-desk.vercel.app); forwards every other query to UPSTREAM. Logs each query.
 *   sudo node scripts/seal/dns-sinkhole.mjs   (listens on 127.0.0.1:53; UPSTREAM default 10.0.0.2)
 */
import dgram from "node:dgram";
const UPSTREAM = process.env.UPSTREAM || "10.0.0.2";
const BLOCK = /(^|\.)vercel\.(app|com)$/i;
const sock = dgram.createSocket("udp4");
function qname(msg) {
  const labels = [];
  let o = 12;
  while (msg[o]) {
    labels.push(msg.subarray(o + 1, o + 1 + msg[o]).toString());
    o += msg[o] + 1;
  }
  return { name: labels.join("."), end: o + 5, type: msg.readUInt16BE(o + 1) };
}
sock.on("message", (msg, rinfo) => {
  const q = qname(msg);
  if (BLOCK.test(q.name)) {
    console.log(`BLOCK ${q.name} type=${q.type} -> ${q.type === 1 ? "0.0.0.0" : "no records"}`);
    const head = Buffer.from(msg.subarray(0, q.end));
    head[2] = 0x81 | (msg[2] & 0x01); // response, recursion desired copied
    head[3] = 0x80; // recursion available, NOERROR
    head.writeUInt16BE(1, 4);
    head.writeUInt16BE(q.type === 1 ? 1 : 0, 6);
    head.writeUInt16BE(0, 8);
    head.writeUInt16BE(0, 10);
    const ans = q.type === 1 ? Buffer.from([0xc0, 0x0c, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 0, 0, 0, 0]) : Buffer.alloc(0);
    sock.send(Buffer.concat([head, ans]), rinfo.port, rinfo.address);
    return;
  }
  console.log(`pass  ${q.name} type=${q.type}`);
  const up = dgram.createSocket("udp4");
  let open = true;
  const done = () => {
    if (!open) return;
    open = false;
    up.close();
  };
  up.on("message", (r) => {
    sock.send(r, rinfo.port, rinfo.address);
    done();
  });
  up.on("error", done);
  setTimeout(done, 5000).unref();
  up.send(msg, 53, UPSTREAM);
});
sock.bind(Number(process.env.PORT || 53), process.env.HOST || "127.0.0.1", () => console.log(`dns-sinkhole on ${process.env.HOST || "127.0.0.1"}:${process.env.PORT || 53}, upstream ${UPSTREAM}`));
