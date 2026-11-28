import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import { HubHeader } from "@/components/hub/frame";

export const Route = createFileRoute("/hub/$")({
  head: () => ({
    meta: [
      { title: "Page not found · Q-VITRN preview" },
      { name: "robots", content: "noindex" },
    ],
  }),
  beforeLoad: () => {
    throw notFound();
  },
  notFoundComponent: HubNotFound,
  component: HubNotFound,
});

function HubNotFound() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8" data-page="hub-not-found">
      <HubHeader />
      <h1 className="font-serif text-4xl">Page not found</h1>
      <p className="text-lg leading-relaxed">Open the hub, or go to Verify a receipt.</p>
      <p className="flex flex-wrap gap-2">
        <Link to="/hub" className="min-h-11 content-center rounded-md border border-[#e85d04] px-4 font-mono text-sm text-foam no-underline">
          Back to the hub
        </Link>
        <Link to="/hub/evidence" className="min-h-11 content-center rounded-md border border-[#e85d04] px-4 font-mono text-sm text-foam no-underline">
          Verify a receipt
        </Link>
      </p>
    </main>
  );
}
