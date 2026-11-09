import type { Evidence } from "@/lib/qvitrn/recipes";

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";
const HS = "https://hashscan.io/testnet";

function txPath(id: string) {
  const m = /^(\d+\.\d+\.\d+)@(\d+)\.(\d+)$/.exec(id);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : id;
}

export function EvidenceLinks({ items }: { items: Evidence[] }) {
  if (!items.length) return null;
  return (
    <ul className="mt-1 flex flex-col gap-0.5 font-mono text-xs">
      {items.map((e, i) => (
        <li key={i} className="flex flex-wrap gap-x-2">
          <span className="text-muted">{e.label}:</span>
          {e.sequence && e.topic ? (
            <>
              <a className="underline" href={`${HS}/topic/${e.topic}/message/${e.sequence}`} target="_blank" rel="noreferrer">
                topic {e.topic} #{e.sequence}
              </a>
              <a className="underline" href={`${MIRROR}/topics/${e.topic}/messages/${e.sequence}`} target="_blank" rel="noreferrer">
                mirror
              </a>
            </>
          ) : null}
          {e.tx ? (
            e.tx.startsWith("0x") ? (
              <a className="underline" href={`${HS}/transaction/${e.tx}`} target="_blank" rel="noreferrer">
                tx {e.tx.slice(0, 12)}…
              </a>
            ) : (
              <>
                <a className="underline" href={`${HS}/transaction/${e.tx}`} target="_blank" rel="noreferrer">
                  tx {e.tx}
                </a>
                <a className="underline" href={`${MIRROR}/transactions/${txPath(e.tx)}`} target="_blank" rel="noreferrer">
                  mirror
                </a>
              </>
            )
          ) : null}
          {e.contract ? (
            <a className="underline" href={`${HS}/contract/${e.contract}`} target="_blank" rel="noreferrer">
              contract {e.contract}
            </a>
          ) : null}
          {e.file ? <span>file {e.file}</span> : null}
          {e.schedule ? (
            <a className="underline" href={`${HS}/schedule/${e.schedule}`} target="_blank" rel="noreferrer">
              schedule {e.schedule}
            </a>
          ) : null}
          {e.account ? (
            <a className="underline" href={`${HS}/account/${e.account}`} target="_blank" rel="noreferrer">
              account {e.account}
            </a>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

