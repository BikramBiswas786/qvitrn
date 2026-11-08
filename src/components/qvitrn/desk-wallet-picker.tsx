import { DESK_WALLETS, type DeskWallet } from "@/lib/qvitrn/desk-wallets";

export function DeskWalletPicker(props: {
  value: string;
  onChange: (wallet: DeskWallet) => void;
  disabled?: boolean;
}) {
  const selected = DESK_WALLETS.find((w) => w.id === props.value) ?? DESK_WALLETS[0];
  return (
    <label className="block font-mono text-xs">
      Desk test wallet
      <select
        className="mt-1 w-full border border-line bg-paper px-3 py-2 text-sm"
        disabled={props.disabled}
        value={selected.id}
        onChange={(e) => {
          const w = DESK_WALLETS.find((row) => row.id === e.target.value);
          if (w) props.onChange(w);
        }}
      >
        {DESK_WALLETS.map((w) => (
          <option key={w.id} value={w.id}>
            {w.label} · {w.accountId} · {w.signerType}
          </option>
        ))}
      </select>
      <span className="mt-1 block text-[11px] leading-4 text-muted">
        Keys stay on the desk server. The page only sends the account id and a one-shot ML-DSA-65 over the royalty /
        challenge message. signerType: <code>{selected.signerType}</code>
        {selected.fresh ? " · never used before this run" : " · already used on desk demos"}
      </span>
    </label>
  );
}
