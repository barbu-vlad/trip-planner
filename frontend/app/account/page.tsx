"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, TextField, Label, Input } from "@heroui/react";
import { useAuth } from "@/lib/auth";
import PhotoField from "@/components/PhotoField";
import { Icon } from "@/components/Icon";
import type { AppUser } from "@/lib/types";

const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

/**
 * "My account" — members edit their own profile: first/last name and
 * profile photo. Username and passkeys are managed elsewhere (passkeys
 * via the account menu). Changes are PATCHed to /auth/me and the cached
 * session is updated so the header avatar refreshes immediately.
 */
export default function AccountPage() {
  const { ready, user, token, saveUser } = useAuth();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // Prefill the form from the signed-in user once auth resolves.
  useEffect(() => {
    if (!user) return;
    setFirstName(user.firstName ?? "");
    setLastName(user.lastName ?? "");
    setAvatarUrl(user.avatarUrl);
  }, [user]);

  if (!ready) {
    return (
      <div className="mx-auto max-w-xl animate-pulse space-y-4">
        <div className="h-8 w-48 rounded-full bg-foreground/10" />
        <div className="h-24 rounded-2xl bg-foreground/10" />
        <div className="h-24 rounded-2xl bg-foreground/10" />
      </div>
    );
  }

  if (!user || !token) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-3 py-16 text-center">
        <Icon name="userPen" className="text-3xl text-muted" />
        <h1 className="font-display text-xl font-bold">My account</h1>
        <p className="text-sm text-muted">Sign in to manage your name and profile photo.</p>
        <Link href="/" className="text-sm text-accent underline-offset-2 hover:underline">
          Back to the trips
        </Link>
      </div>
    );
  }

  const save = async () => {
    setSaved(false);
    if (firstName.trim().length < 2) {
      setError("Please enter your first name");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${BASE}/api/auth/me`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          avatarUrl,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Save failed (${res.status})`);
      saveUser(data.user as AppUser);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="mb-1 flex items-center gap-2 font-display text-2xl font-bold">
        <Icon name="userPen" className="text-accent" /> My account
      </h1>
      <p className="mb-6 text-sm text-muted">
        Update your name and profile photo. Your username is{" "}
        <span className="font-semibold text-foreground">@{user.username}</span> and can
        not be changed.
      </p>

      <div className="flex flex-col gap-4 rounded-2xl border border-foreground/10 bg-surface p-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField value={firstName} onChange={(v) => setFirstName(String(v ?? ""))}>
            <Label>First name</Label>
            <Input autoComplete="given-name" />
          </TextField>
          <TextField value={lastName} onChange={(v) => setLastName(String(v ?? ""))}>
            <Label>Last name (optional)</Label>
            <Input autoComplete="family-name" />
          </TextField>
        </div>

        <PhotoField
          value={avatarUrl}
          onChange={(v) => {
            setAvatarUrl(v);
            setSaved(false);
          }}
          label="Profile photo"
          shape="circle"
          previewSize={72}
          hint="Pick a file, drop an image on the preview, or paste a link."
        />

        {error && <p className="text-sm text-danger">{error}</p>}
        {saved && !error && <p className="text-sm text-accent">Saved — your changes are live.</p>}

        <div className="flex justify-end">
          <Button variant="primary" isPending={busy} onPress={save}>
            Save changes
          </Button>
        </div>
      </div>
    </div>
  );
}