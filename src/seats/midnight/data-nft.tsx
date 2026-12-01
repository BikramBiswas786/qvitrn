import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { classifyWallets, connectionDecision, explainConnectError, within } from "@/lib/midnight/connector.mjs";
import { ciphertextSha384, generateDeskKeys, holdMessage, sealTo, signDesk, signPqWrap } from "@/lib/midnight/dataset-seal.mjs";
import { readRecentTxs } from "@/lib/midnight/preview-balance.mjs";
import { fileKeyCsv, keyFromPaper, paperWords, restoreFileKeyCsv, saveFileKey } from "@/lib/midnight/qzip.mjs";
import { findFreshReceipt, startReceiptTransfer, finishShieldedTransfer, rememberHold, rememberPending, pendingFor, holdsFor, clearPending } from "@/lib/midnight/wallet-pay.mjs";
import { MODES, planHold } from "@/lib/midnight/data-nft-mode.mjs";
import { QHT, holderWitness } from "@/lib/midnight/qht.mjs";

const MAX_BYTES = 60_000;
const WALLET_KEYS = "qv-wallet-desk-v1";
const LAST_WALLET = "qv-wallet-last-v1";
const SESSION_KEY = "qv-desk-session-v1";

type Connected = {
  getConnectionStatus?: () => Promise<{ status?: string; networkId?: string }>;
  getUnshieldedAddress?: () => Promise<unknown>;
  getShieldedAddresses?: () => Promise<{ shieldedAddress?: string }>;
  getShieldedBalances?: () => Promise<Record<string, bigint | string | number>>;
  makeTransfer?: (outputs: Array<{ kind: string; type: string; tokenType: string; value: bigint; recipient: string }>, options?: { payFees?: boolean }) => Promise<{ tx?: string } | string>;
  submitTransaction?: (tx: string | { tx?: string }) => Promise<unknown>;
};

type Found = {
  name?: string;
  apiVersion?: string;
  rdns?: string;
  connect: (networkId: string) => Promise<Connected>;
};

type Desk = {
  name: string;
  deskId: string;
  dsaPk: string;
  dsaSk: string;
  kemPk: string;
  kemSk: string;
};

type Pending = {
  objectId: string;
  title: string;
  kind: "NFT" | "SFT";
  supply: number;
  desk: Desk;
  sealed: {
    kemCiphertextHex: string;
    aesNonceHex: string;
    aesCiphertextHex: string;
    plaintextSha384: string;
  };
  ciphertextSha384: string;
  kemPkSha384: string;
  seen: string[];
};

let session: { api: Connected; address: string; shielded: string; shieldedType: string } | null = null;

function bag() {
  return (window as unknown as { midnight?: Record<string, Found> }).midnight;
}

function readAddress(value: unknown) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "unshieldedAddress" in value) {
    const inner = (value as { unshieldedAddress?: unknown }).unshieldedAddress;
    if (typeof inner === "string") return inner;
  }
  return "";
}

function b64(bytes: Uint8Array) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

function sensitiveHints(bytes: Uint8Array) {
  let text = "";
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return [] as string[];
  }
  const hits: string[] = [];
  if (/\b[2-9]\d{3}\s?\d{4}\s?\d{4}\b/.test(text)) hits.push("a 12-digit identity number");
  if (/\b[A-Z]{5}\d{4}[A-Z]\b/.test(text)) hits.push("a PAN-shaped token");
  if (/\b(?:account|a\/c|acct)[:\s#-]*\d{6,18}\b/i.test(text)) hits.push("an account number");
  return hits;
}

function documentText(name: string, bytes: Uint8Array, hints: string[]) {
  const sha = bytesToHex(sha384(bytes));
  let text = "";
  let binary = false;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (text.includes("\u0000")) binary = true;
  } catch {
    binary = true;
  }
  const head = `qv-owner-doc@1\nname: ${name}\nbytes: ${bytes.length}\nsha384: ${sha}\nsensitive: ${hints.join(", ") || "none"}\n`;
  if (!binary && text.length <= 50_000) return `${head}\n${text}`;
  return `${head}\nbinary: yes\npayload-b64: ${b64(bytes)}`;
}

function loadDesk(address: string): Desk | null {
  try {
    const raw = localStorage.getItem(WALLET_KEYS);
    const map = raw ? (JSON.parse(raw) as Record<string, Desk>) : {};
    const hit = map[address];
    if (!hit?.deskId?.startsWith("desk_") || !hit.kemSk || !hit.dsaSk) return null;
    return hit;
  } catch {
    return null;
  }
}

function saveDesk(address: string, desk: Desk) {
  const raw = localStorage.getItem(WALLET_KEYS);
  const map = raw ? (JSON.parse(raw) as Record<string, Desk>) : {};
  map[address] = desk;
  localStorage.setItem(WALLET_KEYS, JSON.stringify(map));
  localStorage.setItem(LAST_WALLET, address);
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(desk));
}

export function DataNftPage() {
  const [address, setAddress] = useState("");
  const [walletName, setWalletName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<"NFT" | "SFT">("NFT");
  const [storageMode, setStorageMode] = useState(0);
  const [postCells, setPostCells] = useState(false);
  const [supply, setSupply] = useState(2);
  const [busy, setBusy] = useState(false);
  const [waitLabel, setWaitLabel] = useState("");
  const [ack, setAck] = useState(false);
  const [hints, setHints] = useState<string[]>([]);
  const [note, setNote] = useState("Connect Lace or 1AM on Midnight Preview, then add a file.");
  const [receipt, setReceipt] = useState<Record<string, unknown> | null>(null);
  const [backup, setBackup] = useState("");
  const [paperObject, setPaperObject] = useState("");
  const [paperPhrase, setPaperPhrase] = useState("");
  const [restoreNote, setRestoreNote] = useState("");
  const [csvNote, setCsvNote] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);

  useEffect(() => {
    const found = classifyWallets(bag());
    if (found.compatible.length === 0) {
      setNote("No Lace or 1AM extension is injected. Install one on desktop Chrome or Edge, switch it to Midnight Preview, and press Connect. This page never asks for a recovery phrase.");
    }
  }, []);

  async function connect() {
    const found = classifyWallets(bag());
    const first = found.compatible[0] as Found | undefined;
    if (!first) {
      setNote("No compatible wallet. Install Lace or 1AM, switch the network to Midnight Preview, reload, and press Connect again.");
      return;
    }
    setBusy(true);
    setNote("Waiting for Lace or 1AM. Approve the prompt in the wallet. This page stops after 20 seconds if the wallet does not answer.");
    try {
      const api = await within(
        first.connect("preview"),
        20_000,
        "Lace or 1AM did not answer. On a phone, open this page inside the 1AM browser and stay on PREV. On a computer, approve the extension popup. Nothing was stored.",
      );
      setNote("The wallet answered. Reading the Preview address.");
      const owner = readAddress(
        await within(
          api.getUnshieldedAddress?.() ?? Promise.resolve(undefined),
          12_000,
          "The wallet opened but did not return an address. Switch it to Midnight Preview and press Connect again.",
        ),
      );
      let status: { status?: string; networkId?: string } | undefined;
      try {
        status = await within(api.getConnectionStatus?.() ?? Promise.resolve(undefined), 4_000, "status unread");
      } catch {
        status = undefined;
      }
      const decision = connectionDecision(status, owner);
      if (!decision.ok) {
        setNote(decision.reason);
        return;
      }
      if (!owner.startsWith("mn_addr_preview")) {
        setNote("The wallet did not return a Preview unshielded address. Nothing was minted.");
        return;
      }
      setAddress(owner);
      setWalletName(first.name || first.rdns || "Preview wallet");
      let shielded = "";
      let shieldedType = "0000000000000000000000000000000000000000000000000000000000000000";
      try {
        const addresses = await api.getShieldedAddresses?.();
        shielded = String(addresses?.shieldedAddress || "");
      } catch {
        shielded = "";
      }
      try {
        const balances = await api.getShieldedBalances?.();
        const found = Object.entries(balances || {}).find(([, amount]) => {
          try {
            return BigInt(amount) > 0n;
          } catch {
            return false;
          }
        });
        if (found) shieldedType = found[0];
      } catch {
        /* native token remains the type */
      }
      session = { api, address: owner, shielded, shieldedType };
      localStorage.setItem(LAST_WALLET, owner);
      const savedPending = pendingFor(owner);
      const held = (holdsFor(owner) as Array<Record<string, string>>).find((row) => !row.payTx && row.objectId && row.plaintextSha384 && row.kemCiphertextHex);
      const saved = savedPending || (held
        ? {
            objectId: held.objectId,
            title: held.title,
            kind: held.kind === "SFT" ? "SFT" : "NFT",
            supply: Number(held.supply) || 1,
            deskId: held.deskId,
            seen: [],
            sealed: {
              kemCiphertextHex: held.kemCiphertextHex,
              aesNonceHex: held.aesNonceHex,
              aesCiphertextHex: held.aesCiphertextHex,
              plaintextSha384: held.plaintextSha384,
            },
          }
        : null);
      const desk = loadDesk(owner);
      if (saved && desk && desk.deskId === saved.deskId) {
        const sealed = saved.sealed;
        setPending({
          objectId: saved.objectId,
          title: saved.title || "Dataset",
          kind: saved.kind === "SFT" ? "SFT" : "NFT",
          supply: Number(saved.supply) || 1,
          desk,
          sealed,
          ciphertextSha384: saved.ciphertextSha384 || ciphertextSha384(sealed),
          kemPkSha384: saved.kemPkSha384 || bytesToHex(sha384(new TextEncoder().encode(sealed.kemCiphertextHex))),
          seen: Array.isArray(saved.seen) ? saved.seen : [],
        });
        setNote("A payment was already submitted from this browser. Press Find the receipt. This does not pay again.");
      } else if (!shielded.startsWith("mn_shield-addr")) {
        setNote(`${first.name || "Wallet"} connected, but it did not return a shielded address. Stay on Midnight Preview and press Connect again. A mint cannot open the approval without it.`);
      } else {
        setNote(decision.reason || `${first.name || "Wallet"} connected. This address pays 1 tNIGHT and holds the NFT.`);
      }
    } catch (cause) {
      setNote(explainConnectError(cause));
    } finally {
      setBusy(false);
    }
  }

  async function recordHeld(payTx: string, pendingRow: Pending) {
    const message = holdMessage(pendingRow.objectId, address, pendingRow.desk.deskId, pendingRow.sealed.plaintextSha384, payTx);
    const pq = signPqWrap({
      objectId: pendingRow.objectId,
      owner: address,
      plaintextSha384: pendingRow.sealed.plaintextSha384,
      ciphertextSha384: pendingRow.ciphertextSha384,
      kemPkSha384: pendingRow.kemPkSha384,
      payTx,
    }, pendingRow.desk.dsaSk);
    rememberHold(address, {
      objectId: pendingRow.objectId,
      title: pendingRow.title,
      deskId: pendingRow.desk.deskId,
      payTx,
      ...pendingRow.sealed,
    });
    const sent = await fetch("/api/midnight/data-nft", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        op: "hold",
        owner: address,
        objectId: pendingRow.objectId,
        title: pendingRow.title,
        kind: pendingRow.kind,
        supply: pendingRow.supply,
        deskId: pendingRow.desk.deskId,
        dsaPk: pendingRow.desk.dsaPk,
        sig: signDesk(message, pendingRow.desk.dsaSk),
        pqWrap: JSON.stringify(pq),
        payTx,
        plaintextSha384: pendingRow.sealed.plaintextSha384,
        storageMode,
      }),
    });
    const body = (await sent.json()) as Record<string, unknown>;
    const pay = String(body.payTx || payTx);
    let cellNote = "";
    if (postCells && storageMode === 1) {
      const wrapPayload = JSON.stringify({
        schema: "qv-data-nft-wrap@1",
        objectId: pendingRow.objectId,
        kemCiphertextHex: pendingRow.sealed.kemCiphertextHex,
        aesNonceHex: pendingRow.sealed.aesNonceHex,
        aesCiphertextHex: pendingRow.sealed.aesCiphertextHex,
        plaintextSha384: pendingRow.sealed.plaintextSha384,
      });
      try {
        const anchored = await fetch("/api/midnight/data-nft", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            op: "anchor",
            objectId: pendingRow.objectId,
            owner: address,
            payload: wrapPayload,
          }),
        });
        const cells = (await anchored.json()) as { ok?: boolean; detail?: string; cells?: string[] };
        if (cells.ok) cellNote = ` ${cells.detail || `Ciphertext cells: ${(cells.cells || []).join(", ")}`}`;
      } catch {
        cellNote = " Ciphertext cells could not be posted. The receipt is still the chain record.";
      }
    } else {
      try {
        const planned = planHold({
          mode: storageMode,
          plaintextSha384: pendingRow.sealed.plaintextSha384,
          objectId: pendingRow.objectId,
        });
        cellNote = ` Mode ${planned.key}. Commitment ${planned.commitment}. No server cell.`;
      } catch {
        cellNote = " No server cell. The phrase stayed in this browser.";
      }
    }
    const chain = {
      network: "Midnight Preview",
      objectId: String(body.objectId || pendingRow.objectId),
      owner: String(body.owner || address),
      title: pendingRow.title,
      file: file?.name || pendingRow.title,
      kind: pendingRow.kind,
      supply: pendingRow.supply,
      deskId: pendingRow.desk.deskId,
      plaintextSha384: pendingRow.sealed.plaintextSha384,
      pq: {
        algorithm: pq.algorithm,
        signatures: pq.signatures,
        ciphertextSha384: pq.ciphertextSha384,
        kemPkSha384: pq.kemPkSha384,
        payTx: pq.payTx,
        verified: true,
        note: "The Midnight transfer is not a PQ transaction. These two signatures cover the document hash, the ciphertext hash, and this tx hash. The opening key is not in this record.",
      },
      payTx: pay,
      manifestUrl: String(body.manifestUrl || (pay ? `https://www.midnightexplorer.com/preview/tx/${pay}` : "")),
      detail: String(body.detail || "") + cellNote,
    };
    if (!body.ok) {
      if (String(body.detail || "").includes("already held")) {
        setPending(null);
        clearPending();
        chain.detail = "Already held. Open this object id on the marketplace. Choose the key CSV there. Do not paste part of the key.";
        setReceipt(chain);
        setNote(`Already held. Object id ${chain.objectId}. Open the marketplace on this browser, or choose the key CSV. The object id is the objectId line in the downloaded JSON. The 32 words are the passphrase line in the key CSV.`);
        return;
      }
      setNote(String(body.detail || "The hold was refused. The payment may still be on Preview. The sealed file is on this device."));
      setReceipt(chain);
      return;
    }
    setPending(null);
    clearPending();
    setReceipt(chain);
    setNote("Held. Write the 32 words on paper. The server received the document hash and the receipt. It did not receive the file or the opening key.");
  }

  async function mint() {
    if (!address.startsWith("mn_addr_preview") || !session || session.address !== address) {
      setNote("Connect the wallet first. A mint without an owner address is refused.");
      return;
    }
    if (pending && !file) {
      setBusy(true);
      try {
        setNote("Looking for the Preview hash from the payment already submitted. This does not pay again.");
        const found = await findFreshReceipt(address, pending.seen, readRecentTxs);
        if (!found.payTx) {
          setNote(found.detail);
          return;
        }
        await recordHeld(found.payTx, pending);
      } catch (cause) {
        setNote(cause instanceof Error ? cause.message : "The receipt was not found.");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (typeof session.api.makeTransfer !== "function" || typeof session.api.submitTransaction !== "function") {
      setNote("This wallet cannot pay. Update Lace or 1AM, then connect again. Nothing was recorded.");
      return;
    }
    if (!file) {
      setNote("Add a file first.");
      return;
    }
    if (/opening-key|-key\.csv$/i.test(file.name)) {
      setNote("That file is a key CSV, not the document. Choose the original file. The key CSV only opens an NFT that already exists.");
      return;
    }
    if (pending) {
      clearPending();
      setPending(null);
    }
    setBusy(true);
    setWaitLabel("Waiting for Lace…");
    setReceipt(null);
    setNote("Approve the 1 tNIGHT send to yourself in Lace or 1AM. The window opens with this click. Do not approve a second one.");
    const payment = within(
      startReceiptTransfer(session.api, address),
      90_000,
      "Lace did not return the transfer in 90 seconds. Open Lace activity. If there is no new Send to Self, nothing was submitted. Press Seal once more and approve once. If a new Send to Self is there, do not approve again. Press Find the receipt.",
    );
    payment.catch(() => {});
    const seenBefore = readRecentTxs(address).then((recent) => (recent?.txs || []).map((row) => String(row.hash || "")).filter(Boolean)).catch(() => [] as string[]);
    const plainPromise = file.arrayBuffer();
    const timer = window.setTimeout(() => {
      setNote("If you already approved, Lace is still finishing that send. Stay on this page. Do not press the button again.");
    }, 12_000);
    try {
      const plain = new Uint8Array(await plainPromise);
      if (plain.length < 1) throw new Error("The file is empty. If a wallet window is open, reject it.");
      if (plain.length > MAX_BYTES) throw new Error(`This mint seals up to ${MAX_BYTES} bytes. This file is ${plain.length} bytes. If a wallet window is open, reject it.`);
      const head = new TextDecoder().decode(plain.slice(0, 800));
      if (head.includes("opening-key,") || head.startsWith("field,value")) {
        setNote("That file is a key CSV, not the document. If a wallet window is open, reject it.");
        return;
      }
      const found = sensitiveHints(plain);
      setHints(found);
      if (found.length > 0 && !ack) {
        setNote(`This file looks like it contains ${found.join(" and ")}. Tick the box, then press Seal again. If a wallet window is open, reject it.`);
        return;
      }
      const made = await payment;
      window.clearTimeout(timer);
      setWaitLabel("Submitting…");
      setNote("Lace returned the transfer. Submitting it now.");
      const paid = await finishShieldedTransfer(session.api, made);
      if (!paid.ok) {
        setNote(paid.detail || "The wallet did not submit the transfer. Nothing was stored.");
        return;
      }
      setWaitLabel("Sealing the file…");
      setNote("The transfer was submitted. Sealing the file in this browser.");
      const existing = loadDesk(address);
      const desk = existing || { name: walletName || "Preview", ...generateDeskKeys() };
      saveDesk(address, desk);
      const paper = paperWords();
      const derived = keyFromPaper(paper.words.join(" "));
      const openingKey = derived.kemSk;
      const passphrase = paper.words.join(" ");
      const objectId = bytesToHex(randomBytes(16));
      const doc = documentText(file.name, plain, found);
      const sealed = sealTo(doc, derived.publicKey, objectId);
      saveFileKey(objectId, { kemSk: openingKey, passphrase, fileName: file.name });
      setBackup(fileKeyCsv({ fileName: file.name, objectId, passphrase, kemSk: openingKey }));
      const supplyN = kind === "SFT" ? supply : 1;
      const titleShown = title || file.name;
      let payTx = paid.txHash;
      const seen = new Set(await seenBefore);
      if (!payTx) {
        const foundReceipt = await findFreshReceipt(address, [...seen], readRecentTxs);
        payTx = foundReceipt.payTx || "";
        if (!payTx) {
          const row: Pending = {
            objectId,
            title: titleShown,
            kind,
            supply: supplyN,
            desk,
            sealed: {
              kemCiphertextHex: sealed.kemCiphertextHex,
              aesNonceHex: sealed.aesNonceHex,
              aesCiphertextHex: sealed.aesCiphertextHex,
              plaintextSha384: sealed.plaintextSha384,
            },
            ciphertextSha384: ciphertextSha384(sealed),
            kemPkSha384: bytesToHex(sha384(derived.publicKey)),
            seen: [...seen],
          };
          setPending(row);
          rememberPending(address, {
            objectId,
            title: titleShown,
            kind,
            supply: supplyN,
            deskId: desk.deskId,
            sealed: row.sealed,
            ciphertextSha384: row.ciphertextSha384,
            kemPkSha384: row.kemPkSha384,
            seen: [...seen],
          });
          setNote("The wallet accepted the transfer. The hash is not listed yet. Press Find the receipt. Do not approve another payment.");
          return;
        }
      }
      const row: Pending = {
        objectId,
        title: titleShown,
        kind,
        supply: supplyN,
        desk,
        sealed: {
          kemCiphertextHex: sealed.kemCiphertextHex,
          aesNonceHex: sealed.aesNonceHex,
          aesCiphertextHex: sealed.aesCiphertextHex,
          plaintextSha384: sealed.plaintextSha384,
        },
        ciphertextSha384: ciphertextSha384(sealed),
        kemPkSha384: bytesToHex(sha384(derived.publicKey)),
        seen: [...seen],
      };
      await recordHeld(payTx, row);
    } catch (cause) {
      window.clearTimeout(timer);
      setNote(cause instanceof Error ? cause.message : "The mint stopped.");
    } finally {
      window.clearTimeout(timer);
      setWaitLabel("");
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10 text-foam sm:px-8">
      <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Person 1 · Midnight Preview · not mainnet</p>
      <h1 className="font-serif text-4xl leading-tight">Sealed dataset desk</h1>
      <section className="border border-line p-4">
        <p className="font-mono text-[11px] tracking-widest text-copper uppercase">QHT · paid contract · Preview</p>
        <p className="mt-2 break-all font-mono text-xs text-foam">{QHT.contractAddress}</p>
        <p className="mt-2 text-sm text-mist">
          Build on {QHT.circuits.join(", ")}. buy on this address pulls the ask in tNIGHT. claimPayment sends it to the seller recorded at mint. New apps use the hybrid standard in src/lib/qht-pq: ML-DSA-65 plus Ed25519 for the intent, ML-KEM-768 plus X25519 for the file. previewWitness() turns the ML-DSA public key into the 32-byte witness this contract stores. The 32 paper words open the local file on this desk. They are not the owner key. Not an MIP. Not mainnet.
        </p>
        <p className="mt-2 break-all font-mono text-xs text-mist">Earlier records, where buy does not collect tNIGHT: {QHT.recordsAddress}</p>
      </section>
      <p className="text-base leading-relaxed text-foam">
        This browser seals the file with ML-KEM-768 and AES-256-GCM. The wallet sends 1 tNIGHT back to your own address. That hash is the receipt. It does not contain the file or the opening key. The ciphertext stays in this browser. The server receives the document hash and refuses the file and the key.
      </p>
      <p className="text-sm text-mist">
        <Link className="text-[#ffb072] underline" to="/midnight/dataset-guide">Full guide, from wallet to sealed file</Link>
      </p>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-mist">
        <li>Connect Lace or 1AM on Midnight Preview. The address is the owner.</li>
        <li>Add a file up to 60 KB. A local scan looks for identity-number shapes. The file is not sent to an AI and is not rendered as a document.</li>
        <li>Press seal. Approve the 1 tNIGHT send to yourself in Lace or 1AM. That hash is the receipt. The file is not inside it. Do not approve a second time while this page says waiting.</li>
        <li>Download the key CSV before you leave. It holds the 32-word passphrase and the opening key. Twelve words are refused. The server never receives it.</li>
        <li>The receipt box has Download on-chain record. That file is the hash, owner, and object id. It does not contain the opening key or the document.</li>
        <li>A listing does not give the server a key. When a buyer pays, this browser seals a new copy to the buyer. Your old key then stops being the one they use.</li>
      </ol>

      <section className="border border-line p-4">
        <p className="font-mono text-[11px] tracking-widest text-copper uppercase">1. Wallet</p>
        <button type="button" className="mt-3 min-h-11 rounded-md bg-[#e85d04] px-4 py-2 font-mono text-sm text-[#1a0d09] disabled:opacity-40" disabled={busy} onClick={() => void connect()}>
          {busy ? "Waiting for the wallet…" : "Connect Lace or 1AM"}
        </button>
        <p className="mt-2 break-all font-mono text-xs text-foam">{address ? `${walletName} · ${address}` : "No Preview address yet."}</p>
      </section>

      <section className="border border-line p-4">
        <p className="font-mono text-[11px] tracking-widest text-copper uppercase">2. File</p>
        <label className="mt-3 block text-sm text-mist">Title shown on the market</label>
        <input className="mt-1 w-full border border-line bg-[#0d1513] px-3 py-2 text-sm text-foam" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Optional title" />
        <input className="mt-3 block text-sm text-foam" type="file" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
        <div className="mt-3 flex flex-wrap gap-3 text-sm">
          <label className="flex items-center gap-2"><input type="radio" checked={kind === "NFT"} onChange={() => setKind("NFT")} /> NFT · supply 1</label>
          <label className="flex items-center gap-2"><input type="radio" checked={kind === "SFT"} onChange={() => setKind("SFT")} /> SFT · one seal, recorded supply</label>
          {kind === "SFT" ? <input className="w-24 border border-line bg-[#0d1513] px-2 py-1 text-foam" type="number" min={2} value={supply} onChange={(event) => setSupply(Number(event.target.value) || 2)} /> : null}
        </div>
        <div className="mt-3 grid gap-2 text-sm">
          {MODES.map((mode) => (
            <label key={mode.id} className="flex items-start gap-2">
              <input type="radio" name="storage-mode" checked={storageMode === mode.id} onChange={() => { setStorageMode(mode.id); if (mode.id !== 1) setPostCells(false); }} />
              <span><span className="text-foam">{mode.label}.</span> <span className="text-mist">{mode.detail}</span></span>
            </label>
          ))}
        </div>
        {storageMode === 1 ? (
          <label className="mt-3 flex items-start gap-2 text-sm text-[#ffb072]">
            <input type="checkbox" checked={postCells} onChange={(event) => setPostCells(event.target.checked)} />
            <span>Also post ciphertext cells through the desk wallet. This can wait. Leave it off to keep the file off the server.</span>
          </label>
        ) : null}
        {hints.length > 0 ? (
          <label className="mt-3 flex items-start gap-2 text-sm text-[#ffb072]">
            <input type="checkbox" checked={ack} onChange={(event) => setAck(event.target.checked)} />
            <span>This file matches {hints.join(" and ")}. Seal it anyway. The pattern check stayed in this browser.</span>
          </label>
        ) : null}
        <button type="button" className="mt-4 min-h-11 rounded-md bg-[#e85d04] px-4 py-2 font-mono text-sm text-[#1a0d09] disabled:opacity-40" disabled={busy} onClick={() => void mint()}>
          {busy ? (waitLabel || "Waiting for Lace…") : pending && !file ? "Find the receipt" : "Seal and pay 1 tNIGHT"}
        </button>
        {pending ? (
          <button type="button" className="mt-2 min-h-11 rounded-md border border-line px-3 py-2 font-mono text-xs text-mist" onClick={() => { clearPending(); setPending(null); setNote("The unfinished seal was cleared. Choose the document, not a key CSV, then seal again."); }}>
            Seal a different file
          </button>
        ) : null}
      </section>

      <p className="text-sm leading-relaxed text-foam" data-testid="data-nft-note">{note}</p>
      {receipt ? (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            className="min-h-11 w-fit rounded-md border border-[#e85d04] px-3 py-2 font-mono text-xs text-[#ffb072]"
            onClick={() => {
              const id = String(receipt.objectId || "nft");
              const blob = new Blob([JSON.stringify(receipt, null, 2)], { type: "application/json" });
              const url = URL.createObjectURL(blob);
              const anchor = document.createElement("a");
              anchor.href = url;
              anchor.download = `${id}-onchain.json`;
              anchor.click();
              setTimeout(() => URL.revokeObjectURL(url), 2_000);
            }}
          >
            Download on-chain record
          </button>
          <pre className="overflow-x-auto border border-line p-3 font-mono text-xs text-mist">{JSON.stringify(receipt, null, 2)}</pre>
          {backup ? (
            <div className="border border-line p-3">
              <p className="font-mono text-[11px] tracking-widest text-copper uppercase">Write these 32 words on paper</p>
              <p className="mt-2 text-sm text-mist">These words are the opening key. They are not uploaded. Write them by hand, then you may delete the CSV. The internet never receives them. Anyone who reads the paper can open the file.</p>
              <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-xs sm:grid-cols-4">
                {backup.split("\n").find((line) => line.startsWith("passphrase,"))?.slice("passphrase,".length).trim().split(" ").map((word, index) => (
                  <p key={`${index}-${word}`}>{index + 1}. {word}</p>
                ))}
              </div>
              <a className="mt-3 inline-block min-h-11 rounded-md border border-[#e85d04] px-3 py-2 font-mono text-xs text-[#ffb072] underline" href={URL.createObjectURL(new Blob([backup], { type: "text/csv;charset=utf-8" }))} download={`${String(receipt.objectId || "file")}-key.csv`}>
                Optional CSV. Delete it after the paper copy is written.
              </a>
            </div>
          ) : null}
        </div>
      ) : null}
      <section className="border border-line p-4">
        <p className="font-mono text-[11px] tracking-widest text-copper uppercase">Restore from paper</p>
        <p className="mt-2 text-sm text-mist">Paste the object id and the 32 words. Nothing is uploaded. This saves the key on this browser so the marketplace can open the file.</p>
        <input className="mt-3 w-full border border-line bg-[#0d1513] px-3 py-2 font-mono text-xs text-foam" placeholder="Object id, 32 hex characters" value={paperObject} onChange={(event) => setPaperObject(event.target.value.trim())} />
        <textarea className="mt-2 h-24 w-full border border-line bg-[#0d1513] p-2 font-mono text-xs text-foam" placeholder="32 words, in order" value={paperPhrase} onChange={(event) => setPaperPhrase(event.target.value)} />
        <p className="mt-1 font-mono text-xs text-mist">{paperPhrase.trim() ? `${paperPhrase.trim().split(/\s+/).length} words` : "0 words"}</p>
        <button type="button" className="mt-2 min-h-11 rounded-md border border-[#e85d04] px-3 py-2 font-mono text-xs text-[#ffb072]" onClick={() => {
          try {
            const objectId = paperObject.trim().toLowerCase();
            if (!/^[0-9a-f]{32}$/.test(objectId)) throw new Error("The object id is 32 hex characters. It is the objectId line in the on-chain JSON, not the transaction hash.");
            const restored = keyFromPaper(paperPhrase.toLowerCase());
            const holder = holderWitness(restored.words);
            saveFileKey(objectId, { kemSk: restored.kemSk, passphrase: restored.words, fileName: "" });
            setPaperObject(objectId);
            setRestoreNote(`Key saved for ${objectId}. Holder witness derived here (${holder.witnessHex.slice(0, 8)}…). It was not uploaded. Open the marketplace Portfolio on this browser to read the file.`);
          } catch (cause) {
            setRestoreNote(cause instanceof Error ? cause.message : "Those words did not restore a key.");
          }
        }}>Restore from paper</button>
        {restoreNote ? <p className="mt-2 text-sm text-[#ffb072]" data-testid="restore-note">{restoreNote} {restoreNote.startsWith("Key saved") ? <Link className="underline" to="/midnight/marketplace">Open marketplace</Link> : null}</p> : null}
      </section>
      <section className="border border-line p-4">
        <p className="font-mono text-[11px] tracking-widest text-copper uppercase">Restore a key CSV</p>
        <p className="mt-2 text-sm text-mist">Choose the file named ending in -key.csv. Not the document. Not a spreadsheet copy.</p>
        <input className="mt-3 block text-sm text-foam" type="file" accept=".csv,text/csv" onChange={(event) => {
          const picked = event.target.files?.[0];
          event.target.value = "";
          if (!picked) return;
          if (!/\.csv$/i.test(picked.name)) {
            setCsvNote(`That is ${picked.name}, not the key CSV. Choose the file ending in -key.csv, or paste the 32 words above.`);
            return;
          }
          void picked.text().then((raw) => {
            try {
              const row = restoreFileKeyCsv(raw);
              setCsvNote(`Key saved for ${row.fileName || "this file"}. Open the marketplace Portfolio on this browser. Nothing was uploaded.`);
            } catch (cause) {
              setCsvNote(cause instanceof Error ? cause.message : "That CSV could not be restored.");
            }
          });
        }} />
        {csvNote ? <p className="mt-2 text-sm text-[#ffb072]" data-testid="csv-note">{csvNote} {csvNote.startsWith("Key saved") ? <Link className="underline" to="/midnight/marketplace">Open marketplace</Link> : null}</p> : null}
      </section>
      <p className="text-sm text-mist">
        After the wallet returns a hash, open the <Link className="text-[#ffb072] underline" to="/midnight/marketplace">marketplace</Link> Portfolio on this browser. Read, download, or list from that card. Another wallet cannot open it.
      </p>
    </main>
  );
}
