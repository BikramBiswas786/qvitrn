import { Link } from "@tanstack/react-router";

const STEPS = [
  {
    n: "1",
    title: "Set the wallet up first",
    body: "Use desktop Chrome or Edge. Install Lace or 1AM and switch the network to Midnight Preview. Get test tNIGHT from the Preview faucet, then press Generate DUST in the wallet and wait until the spendable number is above zero. In Lace Midnight settings, set Proof generator to Run in this app (WASM) and save. A custom localhost proof server fails unless you run one yourself. This page never asks for a recovery phrase.",
  },
  {
    n: "2",
    title: "Connect on the dataset page",
    body: "Open the dataset page and press Connect Lace or 1AM. Approve the connection in the wallet. The Preview address that appears is the owner. If the address does not appear, stay on PREV, reload, and connect again. The page does not use a desk fee wallet.",
  },
  {
    n: "3",
    title: "Add a file and seal it",
    body: "Give it a title if you want one. Choose a file up to 60 KB. A local scan looks for identity-number shapes. The file is not sent to an AI. If a shape is found, tick the box before sealing. Press Seal and sign a shielded receipt. Approve the transfer in the wallet. It is a shielded transfer back to your own shielded address. The public unshielded list does not show that output. The hash is the receipt. The file is not inside the transaction.",
  },
  {
    n: "4",
    title: "Download the key CSV now",
    body: "The browser makes a new opening key for that file, the way a wallet makes a seed. Download the key CSV before you leave the page. It holds a 12-word passphrase and the ML-KEM-768 opening key. The server never receives either one. Write the passphrase down. Treat the CSV like a private key: anyone who has it can open the file. If you clear this browser and lose the CSV, the file cannot be opened.",
  },
  {
    n: "5",
    title: "Keep the on-chain record",
    body: "The receipt box has Download on-chain record. That file is the hash, the owner address, and the object id. It does not contain the document or the opening key. Vercel stores the ciphertext only.",
  },
  {
    n: "6",
    title: "Open the market on the same browser",
    body: "Open the dataset market and connect the same Preview wallet. Portfolio shows holdings for that address. Midnight wallets do not show these sealed datasets inside the wallet app. Portfolio on this page is the holding view.",
  },
  {
    n: "7",
    title: "Read it, or prepare both downloads",
    body: "Tap the card. To view the document, paste the opening-key line from the CSV. To download, press Prepare both files. Two links appear. The first is a zip. The computer asks for the desktop password before that zip opens. The heading names the file. The report inside stays under ML-KEM-768 and AES-256-GCM until the opening key is used. ML-DSA-65 signs that sealed report. The second file is the key CSV. Download both.",
  },
  {
    n: "8",
    title: "List a price",
    body: "From the same card, list it for 1, 2, or 3 tNIGHT. The seal stays under your key. The server does not get a copy it can open. The listing is not paid yet.",
  },
  {
    n: "9",
    title: "A buyer locks a receipt",
    body: "The buyer connects their own Lace or 1AM wallet on Preview and presses Lock a shielded receipt. That receipt stays locked. It does not move the seal, and it does not pay the seller yet.",
  },
  {
    n: "10",
    title: "The seller delivers",
    body: "On the seller's browser, the card shows Deliver the seal. The receipt stays locked. Press it. This browser seals a new copy to the buyer's key. The server does not open either copy.",
  },
  {
    n: "11",
    title: "The buyer checks the delivery",
    body: "On the buyer's browser, press Check the delivery. The browser opens the seal and compares it with the hash committed at listing. A match settles the sale: the seal now belongs to the buyer, and the locked receipt is released to the seller. If the opened file does not match, the lock is cancelled and the seller's copy is unchanged. No opening key is sent to the server on that check.",
  },
  {
    n: "12",
    title: "Restore a key if the browser was cleared",
    body: "On the dataset page, use Restore a key CSV and choose the file you saved. The passphrase and the opening key stay on this device. They are not uploaded. After that, open Portfolio on this browser and prepare the downloads again.",
  },
];

const LIMITS = [
  "This is Midnight Preview, not mainnet. Test coins only.",
  "The chain record is a shielded receipt. It is not an NFT, and it does not contain the file.",
  "The file is the ciphertext stored for this desk, plus the zip on your computer. The server has no opening key.",
  "There is no on-chain 2-of-3 escrow. A buyer who decrypts a delivery and never presses Check has seen the file, and the receipt stays locked.",
  "Losing the key CSV and clearing the browser means the file cannot be opened. That is the same rule as a wallet seed.",
];

export function DatasetGuidePage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10 text-foam sm:px-8">
      <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Person 1 · Midnight Preview · not mainnet</p>
      <h1 className="font-serif text-4xl leading-tight">From wallet to sealed file</h1>
      <p className="text-base leading-relaxed">
        This is the path a user takes on the sealed dataset desk. Start with the wallet. End with the key CSV, the downloads, or a completed sale. The server never sees an opening key.
      </p>
      <p className="text-sm text-mist">
        <Link className="text-[#ffb072] underline" to="/midnight/data-nft">Open the dataset page</Link>
        {" · "}
        <Link className="text-[#ffb072] underline" to="/midnight/marketplace">Open the market</Link>
      </p>

      <ol className="flex flex-col gap-3">
        {STEPS.map((step) => (
          <li key={step.n} className="border border-line p-4">
            <p className="font-mono text-[11px] tracking-widest text-copper uppercase">{step.n}</p>
            <h2 className="mt-1 font-serif text-2xl">{step.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-mist">{step.body}</p>
          </li>
        ))}
      </ol>

      <section className="border border-line p-4">
        <h2 className="font-serif text-2xl">What this is not</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-mist">
          {LIMITS.map((line) => <li key={line}>{line}</li>)}
        </ul>
      </section>

      <section className="border border-line p-4">
        <h2 className="font-serif text-2xl">If a step stops</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-mist">
          <li>Wallet will not connect: stay on PREV, reload, then connect again. Desktop Chrome or Edge only.</li>
          <li>Transfer will not build: fund tNIGHT at the faucet, generate DUST, and set Proof generator to Run in this app (WASM).</li>
          <li>No hash on the public list: a shielded output is not on the unshielded indexer. The receipt box and Lace activity are the record.</li>
          <li>View stays closed: paste the whole opening-key line from the CSV. Do not paste the desktop password.</li>
          <li>Zip will not open: the computer asks for the desktop password from the CSV. The report inside still needs the opening key.</li>
          <li>Listing has no deliver button: the buyer has not locked a receipt yet.</li>
        </ul>
      </section>
    </main>
  );
}
