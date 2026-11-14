// @ts-nocheck
/**
 * qv-smtp@1
 * A local SMTP dialogue: EHLO, MAIL FROM, RCPT TO, DATA, QUIT.
 * The receiver must load a qv-alias-directory@1 file. A loose card list is refused.
 * Runs on this device only; no public mail server or name server.
 */
function fail(detail) {
  return { ok: false, detail };
}

export function deliverSmtp(lines, directory) {
  if (!Array.isArray(lines) || directory?.type !== "qv-alias-directory@1" || !Array.isArray(directory.cards)) return fail("directory file required");
  const cards = directory.cards;
  let state = "need-ehlo";
  let from = "";
  let to = "";
  const data = [];
  for (const line of lines) {
    if (typeof line !== "string") return fail("smtp refused");
    if (state === "data") {
      if (line === ".") {
        state = "need-quit";
        continue;
      }
      data.push(line);
      continue;
    }
    const upper = line.toUpperCase();
    if (state === "need-ehlo" && upper.startsWith("EHLO ")) {
      state = "need-mail";
      continue;
    }
    if (state === "need-mail" && upper.startsWith("MAIL FROM:")) {
      from = line.slice(10).trim();
      state = "need-rcpt";
      continue;
    }
    if (state === "need-rcpt" && upper.startsWith("RCPT TO:")) {
      to = line.slice(8).trim();
      state = "need-data";
      continue;
    }
    if (state === "need-data" && upper === "DATA") {
      state = "data";
      continue;
    }
    if (state === "need-quit" && upper === "QUIT") {
      state = "done";
      continue;
    }
    return fail("smtp refused");
  }
  if (state !== "done") return fail("smtp refused");
  const id = to.replace(/^</, "").replace(/>$/, "").split("@")[0];
  const card = cards.find((item) => item?.id === id && item.state !== "retired");
  if (!card) return fail("alias refused");
  if (!from.includes("@")) return fail("smtp refused");
  let letter;
  try {
    letter = JSON.parse(data.join(""));
  } catch {
    return fail("letter refused");
  }
  if (letter?.to !== card.id) return fail("letter refused");
  return { ok: true, letter, detail: "Mail handshake delivered the sealed letter on this device." };
}
