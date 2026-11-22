function Row({ label, href, children }: { label: string; href: string; children: string }) {
  return (
    <p className="text-sm leading-relaxed">
      <span className="font-mono text-xs text-muted uppercase">Desk, not yours. {label}. </span>
      <a className="break-all underline" href={href} target="_blank" rel="noreferrer">
        {children}
      </a>
    </p>
  );
}

function Midnight() {
  return (
    <section className="flex flex-col gap-3 border border-line p-4">
      <h2 className="font-serif text-2xl">Midnight Preview</h2>
      <p className="text-sm leading-relaxed">
        The public node answers <span className="font-mono">system_chain</span> with “Midnight Preview”. This is not mainnet.
        There is no Compact QVUSD on this address. The hashes below are in the Preview indexer.
      </p>
      <p className="text-sm">Desk, not yours. The address below is the operator desk that paid the earlier transfers on this page. It is not your wallet, and a visitor cannot spend it.</p>
      <p className="font-mono text-xs break-all" data-testid="desk-not-yours">mn_addr_preview13grkh40pnfs2ngm8592p8t32kfra94rk64p5ph5ar7wewf03x2kqp8tmxz</p>
      <Row label="Block 145619 (verified)" href="https://midnight-preview.subscan.io/extrinsic/0x120181303de55d54db546bb84e5a6c68125e9525ea30bc856d47b91162dc6ff3">
        120181303de55d54db546bb84e5a6c68125e9525ea30bc856d47b91162dc6ff3
      </Row>
      <p className="text-sm text-muted">Indexer confirmed. Native self-transfer. The node identifier 00423ca0… is not this hash.</p>
      <p className="text-sm">New native transfers, one per desk action, each listed by the Preview indexer. Not Compact QVUSD.</p>
      <Row label="Stamp 147708" href="https://midnight-preview.subscan.io/extrinsic/0xff753bee32afa17a09881e9737929c1406f8337834466f35ba547f33f449349b">ff753bee32afa17a09881e9737929c1406f8337834466f35ba547f33f449349b</Row>
      <Row label="Desk 147718" href="https://midnight-preview.subscan.io/extrinsic/0x787a912229b288c2b22c609e730757a672b764b5eebff36a5e9c9103ee6f064a">787a912229b288c2b22c609e730757a672b764b5eebff36a5e9c9103ee6f064a</Row>
      <Row label="Batch 147728" href="https://midnight-preview.subscan.io/extrinsic/0xe513b7cfe6fd365ecee21c0255e93c144a1d2f0ac7e6f2cd493f0bb583f868a4">e513b7cfe6fd365ecee21c0255e93c144a1d2f0ac7e6f2cd493f0bb583f868a4</Row>
      <Row label="Rollup 147740" href="https://midnight-preview.subscan.io/extrinsic/0x28514871469a9849530193d2b45c76aa48704b0f7e2e7355e89496741ca20542">28514871469a9849530193d2b45c76aa48704b0f7e2e7355e89496741ca20542</Row>
      <Row label="Job 147752" href="https://midnight-preview.subscan.io/extrinsic/0x574d96ff63dc3a20ba2ba01409423e6fe19e81e5a4ae593548c0741b7ee22905">574d96ff63dc3a20ba2ba01409423e6fe19e81e5a4ae593548c0741b7ee22905</Row>
      <Row label="Relay 147764" href="https://midnight-preview.subscan.io/extrinsic/0xb3e7d4216899830d169e904c0b4406a3ad9565ce5fb5eb8a81935023decaa0d6">b3e7d4216899830d169e904c0b4406a3ad9565ce5fb5eb8a81935023decaa0d6</Row>
      <Row label="Vault 147776" href="https://midnight-preview.subscan.io/extrinsic/0x8d67cbebfc809a2ec050e159ad875cf8574b6a971418474df08a3628757eae4e">8d67cbebfc809a2ec050e159ad875cf8574b6a971418474df08a3628757eae4e</Row>
      <Row label="24 demos 147788" href="https://midnight-preview.subscan.io/extrinsic/0x412b1cf8308e42744068b4c0f7800efb0767babc57422395d29c63b3417f8fab">412b1cf8308e42744068b4c0f7800efb0767babc57422395d29c63b3417f8fab</Row>
      <Row label="Action Guard 147800" href="https://midnight-preview.subscan.io/extrinsic/0x7dd8e8f9c31a7bcf19841b6134aaef0db5e82fbad928b81ffa6ec911773ac58c">7dd8e8f9c31a7bcf19841b6134aaef0db5e82fbad928b81ffa6ec911773ac58c</Row>
      <Row label="Recovery 147812" href="https://midnight-preview.subscan.io/extrinsic/0x805b149c931169cd74b902286ad5b5702c93442af7e7a7bdb71e5822207ce203">805b149c931169cd74b902286ad5b5702c93442af7e7a7bdb71e5822207ce203</Row>
      <Row label="Swap 147824" href="https://midnight-preview.subscan.io/extrinsic/0x77d9d2ff0c5916837543cc5058c3d2dd18e5198861493a2970fa535527ce1697">77d9d2ff0c5916837543cc5058c3d2dd18e5198861493a2970fa535527ce1697</Row>
    </section>
  );
}

export function MidnightRailsPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10" data-page="rails">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Not mainnet</p>
        <h1 className="mt-2 font-serif text-4xl">Preview rail. Only hashes the indexer listed.</h1>
        <p className="mt-4 text-lg leading-relaxed">Person 1 is Midnight Preview. Every hash below was returned by the Preview indexer. Each one is a native tNIGHT self-transfer paid by the operator desk, not your wallet. The statement sits beside the hash, not inside the transaction.</p>
      </header>
      <Midnight />
    </main>
  );
}
