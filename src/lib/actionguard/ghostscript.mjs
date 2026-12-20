// @ts-nocheck
/** Document-renderer surface for Upload2Shell-class risk (CVE-2026-125396). Text patterns only. */

/** Ghostscript 10.08.0 is the Upload2Shell fix floor. */
export const GS_FIX = [10, 8, 0];

export function parseGhostscriptPins(text) {
  const pins = [];
  const re = /\bghostscript(?:[=<>~:\s-]+)v?(\d{1,3})\.(\d{1,3})(?:\.(\d{1,3}))?/gi;
  let match;
  while ((match = re.exec(text))) {
    pins.push({
      major: Number(match[1]),
      minor: Number(match[2]),
      patch: match[3] == null ? 0 : Number(match[3]),
      raw: match[0],
    });
  }
  return pins;
}

export function pinOlderThanFix(pin) {
  if (pin.major !== GS_FIX[0]) return pin.major < GS_FIX[0];
  if (pin.minor !== GS_FIX[1]) return pin.minor < GS_FIX[1];
  return pin.patch < GS_FIX[2];
}

export function documentDelegate(text) {
  return /\bgs\b[^\n]{0,48}(?:-dSAFER|-sDEVICE)|\b(?:magick|convert)\s+[^\n]*\.(?:ps|eps|pdf)\b|Imagick::(?:readImage|readImageBlob|pingImage)\b|EpsImagePlugin|\bload_eps\b|Image\.open\s*\([^)\n]*\.(?:eps|ps)\b|coder=["'](?:PS|EPS|PDF)["'][^>\n]{0,80}rights=["'](?:Read|Write|All)["']/i.test(text);
}

/**
 * @param {{ path: string, patch: string, text: string, finding: Function, lineOf: Function }} ctx
 */
export function ghostscriptFindings(ctx) {
  const { path, patch, text, finding, lineOf } = ctx;
  const out = [];
  const pins = parseGhostscriptPins(text);
  const old = pins.filter(pinOlderThanFix);
  const safe = pins.filter((pin) => !pinOlderThanFix(pin));
  const named = /\bghostscript\b/i.test(text);
  const delegate = documentDelegate(text);

  if (old.length) {
    const shown = old.map((pin) => `${pin.major}.${pin.minor}.${pin.patch}`).join(", ");
    out.push(finding({
      id: "GHOSTSCRIPT_UNPATCHED",
      category: "security",
      severity: "critical",
      path,
      line: lineOf(patch, /ghostscript/i),
      evidence: `Ghostscript pin ${shown} is older than 10.08.0 (Upload2Shell / CVE-2026-125396 fix). This is version text in the diff, not a scan of a running server.`,
      confidence: 0.88,
      fix: "Pin Ghostscript 10.08.0 or newer, then redeploy. Do not send untrusted PostScript, EPS, or PDF to the interpreter until the pin is current.",
    }));
  }

  if (delegate || (named && !safe.length && !old.length)) {
    out.push(finding({
      id: "UNTRUSTED_GHOSTSCRIPT",
      category: "security",
      severity: "high",
      path,
      line: lineOf(patch, /ghostscript|\bgs\b|convert|magick|Imagick|EpsImage|load_eps|coder=/i),
      evidence: safe.length
        ? "This diff names a document delegate (Ghostscript, ImageMagick, Imagick, or Pillow EPS). A pin at or above 10.08.0 is also present, so this is not the unpatched-pin finding. Pattern only; the file was not opened."
        : "This diff names Ghostscript or hands a PostScript, EPS, or PDF name to ImageMagick, Imagick, or Pillow. No pin at 10.08.0 or newer is in the change. Pattern only; the file was not opened.",
      confidence: 0.74,
      fix: "Use Ghostscript 10.08.0 or newer. Do not pass untrusted PostScript, EPS, or PDF through Ghostscript, ImageMagick, or Pillow. A patched pin does not remove the need to treat those formats as untrusted input.",
    }));
  }

  return out;
}
