"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Button, Calendar, ListBox, ListBoxItem, Modal, Select, Switch, toast, useOverlayState,
} from "@heroui/react";
import { CalendarDate, createCalendar, type DateValue } from "@internationalized/date";
import { api, ApiError } from "@/lib/api";
import { Icon } from "@/components/Icon";

/**
 * Share-link management for one trip: create read-only public links
 * (password-protected, optional expiry, optional TinyURL shortening) and
 * revoke existing ones. Non-users open the link at /share/<token>, enter the
 * password and get a read-only view of the trip.
 *
 * "Hide sensitive information" is ON by default: per-person costs, payers and
 * the crew list are then stripped server-side before anything is sent.
 *
 * All form controls are HeroUI (Checkbox, Select, Calendar) — no native
 * selects/date pickers. Layout is mobile-first: every row stacks cleanly
 * on narrow screens.
 */

interface ShareLinkInfo {
  id: number;
  url: string;
  shortUrl: string | null;
  hideSensitive: boolean;
  expiresAt: string | null;
  createdBy: string | null;
  createdAt: string;
  lastSeen: string | null;
  expired: boolean;
}

interface CreatedLink {
  id: number;
  url: string;
  shortUrl: string | null;
  password: string;
  hideSensitive: boolean;
  expiresAt: string | null;
}

interface InviteLinkInfo {
  id: number;
  url: string;
  role: "viewer" | "editor";
  expiresAt: string | null;
  maxUses: number | null;
  uses: number;
  createdBy: string | null;
  createdAt: string;
  expired: boolean;
  exhausted: boolean;
}

const INVITE_EXPIRY_PRESETS: { value: string; label: string }[] = [
  { value: "1", label: "1 day" },
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "never", label: "No expiration" },
];

const MAX_USES_PRESETS: { value: string; label: string }[] = [
  { value: "unlimited", label: "Unlimited" },
  { value: "1", label: "1 person" },
  { value: "5", label: "5 people" },
  { value: "10", label: "10 people" },
];

/** Expiry options; "custom" reveals the inline calendar. */
const EXPIRY_PRESETS: { value: string; label: string }[] = [
  { value: "1", label: "1 day" },
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "custom", label: "Custom date…" },
  { value: "never", label: "No expiration" },
];

const WEEKDAY_LABELS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

const fmtDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : "never";

const fmtDay = (d: Date | null) =>
  d
    ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : "Pick a date";

/* ---- @internationalized/date CalendarDate ↔ JS Date ----
 * HeroUI's Calendar works with real DateValue instances (the same calendar
 * the component uses internally), not plain objects. */

const CAL = createCalendar("iso8601");

const toCalDate = (d: Date | null): CalendarDate | null =>
  d ? new CalendarDate(CAL, d.getFullYear(), d.getMonth() + 1, d.getDate()) : null;

const fromCalDate = (v: DateValue | null): Date | null =>
  v ? new Date(v.year, v.month - 1, v.day) : null;

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant="secondary"
      size="sm"
      onPress={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          window.setTimeout(() => setDone(false), 1500);
        } catch {
          /* clipboard blocked — the text stays selectable */
        }
      }}
      className="shrink-0"
    >
      {done ? "Copied" : label}
    </Button>
  );
}

export function ShareModal({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false);
  const modalState = useOverlayState({ isOpen: open, onOpenChange: setOpen });
  const [tab, setTab] = useState<"invite" | "share">("invite");

  // Read-only share links state
  const [links, setLinks] = useState<ShareLinkInfo[]>([]);
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [hideSensitive, setHideSensitive] = useState(true);
  const [expiry, setExpiry] = useState("7");
  const [customDate, setCustomDate] = useState<Date | null>(null);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreatedLink | null>(null);

  // Invite-to-join links state
  const [invites, setInvites] = useState<InviteLinkInfo[]>([]);
  const [loadingInvites, setLoadingInvites] = useState(false);
  const [inviteRole, setInviteRole] = useState<"viewer" | "editor">("editor");
  const [inviteExpiry, setInviteExpiry] = useState("7");
  const [inviteMaxUses, setInviteMaxUses] = useState("unlimited");
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [createdInvite, setCreatedInvite] = useState<InviteLinkInfo | null>(null);

  const loadLinks = useCallback(async () => {
    if (!slug) return;
    setLoadingLinks(true);
    try {
      setLinks(await api.list<ShareLinkInfo>(`/trips/${slug}/share`));
    } catch {
      /* modal stays usable; the list simply stays empty */
    } finally {
      setLoadingLinks(false);
    }
  }, [slug]);

  const loadInvites = useCallback(async () => {
    if (!slug) return;
    setLoadingInvites(true);
    try {
      setInvites(await api.list<InviteLinkInfo>(`/trips/${slug}/invites`));
    } catch {
      /* modal stays usable; the list simply stays empty */
    } finally {
      setLoadingInvites(false);
    }
  }, [slug]);

  useEffect(() => {
    if (open) {
      setCreated(null);
      setCreatedInvite(null);
      loadLinks();
      loadInvites();
    }
  }, [open, loadLinks, loadInvites]);

  // Calendar bounds must keep a stable identity (react-aria memoizes its
  // state against them): today … +2 years.
  const minDateValue = useMemo(() => toCalDate(new Date())!, []);
  const maxDateValue = useMemo(() => {
    const t = new Date();
    t.setFullYear(t.getFullYear() + 2);
    return toCalDate(t)!;
  }, []);

  const createLink = async () => {
    if (!slug) return;
    let expiresAt: string | null = null;
    if (expiry === "never") expiresAt = null;
    else if (expiry === "custom") {
      if (!customDate) {
        toast("Pick an expiration date first", { variant: "warning" });
        return;
      }
      // End of the chosen day, local time.
      expiresAt = new Date(
        customDate.getFullYear(),
        customDate.getMonth(),
        customDate.getDate(),
        23, 59, 59
      ).toISOString();
      if (new Date(expiresAt).getTime() <= Date.now()) {
        toast("Pick a future date", { variant: "warning" });
        return;
      }
    } else {
      expiresAt = new Date(Date.now() + Number(expiry) * 86_400_000).toISOString();
    }
    setCreating(true);
    try {
      const res = await api.create<CreatedLink>(`/trips/${slug}/share`, {
        hideSensitive,
        expiresAt,
      });
      setCreated(res);
      loadLinks();
    } catch (e) {
      toast(e instanceof ApiError ? e.message.replace(/^API .*?: /, "") : "Could not create link", {
        variant: "danger",
      });
    } finally {
      setCreating(false);
    }
  };

  const revoke = async (id: number) => {
    try {
      await api.remove(`/trips/${slug}/share`, id);
      toast("Share link revoked", { variant: "warning" });
      loadLinks();
    } catch {
      toast("Could not revoke the link", { variant: "danger" });
    }
  };

  const createInvite = async () => {
    if (!slug) return;
    const expiresAt =
      inviteExpiry === "never"
        ? null
        : new Date(Date.now() + Number(inviteExpiry) * 86_400_000).toISOString();
    const maxUses = inviteMaxUses === "unlimited" ? null : Number(inviteMaxUses);
    setCreatingInvite(true);
    try {
      const res = await api.create<InviteLinkInfo>(`/trips/${slug}/invites`, {
        role: inviteRole,
        expiresAt,
        maxUses,
      });
      setCreatedInvite(res);
      loadInvites();
    } catch (e) {
      toast(
        e instanceof ApiError ? e.message.replace(/^API .*?: /, "") : "Could not create invite",
        { variant: "danger" }
      );
    } finally {
      setCreatingInvite(false);
    }
  };

  const revokeInvite = async (id: number) => {
    try {
      await api.remove(`/trips/${slug}/invites`, id);
      toast("Invite link revoked", { variant: "warning" });
      loadInvites();
    } catch {
      toast("Could not revoke the invite", { variant: "danger" });
    }
  };

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        onPress={() => modalState.open()}
        aria-label="Share this trip"
        className="min-h-9 min-w-9 px-3"
      >
        {/* Icon-only on the mobile header (saves space); label from sm up. */}
        <Icon name="share" className="sm:mr-1.5" />
        <span className="hidden sm:inline">Share</span>
      </Button>

      <Modal state={modalState}>
        <Modal.Backdrop>
          <Modal.Container size="lg">
            <Modal.Dialog>
              <Modal.Header>
                <Modal.Heading>Share &amp; invite</Modal.Heading>
              </Modal.Header>
              <Modal.Body>
                <div className="flex flex-col gap-4">
                  {/* Mode switcher: Invite to join vs Read-only public share */}
                  <div
                    role="tablist"
                    aria-label="Share mode"
                    className="flex rounded-full border border-foreground/10 bg-foreground/5 p-1"
                  >
                    {(
                      [
                        { id: "invite" as const, label: "Invite to join", icon: "users" as const },
                        { id: "share" as const, label: "Read-only share", icon: "share" as const },
                      ]
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        role="tab"
                        aria-selected={tab === t.id}
                        onClick={() => setTab(t.id)}
                        className={`flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-semibold transition-colors sm:text-sm ${
                          tab === t.id
                            ? "bg-accent-soft text-accent shadow-sm"
                            : "text-muted hover:text-foreground"
                        }`}
                      >
                        <Icon name={t.icon} className="text-xs" />
                        <span>{t.label}</span>
                      </button>
                    ))}
                  </div>

                  {tab === "invite" ? (
                    <>
                      <p className="text-xs text-muted">
                        Invite someone to create an account for this trip. Once an admin approves
                        their account, they are <strong>automatically assigned</strong> to this trip
                        with the permission you choose below.
                      </p>

                      {/* Freshly created invite link */}
                      {createdInvite && (
                        <div className="flex flex-col gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/8 p-3">
                          <div className="text-xs font-semibold text-emerald-600">
                            Invite link ready — share it with your traveler
                          </div>
                          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                            <code className="min-w-0 truncate rounded-lg bg-background/70 px-2 py-1.5 text-xs">
                              {createdInvite.url}
                            </code>
                            <CopyButton text={createdInvite.url} label="Copy invite" />
                          </div>
                          <p className="text-[11px] text-muted">
                            Permission: <strong className="capitalize">{createdInvite.role}</strong>
                            {" · "}expires {fmtDate(createdInvite.expiresAt)}
                            {createdInvite.maxUses != null
                              ? ` · max ${createdInvite.maxUses} use${createdInvite.maxUses === 1 ? "" : "s"}`
                              : ""}
                          </p>
                        </div>
                      )}

                      {/* Invite creation form */}
                      <div className="flex flex-col gap-3 rounded-2xl border border-foreground/12 p-3">
                        <div className="flex flex-col gap-1.5">
                          <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                            Trip permission
                          </span>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {(
                              [
                                {
                                  role: "editor" as const,
                                  title: "Editor",
                                  desc: "Can add, edit and delete itinerary & cost items",
                                },
                                {
                                  role: "viewer" as const,
                                  title: "Viewer",
                                  desc: "Can browse itinerary, map and costs (read-only)",
                                },
                              ]
                            ).map((opt) => {
                              const active = inviteRole === opt.role;
                              return (
                                <button
                                  key={opt.role}
                                  type="button"
                                  onClick={() => setInviteRole(opt.role)}
                                  className={`flex cursor-pointer flex-col gap-0.5 rounded-xl border p-2.5 text-left transition-all ${
                                    active
                                      ? "border-accent bg-accent/10"
                                      : "border-foreground/12 bg-foreground/[0.02] hover:border-accent/40"
                                  }`}
                                >
                                  <span
                                    className={`text-sm font-semibold ${
                                      active ? "text-accent" : "text-foreground"
                                    }`}
                                  >
                                    {opt.title}
                                  </span>
                                  <span className="text-[11px] text-muted">{opt.desc}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className="flex flex-col gap-1.5">
                            <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                              Link expires
                            </span>
                            <Select
                              selectedKey={inviteExpiry}
                              onSelectionChange={(key) => setInviteExpiry(String(key))}
                              aria-label="Invite link expiration"
                              className="w-full"
                            >
                              <Select.Trigger>
                                <Select.Value />
                              </Select.Trigger>
                              <Select.Popover>
                                <ListBox>
                                  {INVITE_EXPIRY_PRESETS.map((p) => (
                                    <ListBoxItem key={p.value} id={p.value} textValue={p.label}>
                                      {p.label}
                                    </ListBoxItem>
                                  ))}
                                </ListBox>
                              </Select.Popover>
                            </Select>
                          </div>

                          <div className="flex flex-col gap-1.5">
                            <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                              Max signups
                            </span>
                            <Select
                              selectedKey={inviteMaxUses}
                              onSelectionChange={(key) => setInviteMaxUses(String(key))}
                              aria-label="Maximum signups"
                              className="w-full"
                            >
                              <Select.Trigger>
                                <Select.Value />
                              </Select.Trigger>
                              <Select.Popover>
                                <ListBox>
                                  {MAX_USES_PRESETS.map((p) => (
                                    <ListBoxItem key={p.value} id={p.value} textValue={p.label}>
                                      {p.label}
                                    </ListBoxItem>
                                  ))}
                                </ListBox>
                              </Select.Popover>
                            </Select>
                          </div>
                        </div>

                        <div className="flex justify-end">
                          <Button
                            variant="primary"
                            onPress={createInvite}
                            isDisabled={creatingInvite}
                            className="w-full sm:w-auto"
                          >
                            {creatingInvite
                              ? "Creating…"
                              : createdInvite
                                ? "Create another invite"
                                : "Create invite link"}
                          </Button>
                        </div>
                      </div>

                      {/* Existing invite links */}
                      <div className="flex flex-col gap-2">
                        <div className="text-xs font-semibold uppercase tracking-wide text-muted">
                          {loadingInvites
                            ? "Loading invites…"
                            : `Active invite links (${invites.length})`}
                        </div>
                        {invites.map((inv) => (
                          <div
                            key={inv.id}
                            className="flex flex-col gap-2 rounded-xl border border-foreground/12 px-3 py-2 sm:flex-row sm:items-center"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                    inv.role === "editor"
                                      ? "bg-accent/12 text-accent"
                                      : "bg-foreground/8 text-muted"
                                  }`}
                                >
                                  {inv.role}
                                </span>
                                <span className="truncate text-xs">{inv.url}</span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-muted">
                                {inv.expired ? (
                                  <span className="text-red-500">
                                    Expired {fmtDate(inv.expiresAt)}
                                  </span>
                                ) : inv.exhausted ? (
                                  <span className="text-red-500">Max uses reached</span>
                                ) : (
                                  <>expires {fmtDate(inv.expiresAt)}</>
                                )}
                                {" · "}
                                {inv.maxUses != null
                                  ? `${inv.uses}/${inv.maxUses} used`
                                  : `${inv.uses} ${inv.uses === 1 ? "use" : "uses"}`}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-2 sm:justify-end">
                              <CopyButton text={inv.url} label="Copy" />
                              <Button
                                variant="secondary"
                                size="sm"
                                onPress={() => revokeInvite(inv.id)}
                                className="border-red-500/30 text-red-500"
                              >
                                Revoke
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <>
                  <p className="text-xs text-muted">
                    Share links open a <strong>read-only</strong> view of the trip for people
                    without an account. Each link has its own password — send it separately
                    from the link.
                  </p>

                  {/* ---- Freshly created link ---- */}
                  {created && (
                    <div className="flex flex-col gap-2.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/8 p-3">
                      <div className="text-xs font-semibold text-emerald-600">
                        Link ready — copy it now
                      </div>
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                        <code className="min-w-0 truncate rounded-lg bg-background/70 px-2 py-1.5 text-xs">
                          {created.shortUrl || created.url}
                        </code>
                        <CopyButton text={created.shortUrl || created.url} label="Copy link" />
                        {created.shortUrl && (
                          <>
                            <code className="min-w-0 truncate rounded-lg bg-background/70 px-2 py-1.5 text-xs">
                              {created.url}
                            </code>
                            <CopyButton text={created.url} label="Copy long" />
                          </>
                        )}
                        <code className="min-w-0 rounded-lg bg-background/70 px-2 py-1.5 text-center font-mono text-sm tracking-widest">
                          {created.password}
                        </code>
                        <CopyButton text={created.password} label="Copy password" />
                      </div>
                      <p className="text-[11px] text-muted">
                        Password {created.hideSensitive ? "" : "(this link SHOWS per-person costs) "}·
                        expires {fmtDate(created.expiresAt)}. It is not shown again — revoke and
                        recreate if lost.
                      </p>
                    </div>
                  )}

                  {/* ---- Creation form ---- */}
                  <div className="flex flex-col gap-3 rounded-2xl border border-foreground/12 p-3">
                    {/* Toggle row: [switch] [title]; the description sits
                        below at full width (starts under the switch, not
                        indented under the title). HeroUI's switch root
                        defaults to flex-direction: column — force the row. */}
                    <div className="flex flex-col gap-1">
                      <Switch
                        isSelected={hideSensitive}
                        onChange={setHideSensitive}
                        className="flex-row items-center gap-2.5"
                      >
                        <Switch.Control>
                          <Switch.Thumb />
                        </Switch.Control>
                        <Switch.Content>
                          <span className="text-sm font-medium">Hide sensitive information</span>
                        </Switch.Content>
                      </Switch>
                      <p className="text-xs text-muted">
                        Per-person costs, who paid and the crew list stay private
                        (recommended). Turn it off to let viewers see the full
                        money picture.
                      </p>
                    </div>

                    <div className="flex flex-col gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Link expires
                      </span>
                      <Select
                        selectedKey={expiry}
                        onSelectionChange={(key) => setExpiry(String(key))}
                        aria-label="Link expiration"
                        className="w-full sm:max-w-56"
                      >
                        <Select.Trigger>
                          <Select.Value />
                        </Select.Trigger>
                        <Select.Popover>
                          <ListBox>
                            {EXPIRY_PRESETS.map((p) => (
                              <ListBoxItem key={p.value} id={p.value} textValue={p.label}>
                                {p.label}
                              </ListBoxItem>
                            ))}
                          </ListBox>
                        </Select.Popover>
                      </Select>

                      {/* Custom date → inline HeroUI calendar (no native
                          date input, no extra popover to misalign). */}
                      {expiry === "custom" && (
                        <div className="rounded-2xl border border-foreground/12 p-2.5">
                          <div className="mb-1 flex items-center justify-between gap-2 px-1">
                            <span className="text-xs text-muted">Expiration date</span>
                            <span className="text-xs font-semibold">
                              {customDate ? fmtDay(customDate) : "Pick a date"}
                            </span>
                          </div>
                          <Calendar
                            value={toCalDate(customDate)}
                            onChange={(v) => setCustomDate(fromCalDate(v ?? null))}
                            minValue={minDateValue}
                            maxValue={maxDateValue}
                          >
                            <Calendar.Header>
                              <Calendar.NavButton slot="previous" aria-label="Previous month" />
                              <Calendar.Heading />
                              <Calendar.NavButton slot="next" aria-label="Next month" />
                            </Calendar.Header>
                            <Calendar.Grid>
                              <Calendar.GridHeader>
                                {(day: string) => <Calendar.HeaderCell>{day}</Calendar.HeaderCell>}
                              </Calendar.GridHeader>
                              <Calendar.GridBody>
                                {(date: unknown) => <Calendar.Cell date={date as never} />}
                              </Calendar.GridBody>
                            </Calendar.Grid>
                          </Calendar>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <p className="order-2 text-[11px] text-muted sm:order-1 sm:flex-1">
                        Links are shortened with TinyURL when available.
                      </p>
                      <Button
                        variant="primary"
                        onPress={createLink}
                        isDisabled={creating}
                        className="order-1 w-full sm:order-2 sm:w-auto"
                      >
                        {creating ? "Creating…" : created ? "Create another link" : "Create link"}
                      </Button>
                    </div>
                  </div>

                  {/* ---- Existing links ---- */}
                  <div className="flex flex-col gap-2">
                    <div className="text-xs font-semibold uppercase tracking-wide text-muted">
                      {loadingLinks ? "Loading links…" : `Active links (${links.length})`}
                    </div>
                    {links.map((l) => (
                      <div
                        key={l.id}
                        className="flex flex-col gap-2 rounded-xl border border-foreground/12 px-3 py-2 sm:flex-row sm:items-center"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs">{l.shortUrl || l.url}</div>
                          <div className="text-[11px] text-muted">
                            {l.expired ? (
                              <span className="text-red-500">Expired {fmtDate(l.expiresAt)}</span>
                            ) : (
                              <>expires {fmtDate(l.expiresAt)}</>
                            )}
                            {" · "}
                            {l.hideSensitive ? "sensitive hidden" : "sensitive visible"}
                            {l.lastSeen && <> · last opened {fmtDate(l.lastSeen)}</>}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 sm:justify-end">
                          <CopyButton text={l.shortUrl || l.url} label="Copy" />
                          <Button
                            variant="secondary"
                            size="sm"
                            onPress={() => revoke(l.id)}
                            className="border-red-500/30 text-red-500"
                          >
                            Revoke
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                    </>
                  )}
                </div>
              </Modal.Body>
              <Modal.Footer>
                <Button variant="ghost" onPress={modalState.close}>
                  Close
                </Button>
              </Modal.Footer>
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      </Modal>
    </>
  );
}

export default ShareModal;