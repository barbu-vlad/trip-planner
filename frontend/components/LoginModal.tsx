"use client";

import { useEffect, useState } from "react";
import {
  Button, Input, Label, Modal, TextField, useOverlayState,
} from "@heroui/react";
import { useAuth } from "@/lib/auth";
import { loginWithPasskey, signupWithPasskey } from "@/lib/passkeys";
import PhotoField from "@/components/PhotoField";
import { Icon } from "@/components/Icon";
import type { AppUser } from "@/lib/types";

type View = "signin" | "signup" | "done";

const USERNAME_RE = /^[a-z0-9_.-]{3,30}$/i;

/** Per-field validation for the sign-up form; empty object = valid. */
function validateSignup(username: string, firstName: string) {
  const errors: { username?: string; firstName?: string } = {};
  const u = username.trim();
  if (!u) errors.username = "Pick a username";
  else if (!USERNAME_RE.test(u))
    errors.username = "3–30 characters: letters, numbers, dot, dash or underscore";
  if (firstName.trim().length < 2) errors.firstName = "Required";
  return errors;
}

/**
 * Member sign-in / sign-up — passkey only. Admins don't sign in here; they
 * use the dedicated /admin page with their username/password.
 *
 * The modal opens on a Sign in / Create account segmented switch so creating
 * an account is as discoverable as signing in, with inline field validation.
 */
export default function LoginModal({
  state,
  initialView = "signin",
  onLoggedIn,
}: {
  state: ReturnType<typeof useOverlayState>;
  /** Which tab to open on (e.g. "signup" from the landing page). */
  initialView?: View;
  onLoggedIn?: () => void;
}) {
  const { setSession } = useAuth();
  const [view, setView] = useState<View>(initialView);
  const [username, setUsername] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; firstName?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Every fresh open starts on the requested tab with clean state.
  useEffect(() => {
    if (state.isOpen) {
      setView(initialView);
      setError(null);
      setFieldErrors({});
      setBusy(false);
    }
  }, [state.isOpen, initialView]);

  const switchView = (v: View) => {
    setView(v);
    setError(null);
    setFieldErrors({});
  };

  const submitPasskey = async () => {
    setError(null);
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
    const errors = validateSignup(username, firstName);
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;
    setError(null);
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
                  <Button variant="secondary" fullWidth onPress={() => state.close()}>
                    Close
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-4">
                  {/* Sign in / Create account switch — always visible so the
                      signup action is impossible to miss. */}
                  <div
                    role="tablist"
                    aria-label="Sign in or create an account"
                    className="flex rounded-full border border-foreground/10 bg-foreground/5 p-1"
                  >
                    {(
                      [
                        { v: "signin" as const, label: "Sign in" },
                        { v: "signup" as const, label: "Create account" },
                      ]
                    ).map(({ v, label }) => (
                      <button
                        key={v}
                        role="tab"
                        aria-selected={view === v}
                        onClick={() => switchView(v)}
                        className={`flex-1 rounded-full py-1.5 text-sm font-medium transition-colors ${
                          view === v
                            ? "bg-accent-soft text-accent shadow-sm"
                            : "text-muted hover:text-foreground"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {error && (
                    <p className="rounded-xl border border-danger/30 bg-danger/8 px-3 py-2 text-sm text-danger">
                      {error}
                    </p>
                  )}

                  {view === "signin" && (
                    <>
                      <p className="text-sm text-muted">
                        Sign in with your passkey — fingerprint, Face ID or
                        security key. Enter your username.
                      </p>
                      <TextField
                        value={username}
                        onChange={(v) => setUsername(String(v ?? "").toLowerCase())}
                        fullWidth
                      >
                        <Label>Username</Label>
                        <Input
                          autoFocus
                          autoComplete="username"
                          onKeyDown={(e) => {
                            if (e.key === "Enter") submitPasskey();
                          }}
                        />
                      </TextField>
                      <Button
                        variant="primary"
                        fullWidth
                        isPending={busy}
                        onPress={submitPasskey}
                      >
                        <Icon name="key" className="mr-1.5" /> Sign in with passkey
                      </Button>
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
                        onChange={(v) => {
                          setUsername(String(v ?? "").toLowerCase());
                          // Clear the inline error as soon as the user edits.
                          if (fieldErrors.username)
                            setFieldErrors((e) => ({ ...e, username: undefined }));
                        }}
                        isInvalid={!!fieldErrors.username}
                        fullWidth
                      >
                        <Label>Username</Label>
                        <Input autoFocus autoComplete="username" placeholder="e.g. maria.popescu" />
                        {fieldErrors.username && (
                          <p className="text-xs text-danger">{fieldErrors.username}</p>
                        )}
                      </TextField>
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-3">
                        <TextField
                          value={firstName}
                          onChange={(v) => {
                            const val = String(v ?? "");
                            setFirstName(val);
                            if (fieldErrors.firstName)
                              setFieldErrors((e) => ({ ...e, firstName: undefined }));
                          }}
                          isInvalid={!!fieldErrors.firstName}
                          fullWidth
                        >
                          <Label>First name</Label>
                          <Input autoComplete="given-name" />
                          {fieldErrors.firstName && (
                            <p className="text-xs text-danger">{fieldErrors.firstName}</p>
                          )}
                        </TextField>
                        <TextField
                          value={lastName}
                          onChange={(v) => setLastName(String(v ?? ""))}
                          fullWidth
                        >
                          <Label>Last name</Label>
                          <Input autoComplete="family-name" />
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
                      <Button
                        variant="primary"
                        fullWidth
                        isPending={busy}
                        onPress={submitSignup}
                      >
                        <Icon name="key" className="mr-1.5" /> Create passkey & sign up
                      </Button>
                    </>
                  )}
                </div>
              )}
            </Modal.Body>
            {view !== "done" && (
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