function Row({ label, href, children }: { label: string; href: string; children: string }) {
  return (
    <p className="text-sm leading-relaxed">
      <span className="font-mono text-xs text-muted uppercase">{label}. </span>
      <a className="break-all underline" href={href} target="_blank" rel="noreferrer">
        {children}
      </a>
    </p>
  );
}

function Starknet() {
  return (
    <section className="flex flex-col gap-3 border border-line p-4">
      <h2 className="font-serif text-2xl">Starknet Sepolia</h2>
      <p className="text-sm leading-relaxed">
        Sepolia, not mainnet. Person 2 records through its own endpoint, /api/starknet/anchor: this browser signs the statement with ML-DSA-65, the server verifies it, and the desk account writes the statement and the signature binding as readable Approval events on this rail. No token moves. The transfer below is an older record from before that change.
      </p>
      <Row label="Account" href="https://sepolia.voyager.online/contract/0x00e57e84788fd40d5b49440010964d0452e06825eead73465bb763a2bff5b422">
        0x00e57e84788fd40d5b49440010964d0452e06825eead73465bb763a2bff5b422
      </Row>
      <Row label="QVUSD rail" href="https://sepolia.voyager.online/contract/0x033c092720406ce8e381932464219119ed90cc0bab7a307ee6af8bd3e11421da">
        0x033c092720406ce8e381932464219119ed90cc0bab7a307ee6af8bd3e11421da
      </Row>
      <Row label="Previous swap" href="https://sepolia.voyager.online/tx/0x02df56ace9582697771feec9b842e4b4ddd5059bf9717234cd87fc569713d36f">
        0x2df56ace9582697771feec9b842e4b4ddd5059bf9717234cd87fc569713d36f
      </Row>
      <Row label="Older transfer-style record (17 Nov 2026)" href="https://sepolia.voyager.online/tx/0x44a915bd8c611e7ccf6b7329ee33e63c9a4ade2cd59492e2156894b15eb70f7">
        0x44a915bd8c611e7ccf6b7329ee33e63c9a4ade2cd59492e2156894b15eb70f7
      </Row>
      <p className="text-sm text-muted">RPC receipt: execution SUCCEEDED. 1 raw unit of the Sepolia QVUSD rail.</p>
    </section>
  );
}

export function StarknetRailsPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10" data-page="rails">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Not mainnet</p>
        <h1 className="mt-2 font-serif text-4xl">Sepolia rail. Only hashes Voyager listed.</h1>
        <p className="mt-4 text-lg leading-relaxed">Person 2 is Starknet Sepolia. Each record is signed in this browser with ML-DSA-65 and written by the desk account as readable Approval events on its own test rail; no token moves. A link is shown only after Sepolia lists the transaction.</p>
      </header>
      <Starknet />
    </main>
  );
}
