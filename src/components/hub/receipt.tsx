export function ReceiptCard({
  sentence,
  lattice,
  hashKind = "SHA-384",
  hashLabel,
  logLabel,
  footer = "The ML-DSA-65 signature covers the signed job only: the tool, the purpose text and the file's SHA-384, not the rest of this receipt. It does not show who holds the key. A sequence is shown only when the topic accepted the write.",
}: {
  sentence: string;
  lattice: string;
  hashKind?: string;
  hashLabel: string;
  logLabel: string;
  footer?: string;
}) {
  const rows = [
    ["Lattice signature", "ML-DSA-65", lattice],
    ["File hash", hashKind, hashLabel],
    ["Public log", "Hedera testnet", logLabel],
  ] as const;
  return (
    <section className="border border-line-dark p-4" aria-label="Receipt">
      <p className="text-base leading-snug">{sentence}</p>
      <table className="mt-4 w-full text-left text-sm">
        <tbody>
          {rows.map(([name, kind, state]) => (
            <tr key={name} className="border-t border-line-dark">
              <th className="py-2 pr-3 font-normal">{name}</th>
              <td className="py-2 pr-3 font-mono text-xs text-mist">{kind}</td>
              <td className="py-2 font-mono text-xs">{state}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-mist">{footer}</p>
    </section>
  );
}
