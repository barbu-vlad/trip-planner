"use client";

import Link from "next/link";

import { useCallback, useEffect, useState } from "react";
import {
  Button, Card, Chip, Input, Label, ListBox, ListBoxItem,
  Select, Spinner, TextField, toast,
} from "@heroui/react";
import { Skeleton } from "@/components/Skeleton";
import { useAuth } from "@/lib/auth";
import { useTrip } from "@/lib/trip";
import { api } from "@/lib/api";
import { tripDateLabel } from "@/lib/types";
import { useRates } from "@/lib/rates";
import type { AppUser, Trip } from "@/lib/types";
import Reveal from "@/components/Reveal";
import PhotoField from "@/components/PhotoField";
import AssetImage from "@/components/AssetImage";
import { Icon } from "@/components/Icon";

type MembershipDraft = { tripId: number; role: "viewer" | "editor" };

/** Extract a single key from HeroUI's onSelectionChange value. */
function keyOf(key: unknown): string | null {
  if (key == null) return null;
  const first = typeof key === "object" ? Array.from(key as Set<string>)[0] : key;
  return first == null ? null : String(first);
}

export default function AdminPage() {
  const { ready, isAdmin, user } = useAuth();
  const { trips, refreshTrips } = useTrip();
  const [users, setUsers] = useState<AppUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<number, MembershipDraft[]>>({});
  const [newTripSel, setNewTripSel] = useState<Record<number, string>>({});
  const [savingUser, setSavingUser] = useState<number | null>(null);
  const [busyUser, setBusyUser] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const list = await api.list<AppUser>("/admin/users");
      setUsers(list);
      setDrafts(
        Object.fromEntries(
          list.map((u) => [
            u.id,
            u.trips
              .map((m) => ({
                tripId: trips.find((t) => t.slug === m.slug)?.id ?? -1,
                role: m.role,
              }))
              .filter((d) => d.tripId > 0),
          ])
        )
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load users");
    } finally {
      setLoading(false);
    }
  }, [trips]);

  useEffect(() => {
    if (isAdmin && ready) load();
  }, [isAdmin, ready, load]);

  if (!ready)
    return (
      <div className="flex justify-center py-20">
        <Spinner size="lg" color="accent" />
      </div>
    );

  if (!isAdmin)
    return user ? (
      <Card className="bg-danger/10 p-6">
        <h1 className="font-display text-xl font-bold">Admin access required</h1>
        <p className="mt-1 text-sm text-muted">
          Signed in as {user.fullName}, but this page is for admins only.
        </p>
      </Card>
    ) : (
      <AdminLoginCard />
    );

  if (loading)
    return (
      /* Page skeleton: heading, stat row, then the users table card */
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-44 rounded-xl" />
          <Skeleton className="h-3.5 w-64" />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16 rounded-2xl" />
          ))}
        </div>
        <div className="glass flex flex-col gap-3 rounded-2xl p-4">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="size-9 rounded-full" />
              <Skeleton className="h-4 w-40" />
              <Skeleton className="ml-auto h-7 w-24 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    );

  const pending = users.filter((u) => u.status === "pending");
  const members = users.filter((u) => u.status !== "pending");

  const notify = (title: string, variant: "success" | "danger" | "warning" = "success") =>
    toast(title, { variant });

  const approve = async (id: number, name?: string) => {
    setBusyUser(id);
    try {
      await api.create(`/admin/users/${id}/approve`, {});
      await load();
      notify(`${name ?? "Account"} activated`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Could not activate", "danger");
    } finally {
      setBusyUser(null);
    }
  };
  const disable = async (id: number, name?: string) => {
    if (!confirm("Disable this account? They will no longer be able to sign in.")) return;
    setBusyUser(id);
    try {
      await api.create(`/admin/users/${id}/disable`, {});
      await load();
      notify(`${name ?? "Account"} disabled`, "warning");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Could not disable", "danger");
    } finally {
      setBusyUser(null);
    }
  };
  const remove = async (id: number, name?: string) => {
    if (!confirm("Delete this account permanently?")) return;
    setBusyUser(id);
    try {
      await api.remove("/admin/users", id);
      await load();
      notify(`${name ?? "Account"} deleted`, "warning");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Could not delete", "danger");
    } finally {
      setBusyUser(null);
    }
  };

  /** Autosave a user's memberships — called immediately on every change. */
  const saveMemberships = async (u: AppUser, next: MembershipDraft[], action: string) => {
    const clean = next.filter((d) => d.tripId > 0);
    setSavingUser(u.id);
    try {
      await api.put(`/admin/users/${u.id}/memberships`, { memberships: clean });
      setDrafts((prev) => ({ ...prev, [u.id]: clean }));
      await load();
      const tripName = (id: number) => trips.find((t) => t.id === id)?.title ?? `#${id}`;
      notify(
        clean.length === 0
          ? `${u.fullName}: all trips removed`
          : `${action} — ${u.fullName} → ${tripName(clean[clean.length - 1].tripId)}`,
        "success"
      );
    } catch (e) {
      notify(e instanceof Error ? e.message : "Save failed", "danger");
    } finally {
      setSavingUser(null);
    }
  };

  const tripById = (id: number) => trips.find((t) => t.id === id);

  return (
    <div className="flex flex-col gap-8">
      <div className="border-b border-border/75 pb-3">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">
          Workspace Administration
        </p>
        <h1 className="mt-0.5 font-display text-3xl sm:text-4xl">
          Admin <span className="text-gradient italic">Console</span>
        </h1>
        <p className="mt-1 text-sm text-muted">
          Activate signed-up members, assign them to trips and grant editor
          rights. Editors manage trip content like an admin, but not users.
        </p>
      </div>

      {error && (
        <Card className="bg-danger/10 p-4">
          <p className="text-sm text-danger">{error}</p>
        </Card>
      )}

      {/* ---------- Pending approvals ---------- */}
      <section className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 font-display text-xl font-bold">
          Pending approval
          {pending.length > 0 && (
            <Chip size="sm" color="warning" variant="soft">
              {pending.length}
            </Chip>
          )}
        </h2>
        {pending.length === 0 && (
          <div className="flex items-center gap-3 rounded-2xl border border-dashed border-border bg-surface/65 px-4 py-4 text-sm text-muted">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent/10 text-xs text-accent">
              <Icon name="check" />
            </span>
            <span>No one is waiting for approval right now.</span>
          </div>
        )}
        {pending.map((u, i) => (
          <Reveal key={u.id} delay={i * 50}>
            <div className="glass card-lift flex flex-wrap items-center gap-3 rounded-2xl p-4">
              <Avatar user={u} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-1.5 font-semibold">
                  <span className="truncate">{u.fullName}</span>
                  {u.invitedTrip && (
                    <Chip size="sm" color="accent" variant="soft">
                      Invited to {u.invitedTrip.title} · {u.invitedTrip.role}
                    </Chip>
                  )}
                </span>
                <span className="text-xs text-muted">
                  {u.username ? `@${u.username} · ` : ""}
                  {u.avatarUrl ? "photo added" : "no photo"}
                  {u.invitedTrip ? " · auto-assigned on activation" : ""}
                </span>
              </div>
              <Button
                size="sm"
                variant="primary"
                isPending={busyUser === u.id}
                onPress={() => approve(u.id, u.fullName)}
              >
                ✓ Activate
              </Button>
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                aria-label={`Delete ${u.fullName}`}
                isPending={busyUser === u.id}
                onPress={() => remove(u.id, u.fullName)}
              >
                <Icon name="trash" />
              </Button>
            </div>
          </Reveal>
        ))}
      </section>

      {/* ---------- Accounts ---------- */}
      <section className="flex flex-col gap-3">
        <h2 className="font-display text-xl font-bold">Accounts</h2>
        {members.map((u, i) => {
          const draft = drafts[u.id] ?? [];
          const unassigned = trips.filter((t) => !draft.some((d) => d.tripId === t.id));
          return (
            <Reveal key={u.id} delay={i * 50}>
              <div className="glass flex flex-col gap-3 rounded-2xl p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Avatar user={u} />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-1.5 truncate font-semibold">
                      {u.fullName}
                      {u.role === "admin" && (
                        <Chip size="sm" color="accent" variant="soft">
                          admin
                        </Chip>
                      )}
                    </span>
                    <span className="text-xs text-muted">
                      {u.status}
                      {u.username ? ` · @${u.username}` : ""}
                    </span>
                  </div>
                  {savingUser === u.id && (
                    <span className="flex items-center gap-1.5 text-xs text-accent">
                      <Spinner size="sm" /> saving…
                    </span>
                  )}
                  {u.role !== "admin" && (
                    <div className="flex items-center gap-2">
                      {u.status === "active" ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          isPending={busyUser === u.id}
                          onPress={() => disable(u.id, u.fullName)}
                        >
                          Disable
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          isPending={busyUser === u.id}
                          onPress={() => approve(u.id, u.fullName)}
                        >
                          Activate
                        </Button>
                      )}
                      <Button
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        aria-label={`Delete ${u.fullName}`}
                        isPending={busyUser === u.id}
                        onPress={() => remove(u.id, u.fullName)}
                      >
                        <Icon name="trash" />
                      </Button>
                    </div>
                  )}
                </div>

                {u.role !== "admin" && (
                  <div className="flex flex-col gap-2 border-t border-foreground/8 pt-3">
                    {draft.map((d, idx) => (
                      <div
                        key={idx}
                        className={`flex flex-wrap items-center gap-2 transition-opacity ${
                          savingUser === u.id ? "opacity-60" : ""
                        }`}
                      >
                        <TripSelect
                          className="min-w-44 flex-1"
                          selectedId={String(d.tripId)}
                          trips={trips}
                          onPick={(id) =>
                            saveMemberships(
                              u,
                              draft.map((x, xi) =>
                                xi === idx ? { ...x, tripId: Number(id) } : x
                              ),
                              "Trip changed"
                            )
                          }
                        />
                        <RoleSelect
                          className="w-36"
                          role={d.role}
                          onPick={(role) =>
                            saveMemberships(
                              u,
                              draft.map((x, xi) => (xi === idx ? { ...x, role } : x)),
                              "Role changed"
                            )
                          }
                        />
                        <Button
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          aria-label="Remove assignment"
                          onPress={() =>
                            saveMemberships(
                              u,
                              draft.filter((_, xi) => xi !== idx),
                              "Removed"
                            )
                          }
                        >
                          <Icon name="xmark" />
                        </Button>
                      </div>
                    ))}

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-24 text-sm text-muted">Add trip</span>
                      {unassigned.length > 0 ? (
                        <>
                          <TripSelect
                            className="min-w-44 flex-1"
                            placeholder="Choose trip…"
                            selectedId={newTripSel[u.id] ?? null}
                            trips={unassigned}
                            onPick={(id) =>
                              setNewTripSel((prev) => ({ ...prev, [u.id]: id }))
                            }
                          />
                          <Button
                            size="sm"
                            variant="secondary"
                            isDisabled={!newTripSel[u.id]}
                            isPending={savingUser === u.id}
                            onPress={() => {
                              const tripId = Number(newTripSel[u.id]);
                              if (!tripId) return;
                              saveMemberships(
                                u,
                                [...draft, { tripId, role: "viewer" }],
                                "Assigned"
                              );
                              setNewTripSel((prev) => ({ ...prev, [u.id]: "" }));
                            }}
                          >
                            + Assign
                          </Button>
                        </>
                      ) : (
                        <span className="text-xs text-muted">
                          assigned to all trips
                        </span>
                      )}
                      <span className="text-[11px] text-muted">
                        Changes save automatically
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </Reveal>
          );
        })}
      </section>

      {/* ---------- Trips ---------- */}
      <TripsSection trips={trips} onCreated={refreshTrips} />
    </div>
  );
}

/**
 * Dedicated admin sign-in (username + password). Members use passkeys from
 * the main sign-in dialog — this form is only for the admin account.
 */
function AdminLoginCard() {
  const { login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await login(username.trim(), password);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Login failed");
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-sm flex-col gap-5 pt-10">
      <div className="flex flex-col items-center gap-2.5 text-center">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-accent text-2xl text-accent-foreground shadow-md">
          <Icon name="shield" />
        </span>
        <h1 className="font-display text-3xl">Admin sign in</h1>
        <p className="text-sm text-muted">
          This page manages trips and users. Members sign in with a passkey
          from the trip pages instead.
        </p>
      </div>
      <Card className="flex flex-col gap-3.5 border border-border p-5 shadow-sm">
        <TextField value={username} onChange={(v) => setUsername(String(v ?? ""))}>
          <Label>Username</Label>
          <Input autoFocus autoComplete="username" />
        </TextField>
        <TextField value={password} onChange={(v) => setPassword(String(v ?? ""))}>
          <Label>Password</Label>
          <Input
            type="password"
            autoComplete="current-password"
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
            }}
          />
        </TextField>
        {error && <p className="text-sm text-danger">{error}</p>}
        <Button variant="primary" fullWidth className="min-h-10" isPending={busy} onPress={submit}>
          Sign in as admin
        </Button>
        <Link
          href="/"
          className="pt-1 text-center text-sm text-muted underline-offset-2 hover:text-foreground hover:underline"
        >
          ← Back to trips
        </Link>
      </Card>
    </div>
  );
}

function Avatar({ user: u }: { user: AppUser }) {
  if (u.avatarUrl)
    return (
      <AssetImage
        src={u.avatarUrl}
        alt=""
        width={44}
        height={44}
        className="size-11 shrink-0 rounded-full object-cover ring-2 ring-accent/30"
      />
    );
  return (
    <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent/15 text-base font-bold text-accent">
      {u.fullName.slice(0, 1).toUpperCase()}
    </span>
  );
}

function TripSelect({
  className,
  selectedId,
  placeholder,
  trips,
  onPick,
}: {
  className?: string;
  selectedId: string | null;
  placeholder?: string;
  trips: Trip[];
  onPick: (id: string) => void;
}) {
  return (
    <Select
      className={className}
      selectedKey={selectedId ?? undefined}
      placeholder={placeholder}
      onSelectionChange={(key) => {
        const id = keyOf(key);
        if (id) onPick(id);
      }}
    >
      <Select.Trigger>
        <Select.Value />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {trips.map((t) => (
            <ListBoxItem key={String(t.id)} id={String(t.id)} textValue={t.title}>
              {t.flag} {t.title}
            </ListBoxItem>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

function RoleSelect({
  className,
  role,
  onPick,
}: {
  className?: string;
  role: "viewer" | "editor";
  onPick: (role: "viewer" | "editor") => void;
}) {
  return (
    <Select
      className={className}
      selectedKey={role}
      onSelectionChange={(key) => {
        const r = keyOf(key);
        if (r === "viewer" || r === "editor") onPick(r);
      }}
    >
      <Select.Trigger>
        <Select.Value />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          <ListBoxItem key="viewer" id="viewer" textValue="Viewer">
            Viewer
          </ListBoxItem>
          <ListBoxItem key="editor" id="editor" textValue="Editor">
            Editor
          </ListBoxItem>
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

const COVER_PRESETS = [
  { label: "Highlands & Skye", url: "/covers/highlands.png" },
  { label: "Coastal Islands", url: "/covers/coastal.svg" },
  { label: "Alpine Road Trip", url: "/covers/alpine.svg" },
  { label: "Historic City", url: "/covers/city.svg" },
];

function TripsSection({ trips, onCreated }: { trips: Trip[]; onCreated: () => void }) {
  const rates = useRates();
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<Record<string, string>>({ currency: "RON" });
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  // Support deep link from Landing page (`/?newTrip=1` -> `/admin?newTrip=1`).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("newTrip") === "1") {
      setEditingId(null);
      setForm({ currency: "RON" });
      setLogoUrl("/covers/highlands.png");
      setOpen(true);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  const set = (k: string) => (v: unknown) => {
    setForm((f) => ({ ...f, [k]: v == null ? "" : String(v) }));
    setDirty(true);
  };

  const openCreate = () => {
    setEditingId(null);
    setForm({ currency: "RON" });
    setLogoUrl(null);
    setError(null);
    setDirty(false);
    setSaveState("idle");
    setOpen(true);
  };

  const openEdit = (t: Trip) => {
    setEditingId(t.id);
    setForm({
      slug: t.slug,
      title: t.title,
      subtitle: t.subtitle ?? "",
      start_date: t.start_date ?? "",
      end_date: t.end_date ?? "",
      transport: t.transport ?? "",
      currency: t.currency ?? "RON",
    });
    setLogoUrl(t.logo_url ?? null);
    setError(null);
    setDirty(false);
    setSaveState("idle");
    setOpen(true);
  };

  const buildPayload = () => ({
    slug: form.slug,
    title: form.title,
    subtitle: form.subtitle || null,
    start_date: form.start_date || null,
    end_date: form.end_date || null,
    transport: form.transport || null,
    logo_url: logoUrl || null,
    currency: form.currency || "RON",
  });

  // Editing an existing trip: changes autosave (debounced) — no Save button.
  useEffect(() => {
    if (!open || !editingId || !dirty) return;
    const t = setTimeout(async () => {
      setSaveState("saving");
      try {
        await api.put(`/admin/trips/${editingId}`, buildPayload());
        setDirty(false);
        setSaveState("saved");
        onCreated();
        toast("Trip saved", { variant: "success" });
        setTimeout(() => setSaveState("idle"), 1600);
      } catch (e) {
        setSaveState("error");
        toast(e instanceof Error ? e.message : "Could not save trip", { variant: "danger" });
      }
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, logoUrl, dirty, editingId, open]);

  // Only used for creating a new trip (autosave handles edits).
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await api.create("/admin/trips", buildPayload());
      setOpen(false);
      onCreated();
      toast(`Trip "${form.title}" created`, { variant: "success" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create trip");
      toast(e instanceof Error ? e.message : "Could not create trip", { variant: "danger" });
    } finally {
      setSaving(false);
    }
  };

  const field = (name: string, label: string, type = "text") => (
    <TextField value={form[name] ?? ""} onChange={set(name)}>
      <Label>{label}</Label>
      <Input type={type} />
    </TextField>
  );

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-xl font-bold">Trips</h2>
        <Button size="sm" variant="secondary" onPress={() => (open ? setOpen(false) : openCreate())}>
          {open ? "Cancel" : "+ New trip"}
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {trips.map((t, i) => (
          <Reveal key={t.id} delay={i * 50}>
            <div className="glass card-lift flex flex-col gap-1 rounded-2xl p-4">
              <Link
                href={`/${t.slug}`}
                className="flex flex-col gap-1 no-underline"
              >
                <span className="flex items-center gap-2 font-display text-lg font-bold text-foreground">
                  {t.logo_url ? (
                    <AssetImage src={t.logo_url} alt="" width={24} height={24} className="size-6 rounded-md object-cover ring-1 ring-foreground/10" />
                  ) : (
                    <span>{t.flag ? t.flag : <Icon name="compass" />}</span>
                  )}
                  {t.title}
                  {t.subtitle ? ` — ${t.subtitle}` : ""}
                </span>
                <span className="text-sm text-muted">
                  {tripDateLabel(t) || "dates TBD"} ·{" "}
                  {t.assigned_users?.length ?? 0} assigned ·{" "}
                  <code className="text-xs">/{t.slug}</code>
                </span>
              </Link>
              <button
                type="button"
                className="mt-2 inline-flex min-h-9 cursor-pointer items-center gap-1.5 self-start rounded-lg border border-border bg-surface-secondary/70 px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-accent/50 hover:text-accent"
                onClick={() => openEdit(t)}
              >
                <Icon name="edit" /> Edit trip
              </button>
            </div>
          </Reveal>
        ))}
      </div>

      {open && (
        <Card className="flex flex-col gap-3 p-4">
          {editingId && (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-muted">Changes save automatically</span>
              {saveState === "saving" && (
                <span className="flex items-center gap-1.5 text-accent">
                  <Spinner size="sm" /> saving…
                </span>
              )}
              {saveState === "saved" && (
                <span className="text-[oklch(0.6_0.15_150)]">Saved ✓</span>
              )}
              {saveState === "error" && (
                <span className="text-danger">Save failed — keep editing to retry</span>
              )}
            </div>
          )}
          <PhotoField
            value={logoUrl}
            onChange={(v) => {
              setLogoUrl(v);
              setDirty(true);
            }}
            label="Trip cover artwork"
            hint="Full-bleed 16:10 cover shown on the trip shelf. Upload an image, paste a URL, or pick a preset below."
            shape="rounded"
            previewSize={72}
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-muted">Cover presets:</span>
            {COVER_PRESETS.map((preset) => (
              <button
                key={preset.url}
                type="button"
                onClick={() => {
                  setLogoUrl(preset.url);
                  setDirty(true);
                }}
                className={`min-h-8 cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                  logoUrl === preset.url
                    ? "border-accent bg-accent/12 text-accent"
                    : "border-border bg-surface text-muted hover:text-foreground"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {field("title", "Title *")}
            {field("subtitle", "Subtitle (gradient part)")}
            {field("slug", editingId ? "Slug" : "Slug * (URL, e.g. greece-2028)")}
            {field("start_date", "Start date", "date")}
            {field("end_date", "End date", "date")}
            {field("transport", "Transport")}
            <div className="flex flex-col gap-1">
              <Label>Currency (all costs are converted to it)</Label>
              <select
                className="rounded-lg border border-foreground/10 bg-foreground/5 px-2.5 py-2 text-sm text-foreground"
                value={form.currency || "RON"}
                onChange={(e) => set("currency")(e.target.value)}
              >
                {Object.keys(rates?.rates ?? { RON: 1 }).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {editingId && (
                <span className="text-xs text-muted">
                  Changing it converts all stored costs to the new currency.
                </span>
              )}
            </div>
          </div>
          <p className="flex items-start gap-1.5 text-xs text-muted">
            <Icon name="plane" className="mt-0.5 shrink-0" />
            <span>
              Flight references live in the trip&apos;s Flights list (Costs page) —
              each flight can be assigned to specific travelers.
            </span>
          </p>
          {error && <p className="text-sm text-danger">{error}</p>}
          {!editingId && (
            <Button variant="primary" isPending={saving} onPress={save}>
              Create trip
            </Button>
          )}
        </Card>
      )}
    </section>
  );
}