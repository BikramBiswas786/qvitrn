import type { ReactNode } from "react";

export function DeskFrame({
  kicker,
  title,
  lede,
  children,
}: {
  kicker: string;
  title: string;
  lede: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8" data-page={kicker}>
      <header>
        <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">{kicker}</p>
        <h1 className="mt-2 font-serif text-4xl">{title}</h1>
        <p className="mt-3 text-lg leading-relaxed">{lede}</p>
      </header>
      {children}
    </main>
  );
}

export function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
