import { packSuccessor, unpackSuccessor, type Successor } from "./successor.ts";

const text = new TextEncoder();

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function b64(bytes: Uint8Array): string {
  let raw = "";
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw);
}

function unb64(value: string): Uint8Array<ArrayBuffer> {
  const raw = atob(value);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

async function keyFrom(passphrase: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", text.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 100_000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function sealBackup(secretHex: string, passphrase: string): Promise<string> {
  if (!/^[0-9a-f]{64}$/.test(secretHex)) throw new Error("The secret is not 32 bytes.");
  if (passphrase.trim().length < 8) throw new Error("Use at least 8 characters. The issuer cannot reset this.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFrom(passphrase, salt);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, hexToBytes(secretHex)));
  return JSON.stringify({ v: 1, salt: b64(salt), iv: b64(iv), ct: b64(sealed) });
}

export async function openBackup(file: string, passphrase: string): Promise<string> {
  const parsed = JSON.parse(file) as { v?: number; salt?: string; iv?: string; ct?: string };
  if (parsed.v !== 1 || !parsed.salt || !parsed.iv || !parsed.ct) throw new Error("This is not a backup file.");
  const key = await keyFrom(passphrase, unb64(parsed.salt));
  try {
    const opened = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(parsed.iv) }, key, unb64(parsed.ct)));
    const hex = bytesToHex(opened);
    if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error("bad");
    return hex;
  } catch {
    throw new Error("The passphrase did not open the backup. The issuer cannot open it either.");
  }
}

const ACCOUNT_BYTES = 32 + 1952 + 4032;

export async function sealAccount(
  pack: { next: string; successor: Successor },
  passphrase: string,
): Promise<string> {
  if (!/^[0-9a-f]{64}$/.test(pack.next)) throw new Error("The secret is not 32 bytes.");
  if (passphrase.trim().length < 8) throw new Error("Use at least 8 characters. The issuer cannot reset this.");
  const plain = new Uint8Array(ACCOUNT_BYTES);
  plain.set(hexToBytes(pack.next), 0);
  plain.set(packSuccessor(pack.successor), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFrom(passphrase, salt);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
  return JSON.stringify({ v: 2, salt: b64(salt), iv: b64(iv), ct: b64(sealed) });
}

export async function openAccount(
  file: string,
  passphrase: string,
): Promise<{ next: string; successor: Successor | null }> {
  const parsed = JSON.parse(file) as { v?: number; salt?: string; iv?: string; ct?: string };
  if (parsed.v === 1) return { next: await openBackup(file, passphrase), successor: null };
  if (parsed.v !== 2 || !parsed.salt || !parsed.iv || !parsed.ct) throw new Error("This is not a backup file.");
  const key = await keyFrom(passphrase, unb64(parsed.salt));
  try {
    const opened = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(parsed.iv) }, key, unb64(parsed.ct)));
    if (opened.length !== ACCOUNT_BYTES) throw new Error("bad");
    const next = bytesToHex(opened.slice(0, 32));
    if (!/^[0-9a-f]{64}$/.test(next)) throw new Error("bad");
    return { next, successor: unpackSuccessor(opened.slice(32)) };
  } catch (cause) {
    if (cause instanceof Error && cause.message === "This is not a backup file.") throw cause;
    throw new Error("The passphrase did not open the backup. The issuer cannot open it either.");
  }
}
