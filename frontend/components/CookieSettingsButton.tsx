"use client";

import { openCookieSettings, useConsent } from "@/lib/consent";

/** Opens the consent dialog; shows the current choice. */
export default function CookieSettingsButton({ className = "" }: { className?: string }) {
  const consent = useConsent();
  return (
    <button
      type="button"
      onClick={openCookieSettings}
      className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface px-3.5 py-2 text-sm font-semibold text-foreground transition-colors hover:border-accent/50 hover:text-accent ${className}`}
    >
      Manage cookie settings
      <span className="rounded-md bg-surface-secondary px-1.5 py-0.5 font-mono text-[11px] font-normal text-muted">
        {consent === null ? "not set" : consent.preferences ? "preferences on" : "essential only"}
      </span>
    </button>
  );
}
