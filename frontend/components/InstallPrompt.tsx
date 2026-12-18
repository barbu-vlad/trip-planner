"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Modal, useOverlayState } from "@heroui/react";
import { getConsent, prefGet, prefSet } from "@/lib/consent";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const isIOS = () =>
  typeof navigator !== "undefined" &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

/** Already running as an installed app? Then there is nothing to install. */
const isStandalone = () =>
  typeof window !== "undefined" &&
  (window.matchMedia("(display-mode: standalone)").matches ||
    // iOS Safari exposes navigator.standalone (non-standard).
    (navigator as unknown as { standalone?: boolean }).standalone === true);

/**
 * Nudges visitors to install the site as a PWA.
 *
 * Chrome/Edge fire `beforeinstallprompt` once the app is installable; we
 * hold that event and open a modal a few seconds after load with an
 * "Install" button that re-triggers the native prompt. iOS has no such
 * event, so there we show manual Share → Add to Home Screen instructions.
 * Dismissing sets a permanent localStorage flag so we never nag twice.
 */
export default function InstallPrompt() {
  // Ref, not state: the deferred event must be readable from the timer
  // closure without re-running the effect (a stale state capture used to
  // keep the modal from ever opening on Chrome/Android).
  const deferredRef = useRef<BeforeInstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [open, setOpen] = useState(false);

  const state = useOverlayState({ isOpen: open, onOpenChange: setOpen });

  useEffect(() => {
    // Installed already / dismissed forever → never show.
    if (isStandalone() || prefGet("pwa-dismissed") === "1") return;

    setIos(isIOS());

    const onPrompt = (e: Event) => {
      e.preventDefault();
      deferredRef.current = e as BeforeInstallPromptEvent;
    };
    window.addEventListener("beforeinstallprompt", onPrompt);

    // Give Chrome a moment to fire beforeinstallprompt, then decide:
    // show only when there is something actionable (native event or iOS
    // instructions) — browsers that never offer installation stay quiet.
    const timer = setTimeout(() => {
      // Never stack the install modal on top of the cookie banner.
      if (getConsent() === null) return;
      if (deferredRef.current || isIOS()) setOpen(true);
    }, 3500);

    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      clearTimeout(timer);
    };
  }, []);

  const close = () => {
    prefSet("pwa-dismissed", "1");
    setOpen(false);
  };

  const install = async () => {
    const deferred = deferredRef.current;
    if (!deferred) return;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    deferredRef.current = null;
    if (outcome === "accepted") {
      // Installed — the flag keeps the modal away for good.
      prefSet("pwa-dismissed", "1");
      setOpen(false);
    } else {
      // Native prompt declined: close quietly but let a later visit try
      // again (the permanent flag is reserved for "Not now").
      setOpen(false);
    }
  };

  return (
    <Modal.Root state={state}>
      <Modal.Backdrop>
        <Modal.Container placement="center" size="lg">
          <Modal.Dialog>
            <Modal.Header>
              <Modal.Heading className="text-lg font-bold">
                📱 Install the Trip Planner app
              </Modal.Heading>
            </Modal.Header>
            <Modal.Body>
              {ios ? (
                <p className="text-sm text-muted">
                  On iPhone / iPad: tap the <strong>Share</strong> button in Safari
                  and choose <strong>“Add to Home Screen”</strong> to install this
                  app on your phone.
                </p>
              ) : (
                <p className="text-sm text-muted">
                  Install this trip planner on your phone for quick offline access
                  to the itinerary, map and costs.
                </p>
              )}
            </Modal.Body>
            <Modal.Footer>
              <Button variant="ghost" onPress={close}>
                Not now
              </Button>
              {ios ? (
                <Button variant="primary" onPress={close}>
                  Got it
                </Button>
              ) : (
                <Button variant="primary" onPress={install}>
                  Install
                </Button>
              )}
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal.Root>
  );
}