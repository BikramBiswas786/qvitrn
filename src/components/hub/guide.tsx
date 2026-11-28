import { Link } from "@tanstack/react-router";

/** Opens the full guidebook. The short list is gone. */
export function DeskGuide() {
  return (
    <Link to="/hub/guide" className="w-fit rounded-md border border-[#e85d04] px-3 py-2 font-mono text-sm text-foam no-underline" data-testid="desk-guide">
      Open the guidebook
    </Link>
  );
}

