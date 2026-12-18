"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Button, Card, Chip, Input, Label, Spinner, TextField } from "@heroui/react";
import { signupWithPasskey } from "@/lib/passkeys";
import { useAuth } from "@/lib/auth";
import PhotoField from "@/components/PhotoField";
import TripLogo from "@/components/TripLogo";
import { Icon } from "@/components/Icon";
import { tripDateLabel } from "@/lib/types";

const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
const USERNAME_RE = /^[a-z0-9_.-]{3,30}$/i;

interface InviteInfo {
  role: "viewer" | "editor";
  expiresAt: string | null;
  trip: {
    slug: string;
    title: string;
    subtitle: string | null;
    start_date: string | null;
    end_date: string | null;
    logo_url: string | null;
    flag: string | null;
  };
}

function validateSignup(username: string, firstName: string) {
  const errors: { username?: string; firstName?: string } = {};
  const u = username.trim();
  if (!u) errors.username = "Pick a username";
  else if (!USERNAME_RE.test(u))
    errors.username = "3–30 characters: letters, numbers, dot, dash or underscore";
  if (firstName.trim().length < 2) errors.firstName = "Required";
  return errors;
}

export default function InvitePage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? "";
  const { user, logout } = useAuth();

  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [username, setUsername] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; firstName?: string }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    fetch(`${BASE}/api/public/invite/${encodeURIComponent(token)}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "This invite link is not valid");
        return data as InviteInfo;
      })
      .then((data) => {
        if (!cancelled) setInvite(data);
      })
      .catch((e) => {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : "Could not load invite");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const submitSignup = async () => {
    const errors = validateSignup(username, firstName);
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;
    setSubmitError(null);
    setBusy(true);
    try {
      const res = await signupWithPasskey({
        username: username.trim(),
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        avatarUrl,
        inviteToken: token,
      });
      setDoneMsg(res.message);
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : "Signup failed");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <Spinner size="lg" color="accent" />
      </div>
    );
  }

  if (loadError || !invite) {
    return (
      <div className="mx-auto max-w-md py-12">
        <Card className="flex flex-col gap-3 p-6 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-danger/10 text-danger">
            <Icon name="warning" />
          </div>
          <h1 className="font-display text-2xl font-bold">Invite unavailable</h1>
          <p className="text-sm text-muted">
            {loadError || "This invite link is no longer valid."}
          </p>
          <div className="mt-2">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
            >
              Go to home
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const dates = tripDateLabel(invite.trip);
  const alreadyMember =
    user &&
    (user.role === "admin" || user.trips.some((t) => t.slug === invite.trip.slug));

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-5 py-6">
      {/* Trip invitation header card */}
      <Card className="glass flex flex-col gap-3 p-5">
        <div className="flex items-center gap-3">
          <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-foreground/5 text-2xl ring-1 ring-foreground/10">
            <TripLogo logoUrl={invite.trip.logo_url} flag={invite.trip.flag} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
              You&apos;re invited to join
            </p>
            <h1 className="truncate font-display text-2xl font-bold leading-tight">
              {invite.trip.title}
            </h1>
            {(invite.trip.subtitle || dates) && (
              <p className="truncate text-xs text-muted">
                {[invite.trip.subtitle, dates].filter(Boolean).join(" · ")}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3 text-xs text-muted">
          <Chip size="sm" color={invite.role === "editor" ? "accent" : "default"} variant="soft">
            {invite.role === "editor" ? "Editor access" : "Viewer access"}
          </Chip>
          <span>
            {invite.role === "editor"
              ? "You'll be able to add, edit and manage itinerary & costs."
              : "You'll be able to browse the itinerary, map and costs."}
          </span>
        </div>
      </Card>

      {/* Main action card */}
      {doneMsg ? (
        <Card className="flex flex-col gap-3 p-6">
          <div className="flex items-center gap-2.5 text-emerald-600">
            <Icon name="check" />
            <h2 className="font-display text-xl font-bold">Account created</h2>
          </div>
          <p className="text-sm text-muted">{doneMsg}</p>
          <div className="mt-1">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
            >
              Return to home
            </Link>
          </div>
        </Card>
      ) : alreadyMember ? (
        <Card className="flex flex-col gap-3 p-6">
          <h2 className="font-display text-xl font-bold">You already have access</h2>
          <p className="text-sm text-muted">
            You&apos;re signed in as <strong>{user.fullName}</strong> and already have access to{" "}
            <strong>{invite.trip.title}</strong>.
          </p>
          <div className="mt-1 flex flex-wrap gap-2">
            <Link
              href={`/${invite.trip.slug}`}
              className="inline-flex items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground transition-opacity hover:opacity-90"
            >
              Open {invite.trip.title}
            </Link>
          </div>
        </Card>
      ) : user ? (
        <Card className="flex flex-col gap-3 p-6">
          <h2 className="font-display text-xl font-bold">Signed in as {user.fullName}</h2>
          <p className="text-sm text-muted">
            Invite links create a new passkey account. If you want to register a new account for
            this trip, sign out first — or ask an admin to add your existing account directly.
          </p>
          <div className="mt-1 flex flex-wrap gap-2">
            <Button variant="secondary" onPress={() => logout()}>
              Sign out to create new account
            </Button>
          </div>
        </Card>
      ) : (
        <Card className="flex flex-col gap-4 p-6">
          <div>
            <h2 className="font-display text-xl font-bold">Create your account</h2>
            <p className="mt-0.5 text-xs text-muted">
              Sign up with a passkey (fingerprint, Face ID or security key). Once an admin approves
              your account, you&apos;ll automatically join <strong>{invite.trip.title}</strong> as{" "}
              <strong>{invite.role}</strong>.
            </p>
          </div>

          {submitError && (
            <p className="rounded-xl border border-danger/30 bg-danger/8 px-3 py-2 text-sm text-danger">
              {submitError}
            </p>
          )}

          <TextField
            value={username}
            onChange={(v) => {
              setUsername(String(v ?? "").toLowerCase());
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
                setFirstName(String(v ?? ""));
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
            label="Photo (optional)"
            hint="Upload or drop a profile photo — shown next to your name in the trip."
          />

          <Button variant="primary" fullWidth isPending={busy} onPress={submitSignup}>
            <Icon name="key" className="mr-1.5" /> Create account &amp; join trip
          </Button>
        </Card>
      )}
    </div>
  );
}
