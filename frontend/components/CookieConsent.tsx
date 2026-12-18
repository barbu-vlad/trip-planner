"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, Switch } from "@heroui/react";
import { setConsent, useConsent } from "@/lib/consent";
import { Icon } from "@/components/Icon";

/**
 * GDPR cookie / local-storage consent banner.
 *
 *  • Shown until the visitor decides (and again after 12 months or when the
 *    categories change). "Accept all" and "Reject non-essential" carry equal
 *    visual weight — rejecting is as easy as accepting.
 *  • "Customise" exposes each category with its own switch (off by default).
 *  • Re-openable at any time from the "Cookie settings" footer link, which
 *    also lets users withdraw consent as easily as they gave it.
 */
export default function CookieConsent() {
  const consent = useConsent();
  const [mounted, setMounted] = useState(false);
  const [forceOpen, setForceOpen] = useState(false);
  const [customising, setCustomising] = useState(false);
  const [prefs, setPrefs] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    const open = () => {
      setPrefs(consent?.preferences ?? false);
      setCustomising(true);
      setForceOpen(true);
    };
    window.addEventListener("open-cookie-settings", open);
    return () => window.removeEventListener("open-cookie-settings", open);
  }, [consent]);

  // Wait for hydration so the banner never flashes for returning visitors.
  if (!mounted) return null;
  const visible = consent === null || forceOpen;
  if (!visible) return null;

  const decide = (preferences: boolean) => {
    setConsent(preferences);
    setForceOpen(false);
    setCustomising(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby="cookie-title"
      aria-describedby="cookie-desc"
      className="fixed inset-x-0 bottom-0 z-[1400] p-3 sm:inset-x-auto sm:bottom-5 sm:left-5 sm:max-w-md sm:p-0"
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
    >
      <div className="max-h-[85vh] overflow-y-auto rounded-2xl border border-border bg-overlay p-4 shadow-2xl sm:p-5">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent/12 text-sm text-accent">
            <Icon name="shield" />
          </span>
          <div className="min-w-0">
            <h2 id="cookie-title" className="font-sans text-base font-bold text-foreground">
              Your privacy choices
            </h2>
            <p id="cookie-desc" className="mt-1 text-sm leading-relaxed text-muted">
              We only use browser storage that is needed to keep you signed in, plus
              optional storage to remember your preferences (theme, filters, last trip).
              No advertising or tracking. Read our{" "}
              <Link href="/cookies" className="font-medium text-accent underline underline-offset-2">
                Cookie Policy
              </Link>{" "}
              and{" "}
              <Link href="/privacy" className="font-medium text-accent underline underline-offset-2">
                Privacy Policy
              </Link>
              .
            </p>
          </div>
        </div>

        {customising && (
          <div className="mt-4 flex flex-col gap-3 border-t border-border pt-4">
            <div className="flex items-start justify-between gap-3 rounded-xl bg-surface-secondary/60 p-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">Strictly necessary</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  Sign-in session, security and remembering this choice. Always active —
                  the service cannot work without them.
                </p>
              </div>
              <span className="shrink-0 rounded-md bg-accent/12 px-2 py-0.5 text-[11px] font-semibold text-accent">
                Always on
              </span>
            </div>

            <div className="flex items-start justify-between gap-3 rounded-xl border border-border p-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">Preferences</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  Remembers light/dark theme, draft/confirmed filter, your last opened
                  trip, cached airport look-ups and the install-prompt dismissal.
                </p>
              </div>
              <Switch
                isSelected={prefs}
                onChange={setPrefs}
                aria-label="Allow preference storage"
                className="shrink-0"
              >
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
              </Switch>
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {customising ? (
            <>
              <Button variant="primary" className="min-h-11 flex-1" onPress={() => decide(prefs)}>
                Save my choices
              </Button>
              <Button
                variant="secondary"
                className="min-h-11 flex-1"
                onPress={() => {
                  setCustomising(false);
                  if (consent) setForceOpen(false);
                }}
              >
                Back
              </Button>
            </>
          ) : (
            <>
              <Button variant="primary" className="min-h-11 flex-1" onPress={() => decide(true)}>
                Accept all
              </Button>
              <Button variant="primary" className="min-h-11 flex-1" onPress={() => decide(false)}>
                Reject non-essential
              </Button>
              <Button
                variant="secondary"
                className="min-h-11 w-full"
                onPress={() => {
                  setPrefs(consent?.preferences ?? false);
                  setCustomising(true);
                }}
              >
                Customise
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
