import { useEffect, useState } from "react";
import { deskIdFor, dismissNotice, readNotices, rememberNotice } from "@/lib/actionguard/notices.mjs";

export const DESK_EVENT = "qv-desk-notice";

type Notice = {
  id: string;
  at: string;
  decision: string;
  path: string;
  repository: string;
  branch: string;
  digest: string;
  where: string;
  detail: string;
};

export function publishDeskNotice(account: string, notice: Notice, seat?: string) {
  const storage = window.localStorage;
  rememberNotice(storage, deskIdFor(account, storage, seat), notice);
  window.dispatchEvent(new Event(DESK_EVENT));
}

export function DeskNotices({ account, seat }: { account: string; seat?: string }) {
  const [items, setItems] = useState<Notice[]>([]);
  const [desk, setDesk] = useState("");

  useEffect(() => {
    const storage = window.localStorage;
    const id = deskIdFor(account, storage, seat);
    setDesk(id);
    setItems(readNotices(storage, id) as Notice[]);
    const refresh = () => {
      const nextId = deskIdFor(account, storage, seat);
      setDesk(nextId);
      setItems(readNotices(storage, nextId) as Notice[]);
    };
    window.addEventListener(DESK_EVENT, refresh);
    return () => window.removeEventListener(DESK_EVENT, refresh);
  }, [account]);

  const who = desk.startsWith("github:") ? desk.slice("github:".length) : "this browser";

  return (
    <section className="mt-4 border border-ink bg-paper p-4" data-testid="desk-notices">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">Your desk</p>
      <h2 className="mt-1 font-serif text-2xl">Notices for {who} only</h2>
      <p className="mt-2 text-sm">
        A held change asks you, here. It is not a shared queue. Another person who connects, even on this same site, gets a different box. Dismissing yours does not dismiss theirs.
      </p>
      {items.length === 0 ? (
        <p className="mt-3 text-sm" data-testid="desk-notices-empty">Nothing is waiting on this desk.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line border border-line">
          {items.map((item) => (
            <li key={item.id} className="px-3 py-3">
              <p className="font-mono text-xs text-seal">{item.decision}</p>
              <p className="font-serif text-xl">{item.path}</p>
              <p className="font-mono text-xs text-muted">{item.repository} · {item.branch}</p>
              <p className="mt-1 text-sm">{item.detail}</p>
              <p className="mt-1 break-all font-mono text-xs text-muted">{item.digest}</p>
              <button
                type="button"
                className="mt-2 min-h-11 border border-line px-3 font-mono text-xs"
                onClick={() => {
                  const storage = window.localStorage;
                  const id = deskIdFor(account, storage, seat);
                  setItems(dismissNotice(storage, id, item.id) as Notice[]);
                }}
              >
                Dismiss on this desk
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
