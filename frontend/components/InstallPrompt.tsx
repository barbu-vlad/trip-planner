"use client";

import { useEffect, useState } from "react";
import { Button, Modal, useOverlayState } from "@heroui/react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const isIOS = () =>
  typeof navigator !== "undefined" &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

export default function InstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [open, setOpen] = useState(false);

  const state = useOverlayState({ isOpen: open, onOpenChange: setOpen });

  useEffect(() => {
    setIos(isIOS());

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);

    const timer = setTimeout(() => {
      if (
        localStorage.getItem("pwa-dismissed") !== "1" &&
        (deferred || isIOS())
      ) {
        setOpen(true);
      }
    }, 3500);

    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = () => {
    localStorage.setItem("pwa-dismissed", "1");
    setOpen(false);
  };

  const install = async () => {
    if (deferred) {
      await deferred.prompt();
      const { outcome } = await deferred.userChoice;
      if (outcome === "accepted") close();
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