import Link from "next/link";
import type { ReactNode } from "react";
import { LEGAL } from "@/lib/legal";

const NAV = [
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/cookies", label: "Cookie Policy" },
  { href: "/terms", label: "Terms & Conditions" },
];

/** Shared shell for the three legal documents. */
export default function LegalPage({
  current,
  title,
  intro,
  children,
}: {
  current: "/privacy" | "/cookies" | "/terms";
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-3xl">
      <nav aria-label="Legal documents" className="mb-6 flex flex-wrap gap-1.5">
        {NAV.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            aria-current={n.href === current ? "page" : undefined}
            className={`inline-flex min-h-9 items-center rounded-lg px-3 py-1.5 text-xs font-medium no-underline transition-colors ${
              n.href === current
                ? "bg-accent text-accent-foreground"
                : "border border-border/75 bg-surface text-muted hover:text-foreground"
            }`}
          >
            {n.label}
          </Link>
        ))}
      </nav>

      <header className="border-b border-border/75 pb-5">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">
          {LEGAL.siteName} · Legal
        </p>
        <h1 className="mt-1 text-4xl leading-tight sm:text-5xl">{title}</h1>
        <p className="mt-2 text-sm text-muted">{intro}</p>
        <p className="mt-2 font-mono text-xs text-muted">Last updated: {LEGAL.lastUpdated}</p>
      </header>

      <article className="legal-prose pb-10">{children}</article>
    </div>
  );
}
