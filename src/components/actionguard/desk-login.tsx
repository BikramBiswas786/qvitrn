import { useState } from "react";
import { normalizeRepo } from "@/lib/actionguard/lead.mjs";

const field = "mt-1 min-h-11 w-full border border-line bg-paper px-2 font-mono text-sm";
const btn = "min-h-11 border border-ink px-3 font-mono text-xs";

export function DeskLogin({
  onSubmit,
  note,
  busy,
}: {
  onSubmit: (repo: string, password: string, mode: "open" | "create") => void;
  note: string;
  busy: string;
}) {
  const [repo, setRepo] = useState("");
  const [password, setPassword] = useState("");
  const [local, setLocal] = useState("");

  function submit(mode: "open" | "create") {
    const id = normalizeRepo(repo);
    if (!id) {
      setLocal("Use a repository name like owner/name.");
      return;
    }
    if (password.length < 8) {
      setLocal("Use at least 8 characters. This is not your GitHub password.");
      return;
    }
    setLocal("");
    onSubmit(id, password, mode);
  }

  return (
    <form
      className="mt-4 border border-ink bg-paper p-4"
      data-testid="desk-login"
      onSubmit={(event) => {
        event.preventDefault();
        submit("open");
      }}
    >
      <p className="font-mono text-xs tracking-widest text-seal uppercase">Repository desk</p>
      <h2 className="mt-1 font-serif text-3xl">Open this repository</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed">
        The name is the repository, written owner/name. The passphrase stays in this browser. It is not sent to Q-VITRN, and it is not a GitHub password. A different repository cannot read this desk. GitHub, notices, and seals are on the desk page only.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="font-mono text-xs">
          Repository
          <input
            className={field}
            value={repo}
            onChange={(event) => setRepo(event.target.value)}
            placeholder="owner/repository"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="username"
            data-testid="desk-repo"
          />
        </label>
        <label className="font-mono text-xs">
          Passphrase
          <input
            className={field}
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            data-testid="desk-pass"
          />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="submit" className={`${btn} bg-ink text-paper`} disabled={busy !== ""} data-testid="desk-open">
          {busy === "open" ? "Opening…" : "Open desk"}
        </button>
        <button type="button" className={btn} disabled={busy !== ""} data-testid="desk-create" onClick={() => submit("create")}>
          {busy === "create" ? "Creating…" : "Create desk"}
        </button>
      </div>
      <p className="mt-2 font-mono text-xs" role="status">{local || note}</p>
    </form>
  );
}
