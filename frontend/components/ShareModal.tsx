"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Modal, toast, useOverlayState } from "@heroui/react";
import { api, ApiError } from "@/lib/api";
import { Icon } from "@/components/Icon";

/**
 * Share-link management for one trip: create read-only public links
 * (password-protected, optional expiry, optional TinyURL shortening) and
 * revoke existing ones. Non-users open the link at /share/<token>, enter the
 * password and get a read-only view of the trip.
 *
 * "Hide people & settlements" is ON by default: per-person costs, payers and
 * the crew list are then stripped server-side before anything is sent.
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

const EXPIRY_PRESETS: { value: string; label: string }[] = [
  { value: "7", label: "7 days" },
  { value: "1", label: "1 day" },
  { value: "30", label: "30 days" },
  { value: "custom", label: "Custom date…" },
  { value: "never", label: "No expiration" },
];

const fmtDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : "never";

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          window.setTimeout(() => setDone(false), 1500);
        } catch {
          /* clipboard blocked — the text stays selectable */
        }
      }}
      className="shrink-0 rounded-full border border-foreground/15 px-2.5 py-1 text-[11px] font-semibold text-muted transition hover:bg-foreground/8 hover:text-foreground"
    >
      {done ? "Copied" : label}
    </button>
  );
}

export function ShareModal({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false);
  const modalState = useOverlayState({ isOpen: open, onOpenChange: setOpen });

  const [links, setLinks] = useState<ShareLinkInfo[]>([]);
  const [loadingLinks, setLoadingLinks] = useState(false);
  // Creation form
  const [hideSensitive, setHideSensitive] = useState(true);
  const [expiry, setExpiry] = useState("7");
  const [customDate, setCustomDate] = useState("");
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreatedLink | null>(null);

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

  useEffect(() => {
    if (open) {
      setCreated(null);
      loadLinks();
    }
  }, [open, loadLinks]);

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
      expiresAt = new Date(customDate + "T23:59:59").toISOString();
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

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        onPress={() => modalState.open()}
        aria-label="Share this trip"
      >
        <Icon name="compass" className="mr-1.5" /> Share
      </Button>

      <Modal state={modalState}>
        <Modal.Backdrop>
          <Modal.Container size="lg">
            <Modal.Dialog>
              <Modal.Header>
                <Modal.Heading>Share this trip</Modal.Heading>
              </Modal.Header>
              <Modal.Body>
                <div className="flex flex-col gap-4">
                  <p className="text-xs text-muted">
                    Share links open a <strong>read-only</strong> view of the trip for people
                    without an account. Each link has its own password — send it separately
                    from the link.
                  </p>

                  {/* ---- Freshly created link ---- */}
                  {created && (
                    <div className="flex flex-col gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/8 p-3">
                      <div className="text-xs font-semibold text-emerald-600">
                        Link ready — copy it now
                      </div>
                      <div className="flex items-center gap-2">
                        <code className="min-w-0 flex-1 truncate rounded-lg bg-background/70 px-2 py-1.5 text-xs">
                          {created.shortUrl || created.url}
                        </code>
                        <CopyButton text={created.shortUrl || created.url} label="Copy link" />
                      </div>
                      {created.shortUrl && (
                        <div className="flex items-center gap-2">
                          <code className="min-w-0 flex-1 truncate rounded-lg bg-background/70 px-2 py-1.5 text-xs">
                            {created.url}
                          </code>
                          <CopyButton text={created.url} label="Copy long" />
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <code className="min-w-0 flex-1 rounded-lg bg-background/70 px-2 py-1.5 text-center font-mono text-sm tracking-widest">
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
                    <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                      <input
                        type="checkbox"
                        checked={hideSensitive}
                        onChange={(e) => setHideSensitive(e.target.checked)}
                        className="mt-0.5 size-4 accent-[var(--color-accent)]"
                      />
                      <span>
                        <span className="font-medium">Hide people &amp; settlements</span>
                        <span className="block text-xs text-muted">
                          Per-person costs, who paid and the crew list stay private
                          (recommended). Uncheck to let viewers see the full money picture.
                        </span>
                      </span>
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm">Expires:</span>
                      <select
                        value={expiry}
                        onChange={(e) => setExpiry(e.target.value)}
                        aria-label="Link expiration"
                        className="rounded-xl border border-foreground/15 bg-background px-2.5 py-1.5 text-sm outline-none"
                      >
                        {EXPIRY_PRESETS.map((p) => (
                          <option key={p.value} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                      {expiry === "custom" && (
                        <input
                          type="date"
                          value={customDate}
                          min={new Date().toISOString().slice(0, 10)}
                          onChange={(e) => setCustomDate(e.target.value)}
                          aria-label="Custom expiration date"
                          className="rounded-xl border border-foreground/15 bg-background px-2.5 py-1.5 text-sm outline-none"
                        />
                      )}
                    </div>
                    <Button variant="primary" onPress={createLink} isDisabled={creating}>
                      {creating ? "Creating…" : created ? "Create another link" : "Create link"}
                    </Button>
                    <p className="text-[11px] text-muted">
                      Links are shortened with TinyURL when available.
                    </p>
                  </div>

                  {/* ---- Existing links ---- */}
                  <div className="flex flex-col gap-2">
                    <div className="text-xs font-semibold uppercase tracking-wide text-muted">
                      {loadingLinks ? "Loading links…" : `Active links (${links.length})`}
                    </div>
                    {links.map((l) => (
                      <div
                        key={l.id}
                        className="flex items-center gap-2 rounded-xl border border-foreground/12 px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs">
                            {l.shortUrl || l.url}
                          </div>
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
                        <CopyButton text={l.shortUrl || l.url} label="Copy" />
                        <button
                          type="button"
                          onClick={() => revoke(l.id)}
                          className="shrink-0 rounded-full border border-red-500/30 px-2.5 py-1 text-[11px] font-semibold text-red-500 transition hover:bg-red-500/10"
                        >
                          Revoke
                        </button>
                      </div>
                    ))}
                  </div>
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