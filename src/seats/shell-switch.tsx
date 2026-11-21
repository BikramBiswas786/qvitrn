import type { ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import { Shell } from "@/components/qvitrn/shell";
import { seatFromPath } from "@/lib/seats/route";
import { MidnightShell } from "./midnight/shell";
import { StarknetShell } from "./starknet/shell";

/**
 * The one place that knows all three seats. The URL picks the shell:
 * /midnight/* and /action-guard/desk/midnight → Person 1, /starknet/* and
 * /action-guard/desk/starknet → Person 2, everything else → the Hedera public site.
 */
export function SeatShell({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const seat = seatFromPath(path);
  if (seat === "midnight") return <MidnightShell>{children}</MidnightShell>;
  if (seat === "starknet") return <StarknetShell>{children}</StarknetShell>;
  return <Shell>{children}</Shell>;
}
