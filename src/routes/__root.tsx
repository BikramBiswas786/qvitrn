import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { SeatShell } from "@/seats/shell-switch";
import appCss from "../styles.css?url";

const APP_NAME = "Q-VITRN";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: APP_NAME },
      { name: "description", content: "Lattice desk. ML-DSA-65 traces, SHA-384 anchors, Hedera testnet." },
      { name: "theme-color", content: "#0b1210" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "stylesheet", href: appCss },
    ],
  }),
  component: () => (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <PreviewHostBridge />
        <AuthProvider>
          <SeatShell>
            <Outlet />
          </SeatShell>
        </AuthProvider>
        <Scripts />
      </body>
    </html>
  ),
});
