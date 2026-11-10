import { Link } from "@tanstack/react-router";

export function ProductStrip({
  line,
  price,
  settles,
  limit,
  links,
}: {
  line: string;
  price: string;
  settles: string;
  limit: string;
  links?: { to: string; label: string }[];
}) {
  return (
    <section className="border border-ink p-4" data-testid="product-strip">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">{line}</p>
      <p className="mt-2 font-mono text-sm" data-testid="product-price">
        {price}
      </p>
      <p className="mt-2 text-sm">{settles}</p>
      <p className="mt-2 text-sm text-muted">{limit}</p>
      {links?.length ? (
        <p className="mt-2 flex flex-wrap gap-3 font-mono text-xs">
          {links.map((item) => (
            <Link key={item.to} to={item.to} className="underline">
              {item.label}
            </Link>
          ))}
        </p>
      ) : null}
    </section>
  );
}
