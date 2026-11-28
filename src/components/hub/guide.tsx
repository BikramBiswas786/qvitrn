/** Short steps for one desk. The file stays on this computer. */
export function DeskGuide({ steps }: { steps: string[] }) {
  return (
    <details className="rounded-md border border-line-dark p-3" data-testid="desk-guide">
      <summary className="cursor-pointer font-mono text-xs text-mist">How to use this desk</summary>
      <ol className="mt-2 flex list-decimal flex-col gap-1 pl-5 text-sm">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </details>
  );
}
