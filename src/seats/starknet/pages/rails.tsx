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
        Sepolia, not mainnet. The desk account recorded the transfer below on 17 Nov 2026. This contract is a separate test-unit rail of its own.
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
      <Row label="Desk transfer (17 Nov 2026)" href="https://sepolia.voyager.online/tx/0x44a915bd8c611e7ccf6b7329ee33e63c9a4ade2cd59492e2156894b15eb70f7">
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
        <p className="mt-4 text-lg leading-relaxed">Person 2 is Starknet Sepolia. The desk account submits transfers of its own test-unit rail. A link is shown only after Sepolia lists the transaction.</p>
      </header>
      <Starknet />
    </main>
  );
}
