"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, TextField, Label, Input } from "@heroui/react";
import { useAuth } from "@/lib/auth";
import PhotoField from "@/components/PhotoField";
import { Icon } from "@/components/Icon";
import { applyTheme, currentTheme } from "@/components/ThemeToggle";
import type { AppUser } from "@/lib/types";

const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

/**
 * "My account" — profile details, device passkey management, and theme
 * preferences in one clean hub.
 */
export default function AccountPage() {
  const { ready, user, token, saveUser, isAdmin } = useAuth();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    setTheme(currentTheme());
    const onTheme = (e: Event) => {
      const next = (e as CustomEvent).detail;
      if (next === "light" || next === "dark") setTheme(next);
    };
    window.addEventListener("tp-theme-change", onTheme);
    return () => window.removeEventListener("tp-theme-change", onTheme);
  }, []);

  useEffect(() => {
    if (!user) return;
    setFirstName(user.firstName ?? "");
    setLastName(user.lastName ?? "");
    setAvatarUrl(user.avatarUrl);
  }, [user]);

  if (!ready) {
    return (
      <div className="mx-auto max-w-2xl animate-pulse space-y-4">
        <div className="h-8 w-48 rounded-full bg-foreground/10" />
        <div className="h-36 rounded-2xl bg-foreground/10" />
        <div className="h-28 rounded-2xl bg-foreground/10" />
      </div>
    );
  }

  if (!user || !token) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-3 py-16 text-center">
        <Icon name="userPen" className="text-3xl text-muted" />
        <h1 className="font-display text-2xl">My account</h1>
        <p className="text-sm text-muted">Sign in to manage your profile, passkeys and preferences.</p>
        <Link href="/" className="text-sm text-accent underline-offset-2 hover:underline">
          ← Back to trips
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
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div className="border-b border-border/75 pb-3">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">
          Account &amp; Preferences
        </p>
        <h1 className="mt-0.5 font-display text-3xl sm:text-4xl">
          My <span className="text-gradient italic">Account</span>
        </h1>
        <p className="mt-1 text-sm text-muted">
          Signed in as{" "}
          <span className="font-mono font-semibold text-foreground">@{user.username}</span>
          {isAdmin ? " (Administrator)" : ""} — your username cannot be changed.
        </p>
      </div>

      {/* ---------- Profile ---------- */}
      <section className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5 shadow-2xs">
        <h2 className="font-display text-xl">Profile details</h2>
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
          hint="Upload an image from your device, drag and drop, or paste an image link."
        />

        {error && <p className="text-sm text-danger">{error}</p>}
        {saved && !error && (
          <p className="text-sm font-medium text-accent">Saved — your profile changes are live.</p>
        )}

        <div className="flex justify-end">
          <Button variant="primary" className="min-h-10" isPending={busy} onPress={save}>
            Save changes
          </Button>
        </div>
      </section>

      {/* ---------- Passkeys & Security ---------- */}
      <section className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-5 shadow-2xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-md">
            <h2 className="font-display text-xl">Passkeys &amp; device sign-in</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Register a passkey (Face ID, Touch ID, Windows Hello or hardware key) for this
              browser or device so you can sign in with one tap — no passwords needed.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            className="min-h-10 shrink-0"
            onPress={() => window.dispatchEvent(new CustomEvent("open-passkey-modal"))}
          >
            <Icon name="key" className="mr-1.5" /> Add passkey for this device
          </Button>
        </div>
      </section>

      {/* ---------- Appearance ---------- */}
      <section className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl">Appearance</h2>
            <p className="mt-0.5 text-xs text-muted">
              Switch between Cartographic Paper (Light) and Midnight Atlas (Dark).
            </p>
          </div>
          <div
            role="radiogroup"
            aria-label="Theme preference"
            className="inline-flex rounded-xl border border-border bg-surface-secondary/80 p-1"
          >
            {(
              [
                { id: "light" as const, label: "Light", icon: "sun" as const },
                { id: "dark" as const, label: "Dark", icon: "moon" as const },
              ]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={theme === opt.id}
                onClick={() => {
                  setTheme(opt.id);
                  applyTheme(opt.id);
                }}
                className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  theme === opt.id
                    ? "bg-surface text-foreground shadow-2xs"
                    : "text-muted hover:text-foreground"
                }`}
              >
                <Icon name={opt.icon} /> {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
