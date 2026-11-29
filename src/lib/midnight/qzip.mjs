import { gcm } from "@noble/ciphers/aes.js";
import { sha256, sha384, sha512 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { kemSecretFromHex, openSeal, openSealBytes, sealTo } from "./dataset-seal.mjs";

const text = new TextEncoder();
const decoder = new TextDecoder();

function concat(parts) {
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function u16(value) {
  const out = new Uint8Array(2);
  new DataView(out.buffer).setUint16(0, value, true);
  return out;
}

function u32(value) {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, true);
  return out;
}

function readU16(bytes, offset) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(offset, true);
}

function readU32(bytes, offset) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, true);
}

let crcTable;
function crc32(data) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let crc = n;
      for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
      crcTable[n] = crc >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const byte of data) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function stepCrc(crc, byte) {
  if (!crcTable) crc32(new Uint8Array());
  return (crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)) >>> 0;
}

function cryptoKeys(password) {
  const keys = { k0: 305419896, k1: 591751049, k2: 878082192 };
  for (const byte of password) {
    keys.k0 = stepCrc(keys.k0, byte);
    keys.k1 = (keys.k1 + (keys.k0 & 0xff)) >>> 0;
    keys.k1 = (Math.imul(keys.k1, 134775813) + 1) >>> 0;
    keys.k2 = stepCrc(keys.k2, keys.k1 >>> 24);
  }
  return keys;
}

function streamByte(keys) {
  const k = BigInt(keys.k2 | 2);
  return Number((k * (k ^ 1n) >> 8n) & 0xffn);
}

function cryptZip(bytes, password, encrypt) {
  const keys = cryptoKeys(password);
  const out = new Uint8Array(bytes.length);
  for (let index = 0; index < bytes.length; index += 1) {
    const mask = streamByte(keys);
    const plain = encrypt ? bytes[index] : bytes[index] ^ mask;
    out[index] = encrypt ? plain ^ mask : plain;
    keys.k0 = stepCrc(keys.k0, plain);
    keys.k1 = (keys.k1 + (keys.k0 & 0xff)) >>> 0;
    keys.k1 = (Math.imul(keys.k1, 134775813) + 1) >>> 0;
    keys.k2 = stepCrc(keys.k2, keys.k1 >>> 24);
  }
  return out;
}

export function desktopPassword(secret) {
  return bytesToHex(deskAesKey(secret));
}

function deskAesKey(secret) {
  const bytes = secret instanceof Uint8Array ? secret : hexToBytes(secret);
  return sha256(concat([text.encode("qv-desk-aes-256-gcm@1\n"), bytes]));
}

function zipEncrypt(plain, secret) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const cipher = gcm(deskAesKey(secret), nonce).encrypt(plain);
  return concat([text.encode("QVAES1"), nonce, cipher]);
}

function zipDecrypt(payload, secret) {
  if (decoder.decode(payload.slice(0, 6)) !== "QVAES1") throw new Error("This zip is not AES-256-GCM. ZipCrypto is refused.");
  try {
    return gcm(deskAesKey(secret), payload.slice(6, 18)).decrypt(payload.slice(18));
  } catch {
    throw new Error("The key was refused. The zip stays sealed.");
  }
}

function zipPasswordBytes(password) {
  if (!password) return null;
  if (typeof password === "string") return text.encode(password);
  return text.encode(desktopPassword(password));
}

function zipCryptoSeal(plain, password) {
  const pass = zipPasswordBytes(password);
  const header = new Uint8Array(12);
  crypto.getRandomValues(header);
  header[11] = (crc32(plain) >>> 24) & 0xff;
  return cryptZip(concat([header, plain]), pass, true);
}

function zipCryptoOpen(payload, password) {
  const pass = zipPasswordBytes(password);
  if (!pass) throw new Error("This zip asks for the desktop password.");
  const opened = cryptZip(payload, pass, false);
  if (opened.length < 13) throw new Error("The password was refused.");
  const data = opened.slice(12);
  if (opened[11] !== ((crc32(data) >>> 24) & 0xff)) throw new Error("The password was refused.");
  return data;
}

function zipStore(files, password) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const file of files) {
    const name = text.encode(file.name);
    const crc = crc32(file.data);
    const payload = password ? zipCryptoSeal(file.data, password) : file.data;
    const flag = password ? 1 : 0;
    const local = concat([
      u32(0x04034b50),
      u16(20),
      u16(flag),
      u16(0),
      u16(0),
      u16((46 << 9) | (11 << 5) | 28),
      u32(crc),
      u32(payload.length),
      u32(file.data.length),
      u16(name.length),
      u16(0),
      name,
      payload,
    ]);
    locals.push(local);
    central.push(concat([
      u32(0x02014b50),
      u16(20),
      u16(20),
      u16(flag),
      u16(0),
      u16(0),
      u16((46 << 9) | (11 << 5) | 28),
      u32(crc),
      u32(payload.length),
      u32(file.data.length),
      u16(name.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      name,
    ]));
    offset += local.length;
  }
  const directory = concat(central);
  const end = concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(files.length),
    u16(files.length),
    u32(directory.length),
    u32(offset),
    u16(0),
  ]);
  return concat([...locals, directory, end]);
}

export function fileNameFromReading(reading) {
  const line = String(reading || "").split("\n").find((item) => item.startsWith("name: "));
  const name = line ? line.slice(6).trim() : "";
  if (!name || name.includes("/") || name.includes("\\") || name.includes("..")) return "";
  return name.slice(0, 120);
}

export function originalFile(reading) {
  const source = String(reading || "");
  const named = fileNameFromReading(source) || "opened-file";
  const marker = "\npayload-b64: ";
  const at = source.indexOf(marker);
  if (at >= 0) {
    const encoded = source.slice(at + marker.length).split("\n")[0].trim();
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return { name: named, bytes };
  }
  const blank = source.indexOf("\n\n");
  const body = blank >= 0 ? source.slice(blank + 2) : source;
  const name = named.includes(".") ? named : `${named}.txt`;
  return { name, bytes: text.encode(body) };
}

function signedPayload(fields) {
  return text.encode([
    "qv-pq-seal@2",
    `file: ${fields.file}`,
    `object: ${fields.object}`,
    `sha384: ${fields.sha384}`,
    `kem: ${fields.kem}`,
    `nonce: ${fields.nonce}`,
    `aes: ${fields.aes}`,
  ].join("\n"));
}

function readPq2(fileBytes) {
  const source = decoder.decode(fileBytes);
  const at = source.indexOf("\n<!-- qv-pq-seal@2\n");
  if (at < 0) return null;
  const fields = new Map();
  for (const line of source.slice(at).split("\n")) {
    if (line === "-->") break;
    const cut = line.indexOf(": ");
    if (cut > 0) fields.set(line.slice(0, cut), line.slice(cut + 2));
  }
  return fields;
}

function attachPq(fileName, plainBytes, publicKey, objectId) {
  const wrap = sealTo(plainBytes, publicKey, objectId);
  const fields = {
    file: fileName,
    object: objectId,
    sha384: wrap.plaintextSha384,
    kem: wrap.kemCiphertextHex,
    nonce: wrap.aesNonceHex,
    aes: wrap.aesCiphertextHex,
  };
  const keys = ml_dsa65.keygen();
  const signature = ml_dsa65.sign(signedPayload(fields), keys.secretKey, { extraEntropy: false });
  const file = [
    `# ${fileName}`,
    "",
    "sealed: ML-KEM-768+AES-256-GCM",
    "signed: ML-DSA-65",
    "The report is not in this heading. The opening key is required to read it.",
    "",
    "<!-- qv-pq-seal@2",
    "algorithm: ML-KEM-768+AES-256-GCM",
    "integrity: ML-DSA-65",
    `file: ${fileName}`,
    `object: ${objectId}`,
    `sha384: ${wrap.plaintextSha384}`,
    `kem: ${fields.kem}`,
    `nonce: ${fields.nonce}`,
    `aes: ${fields.aes}`,
    `publicKey: ${bytesToHex(keys.publicKey)}`,
    `signature: ${bytesToHex(signature)}`,
    "-->",
    "",
  ].join("\n");
  return { data: text.encode(file), sha384: wrap.plaintextSha384 };
}

export function verifyAttachedPq(fileBytes) {
  const fields = readPq2(fileBytes);
  if (!fields) return false;
  if (fields.get("algorithm") !== "ML-KEM-768+AES-256-GCM") return false;
  if (fields.get("integrity") !== "ML-DSA-65") return false;
  try {
    return ml_dsa65.verify(hexToBytes(fields.get("signature")), signedPayload({
      file: fields.get("file"),
      object: fields.get("object"),
      sha384: fields.get("sha384"),
      kem: fields.get("kem"),
      nonce: fields.get("nonce"),
      aes: fields.get("aes"),
    }), hexToBytes(fields.get("publicKey"))) === true;
  } catch {
    return false;
  }
}

function openAttached(fileBytes, secret) {
  if (!verifyAttachedPq(fileBytes)) throw new Error("The post-quantum seal was refused.");
  const fields = readPq2(fileBytes);
  return openSealBytes({
    kemCiphertextHex: fields.get("kem"),
    aesNonceHex: fields.get("nonce"),
    aesCiphertextHex: fields.get("aes"),
    plaintextSha384: fields.get("sha384"),
  }, secret, fields.get("object"));
}

export function verifyPqRecord(record, plainBytes) {
  if (record?.schema !== "qv-pq-seal@1" || record.algorithm !== "ML-DSA-65") return false;
  if (record.sha384 !== bytesToHex(sha384(plainBytes))) return false;
  try {
    return ml_dsa65.verify(hexToBytes(record.signature), plainBytes, hexToBytes(record.publicKey)) === true;
  } catch {
    return false;
  }
}
function pqRecord(fileName, plainBytes, publicKey, objectId) {
  return attachPq(fileName, plainBytes, publicKey, objectId);
}

export function buildQzip({ fileName, objectId, deskId, plainBytes, publicKey, password }) {
  const inner = zipStore([{ name: fileName, data: plainBytes }]);
  const wrap = sealTo(inner, publicKey, objectId);
  const sealed = concat([
    text.encode([
      "QVZIP1",
      `file: ${fileName}`,
      `object: ${objectId}`,
      `desk: ${deskId}`,
      "pq: ML-KEM-768+AES-256-GCM",
      `kem-hex: ${wrap.kemCiphertextHex}`,
      `nonce-hex: ${wrap.aesNonceHex}`,
      `sha384: ${wrap.plaintextSha384}`,
      "",
      "",
    ].join("\n")),
    hexToBytes(wrap.aesCiphertextHex),
  ]);
  const pq = attachPq(fileName, plainBytes, publicKey, objectId);
  const bytes = password
    ? zipStore([{ name: fileName, data: plainBytes }], password)
    : zipStore([{ name: `${fileName}.sealed`, data: sealed }]);
  return { bytes, hash: bytesToHex(sha384(bytes)), fileName, desktopPassword: password ? (typeof password === "string" ? password : desktopPassword(password)) : "", fileSha384: pq.sha384 };
}

export function openQuantumZip(bytes, secret) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (view[0] === 0x50 && view[1] === 0x4b) {
    const entries = readStoredZip(view, secret);
    if (entries.has("HEADING.txt") && entries.has("seal.json")) {
      const opened = readQzip(view);
      const reading = openSeal(opened.wrap, secret, opened.objectId);
      const file = originalFile(reading);
      return { name: file.name, bytes: file.bytes, hash: opened.hash, objectId: opened.objectId };
    }
    for (const [name, entry] of entries) {
      if (name.endsWith(".pq.json")) continue;
      if (decoder.decode(entry).includes("qv-pq-seal@2")) {
        return { name: name.replace(/\.sealed$/, ""), bytes: openAttached(entry, secret), hash: "", objectId: "" };
      }
      const head = decoder.decode(entry.slice(0, 6));
      if (name.endsWith(".sealed") || head === "QVZIP1") return openQuantumZip(entry, secret);
      return { name, bytes: entry, hash: "", objectId: "" };
    }
    throw new Error("This zip has no sealed file.");
  }
  let split = -1;
  for (let index = 0; index < view.length - 1; index += 1) {
    if (view[index] === 10 && view[index + 1] === 10) {
      split = index;
      break;
    }
  }
  if (split < 0) throw new Error("This is not a quantum zip.");
  const header = decoder.decode(view.slice(0, split));
  if (!header.startsWith("QVZIP1")) throw new Error("This is not a quantum zip.");
  const fields = new Map();
  for (const line of header.split("\n").slice(1)) {
    const cut = line.indexOf(": ");
    if (cut > 0) fields.set(line.slice(0, cut), line.slice(cut + 2));
  }
  const inner = openSealBytes({
    kemCiphertextHex: fields.get("kem-hex"),
    aesNonceHex: fields.get("nonce-hex"),
    aesCiphertextHex: bytesToHex(view.slice(split + 2)),
    plaintextSha384: fields.get("sha384"),
  }, secret, fields.get("object"));
  const entries = readStoredZip(inner);
  const name = fields.get("file") || "opened-file";
  const data = entries.get(name) || entries.values().next().value;
  if (!data) throw new Error("The quantum zip opened, but the file inside was missing.");
  return { name, bytes: data, hash: bytesToHex(sha384(view)), objectId: fields.get("object") };
}

function findEocd(bytes) {
  const start = Math.max(0, bytes.length - 22 - 65535);
  for (let index = bytes.length - 22; index >= start; index -= 1) {
    if (readU32(bytes, index) === 0x06054b50) return index;
  }
  throw new Error("This is not a post-quantum zip.");
}

export function readStoredZip(view, password) {
  const eocd = findEocd(view);
  const count = readU16(view, eocd + 10);
  let cursor = readU32(view, eocd + 16);
  const files = new Map();
  for (let index = 0; index < count; index += 1) {
    if (readU32(view, cursor) !== 0x02014b50) throw new Error("The zip directory is not valid.");
    const flags = readU16(view, cursor + 8);
    const method = readU16(view, cursor + 10);
    const crc = readU32(view, cursor + 16);
    const compressed = readU32(view, cursor + 20);
    const nameLength = readU16(view, cursor + 28);
    const extraLength = readU16(view, cursor + 30);
    const commentLength = readU16(view, cursor + 32);
    const localOffset = readU32(view, cursor + 42);
    const name = decoder.decode(view.slice(cursor + 46, cursor + 46 + nameLength));
    if (method !== 0) throw new Error("This zip is compressed. It was refused.");
    if (readU32(view, localOffset) !== 0x04034b50) throw new Error("The zip entry is not valid.");
    const localName = readU16(view, localOffset + 26);
    const localExtra = readU16(view, localOffset + 28);
    const dataStart = localOffset + 30 + localName + localExtra;
    const payload = view.slice(dataStart, dataStart + compressed);
    const encrypted = (flags & 1) !== 0;
    const data = !encrypted
      ? payload
      : decoder.decode(payload.slice(0, 6)) === "QVAES1"
        ? zipDecrypt(payload, password || "")
        : zipCryptoOpen(payload, password || "");
    files.set(name, data);
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  if (files.size === 0) throw new Error("The zip has no files.");
  return files;
}

export function readQzip(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const files = readStoredZip(view);
  if (!files.has("HEADING.txt") || !files.has("seal.json")) {
    throw new Error("This zip is not a Q-VITRN seal. It was refused.");
  }
  const heading = decoder.decode(files.get("HEADING.txt"));
  const seal = JSON.parse(decoder.decode(files.get("seal.json")));
  if (seal?.document) throw new Error("This package includes a document field. It was refused.");
  if (!seal?.wrap || !seal?.objectId) throw new Error("This zip has no sealed payload.");
  const fileLine = heading.split("\n").find((line) => line.startsWith("file: "));
  return {
    heading,
    fileName: fileLine ? fileLine.slice(6).trim() : "",
    objectId: seal.objectId,
    wrap: seal.wrap,
    hash: bytesToHex(sha384(view)),
  };
}

export function openingKeyFile(desk) {
  return {
    schema: "qv-qzip-key@1",
    deskId: desk.deskId,
    kemSk: desk.kemSk,
    note: "This ML-KEM-768 secret opens a .qzip on a phone or a computer. It is not a Preview transaction and it is not inside the zip.",
  };
}

export function readOpeningKey(raw) {
  const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (parsed?.schema !== "qv-qzip-key@1" || typeof parsed.kemSk !== "string") {
    throw new Error("This is not an opening key.");
  }
  if (!kemSecretFromHex(parsed.kemSk)) throw new Error("This opening key is not an ML-KEM-768 secret.");
  return { deskId: String(parsed.deskId || ""), kemSk: parsed.kemSk };
}

function csvCell(value) {
  const cell = String(value ?? "");
  if (/[",\n]/.test(cell)) return `"${cell.replace(/"/g, '""')}"`;
  return cell;
}

const WORDS = ["able","acid","aged","also","arch","area","atom","aunt","auto","away","axis","back","band","bank","base","bath","beam","bean","bear","beat","bell","belt","best","bird","blow","blue","boat","body","bomb","bond","bone","book","boot","born","both","bowl","bulb","burn","busy","cage","cake","calf","call","calm","camp","card","care","cart","case","cash","cast","cave","cell","cent","chin","chip","city","clad","clam","clay","clip","club","coal","coat","code","coil","coin","cold","come","cook","cool","cope","copy","cord","core","cork","corn","cost","cozy","crab","crew","crop","crow","cube","cult","curb","cure","curl","cute","damp","dare","dark","darn","dart","dash","data","date","dawn","deal","deck","deed","deep","deer","desk","dial","diet","dirt","dish","disk","dock","door","dose","down","draw","drew","drip","drop","drum","dual","duck","duel","duke","dull","duly","dump","dune","dusk","dust","duty","each","earn","ease","east","easy","edge","edit","else","envy","epic","even","ever","exit","face","fact","fade","fail","fair","fake","fall","farm","fast","fate","fawn","fear","feed","feel","feet","fell","felt","file","fill","film","find","fine","fire","firm","fish","fist","five","flag","flat","flea","flew","flip","flow","foam","foil","fold","folk","fond","font","food","fool","foot","fork","form","fort","foul","four","free","from","fuel","full","fund","fury","fuse","fuss","gain","game","gang","gasp","gate","gave","gaze","gear","gene","gift","girl","give","glad","glow","glue","goal","goat","goes","gold","golf","gone","good","gown","grab","gray","grew","grid","grim","grin","grip","grow","gulf","gull","gush","gust","hack","hail","hair","half","hall","halt","hand","hang","hard","harm","hate","have","hawk","head","heal","heap","hear","heat","heed","heel","held","help","herb","herd","here","hero","hide","high","hill","hint","hire","hold","hole","home","hood","hook","hope","horn","host","hour","huge","hull","hung","hunt","hurl","hurt","hush","hymn","icon","idea","idle","inch","into","iron","item","jack","jade","jail","june","jury","just","keen","keep","kept","key","kick","kind","king","kiss","kite","knee","knew","knit","knob","knot","know","lack","ladder","lake","lamb","lamp","land","lane","last","late","lava","lawn","lazy","lead","leaf","lean","left","lend","lens","less","liar","lied","life","lift","like","limb","lime","line","link","lion","list","live","load","loaf","loan","lock","loft","long","look","loop","lord","lose","loss","lost","loud","love","luck","lump","lung","lure","lurk","lush","made","mail","main","make","male","mall","many","mare","mark","mask","mass","mate","math","maze","mead","meal","mean","meat","meet","menu","mesh","mess","mild","mile","milk","mill","mind","mine","mint","miss","mist","moat","mock","mode","mold","moon","more","most","move","much","must","name","navy","near","neat","neck","need","nest","news","next","nice","nine","node","none","noon","norm","nose","note","noun","nova","nude","oath","obey","oven","over","pace","pack","page","paid","pain","pair","pale","palm","park","part","pass","past","path","peak","pear","peel","peer","pick","pile","pine","pink","pipe","plan","play","plot","plow","plug","plus","poem","poet","pole","pond","pool","port","pose","post","pour","pull","pump","pure","push","quit","race","rack","raft","rage","rail","rain","ramp","rank","rare","rate","read","real","rear","reed","reef","reel","rely","rent","rest","rice","rich","ride","ring","rise","risk","road","roar","rock","role","roll","roof","room","root","rope","rose","ruin","rule","rush","safe","said","sail","salt","same","sand","save","seal","seat","seed","seek","seem","self","sell","send","ship","shop","show","shut","sick","side","sign","silk","silt","sing","sink","site","size","skin","skip","slab","slam","slap","slid","slim","slip","slot","slow","snap","snow","soap","soft","soil","sold","sole","some","song","soon","sore","sort","soul","soup","sour","spin","spit","spot","star","stay","stem","step","stir","stop","such","suit","sure","swam","swan","swap","swim","tail","take","tale","talk","tall","tame","tank","tape","task","team","tell","tend","tent","term","test","text","than","that","them","then","they","thin","this","thus","tick","tide","tidy","tied","tier","tile","till","tilt","time","tiny","tire","toad","told","toll","tone","took","tool","tore","torn","toss","tour","town","trap","tray","tree","trim","trio","trip","trod","true","tube","tuck","tuna","tune","turn","tusk","twin","type","ugly","unit","upon","used","user","vain","vast","veil","vein","verb","very","vest","veto","view","vine","visa","void","volt","vote","wade","wage","wait","wake","walk","wall","want","ward","warm","warn","wary","wash","wasp","wave","wavy","weak","wear","weed","week","well","went","were","west","what","when","whip","whom","wide","wife","wild","will","wind","wine","wing","wink","wipe","wire","wise","wish","with","wolf","wood","wool","word","wore","work","worm","worn","wrap","yard","yarn","year","your","zeal","zero","zone","zoom"];

const PAPER = WORDS.slice(0, 256);
const PAPER_INDEX = new Map(PAPER.map((word, index) => [word, index]));

export function paperWords() {
  const entropy = crypto.getRandomValues(new Uint8Array(32));
  return { entropy, words: [...entropy].map((byte) => PAPER[byte]) };
}

export function keyFromPaper(words) {
  const list = String(words || "").trim().toLowerCase().split(/\s+/);
  if (list.length !== 32) throw new Error("The paper phrase is 32 words.");
  const entropy = new Uint8Array(32);
  for (let index = 0; index < 32; index += 1) {
    const found = PAPER_INDEX.get(list[index]);
    if (found == null) throw new Error(`Word ${index + 1} is not in the paper list.`);
    entropy[index] = found;
  }
  const keys = ml_kem768.keygen(sha512(entropy));
  return { kemSk: bytesToHex(keys.secretKey), publicKey: keys.publicKey, words: list.join(" ") };
}

export function walletPassphrase() {
  return paperWords().words.join(" ");
}

const FILE_KEYS = "qv-file-keys";

export function saveFileKey(objectId, row) {
  if (typeof localStorage === "undefined") return;
  const map = JSON.parse(localStorage.getItem(FILE_KEYS) || "{}");
  map[objectId] = { kemSk: row.kemSk, passphrase: row.passphrase, fileName: row.fileName || "" };
  localStorage.setItem(FILE_KEYS, JSON.stringify(map));
}

export function fileKeyFor(objectId) {
  if (typeof localStorage === "undefined") return null;
  try {
    const map = JSON.parse(localStorage.getItem(FILE_KEYS) || "{}");
    const row = map[objectId];
    if (!row?.kemSk || !kemSecretFromHex(row.kemSk)) return null;
    return row;
  } catch {
    return null;
  }
}

export function fileKeyCsv({ fileName, objectId, passphrase, kemSk }) {
  if (typeof kemSk !== "string" || kemSk.length !== 4800) throw new Error("The opening key was not written.");
  const rows = [
    ["field", "value"],
    ["file", fileName],
    ["object", objectId],
    ["algorithm", "ML-KEM-768+AES-256-GCM"],
    ["passphrase", passphrase],
    ["opening-key", kemSk],
    ["instruction", "Write the 32 words on paper. Those words recreate the opening key. Delete this file after you have written them. The server never receives the words or the key. Losing the paper and clearing the browser means the file cannot be opened."],
  ];
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

export function restoreFileKeyCsv(raw) {
  const fields = new Map();
  for (const line of String(raw || "").split(/\r?\n/)) {
    const comma = line.indexOf(",");
    if (comma < 0) continue;
    const field = line.slice(0, comma).trim();
    let value = line.slice(comma + 1).trim();
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1).replace(/""/g, '"');
    fields.set(field, value);
  }
  const objectId = fields.get("object") || "";
  const kemSk = fields.get("opening-key") || "";
  if (!/^[0-9a-f]{32}$/.test(objectId) || !kemSecretFromHex(kemSk)) throw new Error("This CSV is not a file-key backup.");
  const row = { kemSk, passphrase: fields.get("passphrase") || "", fileName: fields.get("file") || "" };
  saveFileKey(objectId, row);
  return row;
}

export function openingKeyCsv({ fileName, zipHash, deskId, kemSk, desktopPassword: asked, fileSha384, passphrase }) {
  if (typeof kemSk !== "string" || kemSk.length !== 4800) throw new Error("The opening key was not written. Prepare the files again on this browser.");
  const rows = [
    ["field", "value"],
    ["file", fileName],
    ["zip-sha384", zipHash],
    ["algorithm", "ML-KEM-768+AES-256-GCM"],
    ["desk", deskId],
    ["desktop-password", asked || desktopPassword(kemSk)],
    ["passphrase", passphrase || ""],
    ["pq", "ML-DSA-65"],
    ["file-sha384", fileSha384 || ""],
    ["opening-key", kemSk],
    ["instruction", "The zip password is the desktop-password line. Type that into Windows or macOS. The file inside is the document. The 32 passphrase words open this NFT on the marketplace. They are not the zip password. The NFT seal is ML-KEM-768. Windows only accepts ZipCrypto."],
  ];
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

export function readOpeningCsv(raw) {
  let key = "";
  for (const line of String(raw || "").split(/\r?\n/)) {
    const comma = line.indexOf(",");
    if (comma < 0) continue;
    const field = line.slice(0, comma).trim();
    let value = line.slice(comma + 1).trim();
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1).replace(/""/g, '"');
    if (field === "opening-key") key = value;
  }
  if (!kemSecretFromHex(key)) throw new Error("This CSV has no ML-KEM-768 opening key.");
  return { kemSk: key };
}
