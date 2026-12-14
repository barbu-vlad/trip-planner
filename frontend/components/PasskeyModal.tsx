"use client";

import { useState } from "react";
import { Button, Modal, useOverlayState } from "@heroui/react";
import { registerAnotherPasskey } from "@/lib/passkeys";
import { Icon } from "@/components/Icon";

/**
 * Lets a signed-in user register an extra passkey for the current device.
 * Passkeys are device-bound; synced ones (iCloud Keychain / Google Password
 * Manager) work everywhere automatically, but otherwise each device needs
 * its own — this is how a second device gets one.
 */
export default function PasskeyModal({
  state,
}: {
  state: ReturnType<typeof useOverlayState>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      await registerAnotherPasskey();
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create the passkey");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal state={state}>
      <Modal.Backdrop>
        <Modal.Container size="sm" scroll="inside">
          <Modal.Dialog>
            <Modal.Header>
              <Modal.Heading>Passkeys for this device</Modal.Heading>
            </Modal.Header>
            <Modal.Body>
              {done ? (
                <div className="flex flex-col gap-3">
                  <p className="flex items-start gap-1.5 text-sm text-muted">
                    <Icon name="check" className="mt-0.5 shrink-0" />
                    <span>
                      Passkey added — you can now sign in on this device without
                      any other one.
                    </span>
                  </p>
                  <Button variant="secondary" onPress={() => state.close()}>
                    Close
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <p className="text-sm text-muted">
                    A passkey normally lives on one device. If your passkeys
                    don&apos;t sync automatically (iCloud Keychain on Apple,
                    Google Password Manager on Android/Chrome), add one for
                    this device too:
                  </p>
                  <ol className="ml-4 list-decimal text-sm text-muted">
                    <li>Make sure you&apos;re signed in here.</li>
                    <li>Tap the button below and follow the prompt.</li>
                  </ol>
                  <Button variant="primary" isPending={busy} onPress={add}>
                    <Icon name="key" className="mr-1.5" /> Add passkey for this device
                  </Button>
                  {error && <p className="text-sm text-danger">{error}</p>}
                </div>
              )}
            </Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}