import { useState } from "react";

// Marketplace for trading ownership of PQ Data NFTs.
// Ownership transfer does not move the ciphertext. The buyer receives a signed key envelope off-chain or via a grant.
// Does not alter existing product flows.

const EXAMPLE_LISTINGS = [
  {
    id: "a1b2c3d4e5f67890a1b2c3d4e5f67890",
    title: "Sealed compliance pack (example)",
    size: "128 KB ciphertext",
    price: "1 tNIGHT",
    commitment: "7d725bfc9186fa7fb7444b82f35ba76c6dd1854d67f2a67c548e3ffb3f9e6a9c",
  },
];

export function MarketplacePage() {
  const [listings, setListings] = useState(EXAMPLE_LISTINGS);

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6 text-[#161410]">
      <h1 className="text-2xl font-medium">PQ Data NFT Marketplace</h1>
      <p className="text-sm text-[#5c564e]">
        List, transfer, and trade ownership of encrypted data NFTs. The ciphertext stays on the Midnight ledger.
        A transfer updates the token owner. The buyer obtains the DEK through a separate authorization path.
        The chain does not hide the ciphertext.
      </p>

      <div className="space-y-4">
        {listings.map((item) => (
          <div key={item.id} className="rounded border border-[#d9d2c5] p-4 text-sm">
            <div className="font-medium">{item.title}</div>
            <div className="text-xs text-[#5c564e]">{item.size} · {item.price}</div>
            <div className="mt-1 font-mono text-xs break-all">Commitment: {item.commitment}</div>
            <div className="mt-2 flex gap-2">
              <button className="rounded border border-[#9a4030] px-3 py-1 text-xs">View receipt</button>
              <button className="rounded bg-[#9a4030] px-3 py-1 text-xs text-white">Buy / transfer</button>
            </div>
          </div>
        ))}
      </div>

      <div className="text-xs text-[#8a847a]">
        Listings are public. Only holders of the required keys can decrypt. Endpoint compromise can still exfiltrate plaintext after decryption.
      </div>
    </div>
  );
}
