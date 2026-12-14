"use client";

import { useState } from "react";
import {
  Button, Input, Label, Modal, TextField, useOverlayState,
} from "@heroui/react";
import { useAuth } from "@/lib/auth";
import { loginWithPasskey, signupWithPasskey } from "@/lib/passkeys";
import PhotoField from "@/components/PhotoField";
import { Icon } from "@/components/Icon";
import type { AppUser } from "@/lib/types";

type View = "signin" | "signup" | "done";

/**
 * Member sign-in — passkey only. Admins don't sign in here; they use the
 * dedicated /admin page with their username/password.
 */
export default function LoginModal({
  state,
  onLoggedIn,
}: {
  state: ReturnType<typeof useOverlayState>;
  onLoggedIn?: () => void;
}) {
  const { setSession } = useAuth();
  const [view, setView] = useState<View>("signin");
  const [username, setUsername] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const reset = () => {
    setError(null);
    setBusy(false);
  };

  const submitPasskey = async () => {
    reset();
    setBusy(true);
    try {
      const res = await loginWithPasskey<{ token: string; user: AppUser }>(username.trim());
      setSession(res.token, res.user);
      state.close();
      onLoggedIn?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Passkey sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  const submitSignup = async () => {
    reset();
    if (!/^[a-z0-9_.-]{3,30}$/i.test(username.trim())) {
      setError("Username must be 3–30 characters: letters, numbers, dot, dash or underscore");
      return;
    }
    if (firstName.trim().length < 2) {
      setError("Please enter your first name");
      return;
    }
    setBusy(true);
    try {
      const res = await signupWithPasskey({
        username: username.trim(),
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        avatarUrl,
      });
      setSuccessMsg(res.message);
      setView("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Signup failed");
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
              <Modal.Heading>
                {view === "signup"
                  ? "Create account"
                  : view === "done"
                    ? "Check your inbox… er, your admin"
                    : "Sign in"}
              </Modal.Heading>
            </Modal.Header>
            <Modal.Body>
              {view === "done" ? (
                <div className="flex flex-col gap-3">
                  <p className="text-sm text-muted">{successMsg}</p>
                  <Button variant="secondary" onPress={() => state.close()}>
                    Close
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {view === "signin" && (
                    <>
                      <p className="text-sm text-muted">
                        Sign in with your passkey — fingerprint, Face ID or
                        security key. Enter your username.
                      </p>
                      <TextField value={username} onChange={(v) => setUsername(String(v ?? "").toLowerCase())}>
                        <Label>Username</Label>
                        <Input
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === "Enter") submitPasskey();
                          }}
                        />
                      </TextField>
                      <Button variant="primary" isPending={busy} onPress={submitPasskey}>
                        <Icon name="key" className="mr-1.5" /> Sign in with passkey
                      </Button>
                      <button
                        className="text-sm text-accent underline-offset-2 hover:underline"
                        onClick={() => {
                          setView("signup");
                          setError(null);
                        }}
                      >
                        No account yet? Sign up with a passkey
                      </button>
                    </>
                  )}

                  {view === "signup" && (
                    <>
                      <p className="text-sm text-muted">
                        Sign up with a passkey (fingerprint / Face ID / security
                        key). Your account is activated by an admin, who will
                        also assign you to a trip.
                      </p>
                      <TextField
                        value={username}
                        onChange={(v) => setUsername(String(v ?? "").toLowerCase())}
                      >
                        <Label>Username</Label>
                        <Input autoFocus autoComplete="username" />
                      </TextField>
                      <div className="grid grid-cols-2 gap-3">
                        <TextField
                          value={firstName}
                          onChange={(v) => setFirstName(String(v ?? ""))}
                        >
                          <Label>First name</Label>
                          <Input />
                        </TextField>
                        <TextField
                          value={lastName}
                          onChange={(v) => setLastName(String(v ?? ""))}
                        >
                          <Label>Last name</Label>
                          <Input />
                        </TextField>
                      </div>
                      <PhotoField
                        value={avatarUrl}
                        onChange={setAvatarUrl}
                        label="Profile photo (optional)"
                        shape="circle"
                        previewSize={56}
                        placeholder="https://… — or paste an avatar link"
                      />
                      <Button variant="primary" isPending={busy} onPress={submitSignup}>
                        <Icon name="key" className="mr-1.5" /> Create passkey & sign up
                      </Button>
                      <button
                        className="text-sm text-muted underline-offset-2 hover:underline"
                        onClick={() => {
                          setView("signin");
                          setError(null);
                        }}
                      >
                        ← Back to sign in
                      </button>
                    </>
                  )}

                  {error && <p className="text-sm text-danger">{error}</p>}
                </div>
              )}
            </Modal.Body>
            {view === "signin" && (
              <Modal.Footer>
                <Button variant="ghost" onPress={() => state.close()}>
                  Cancel
                </Button>
              </Modal.Footer>
            )}
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}