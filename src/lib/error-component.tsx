import type { ErrorComponentProps } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { useEffect } from "react";

const FALLBACK_MESSAGE = "An unexpected error occurred. Try reloading the page.";

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return FALLBACK_MESSAGE;
}

/** A tab opened before a deploy asks for page chunks the new deployment no longer serves. */
const STALE_CHUNK = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i;

/** Reload once per path (per 60 s) so the page gets the current build; never loops. */
function reloadOnceForStaleChunk(error: unknown): boolean {
  if (typeof window === "undefined" || !STALE_CHUNK.test(errorMessage(error))) return false;
  const key = `qvitrn.chunk-reload:${window.location.pathname}`;
  const last = Number(window.sessionStorage.getItem(key) ?? 0);
  if (Date.now() - last < 60_000) return false;
  window.sessionStorage.setItem(key, String(Date.now()));
  window.location.reload();
  return true;
}

export function AppErrorComponent({ error }: ErrorComponentProps) {
  const stale = typeof window !== "undefined" && STALE_CHUNK.test(errorMessage(error));
  useEffect(() => {
    reloadOnceForStaleChunk(error);
  }, [error]);
  if (stale) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
        <h1 className="text-lg font-semibold">The site was updated</h1>
        <p className="max-w-md text-sm">Loading the current version of this page. If it does not load, reload the page.</p>
      </main>
    );
  }
  return (
    <main
      className={
        "flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center " +
        "bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50"
      }
    >
      <span className="text-red-500" aria-hidden="true">
        <TriangleAlert className="size-10" strokeWidth={2} />
      </span>
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      <p className="max-w-md text-sm break-words text-zinc-500 dark:text-zinc-400">
        {errorMessage(error)}
      </p>
    </main>
  );
}
