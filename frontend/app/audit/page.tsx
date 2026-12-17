"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Card, Chip, Spinner } from "@heroui/react";
import { Skeleton } from "@/components/Skeleton";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";
import type { AuditEntry } from "@/lib/types";
import { Icon } from "@/components/Icon";

const ACTION_STYLES: Record<
  string,
  {
    label: string;
    color: "success" | "warning" | "danger" | "accent" | "default";
    bucket: "content" | "auth" | "accounts";
  }
> = {
  create: { label: "created", color: "success", bucket: "content" },
  update: { label: "updated", color: "accent", bucket: "content" },
  delete: { label: "deleted", color: "danger", bucket: "content" },
  login: { label: "signed in", color: "default", bucket: "auth" },
  login_failed: { label: "failed login", color: "danger", bucket: "auth" },
  signup: { label: "signed up", color: "warning", bucket: "accounts" },
  approve: { label: "activated", color: "success", bucket: "accounts" },
  disable: { label: "disabled", color: "danger", bucket: "accounts" },
  assign: { label: "assigned", color: "accent", bucket: "accounts" },
  profile_update: { label: "profile", color: "accent", bucket: "accounts" },
};

type FilterBucket = "all" | "content" | "auth" | "accounts";

const FILTER_OPTIONS: { key: FilterBucket; label: string }[] = [
  { key: "all", label: "All activity" },
  { key: "content", label: "Trip edits" },
  { key: "accounts", label: "Accounts & roles" },
  { key: "auth", label: "Sign-ins" },
];

const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

export default function AuditPage() {
  const { ready, isAdmin, user } = useAuth();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [bucket, setBucket] = useState<FilterBucket>("all");

  const load = useCallback(async () => {
    try {
      setError(null);
      setEntries(await api.list<AuditEntry>("/admin/audit?limit=1000"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load audit log");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin && ready) load();
  }, [isAdmin, ready, load]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (bucket !== "all") {
        const b = ACTION_STYLES[e.action]?.bucket ?? "content";
        if (b !== bucket) return false;
      }
      if (!q) return true;
      const hay = [
        e.username,
        e.action,
        e.entity,
        e.entity_id,
        e.summary,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [entries, bucket, query]);

  const groups = useMemo(() => {
    const map = new Map<string, AuditEntry[]>();
    for (const e of filteredEntries) {
      const key = e.username || "system";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(e);
    }
    return [...map.entries()].sort(
      (a, b) =>
        new Date(b[1][0].created_at).getTime() - new Date(a[1][0].created_at).getTime()
    );
  }, [filteredEntries]);

  if (!ready)
    return (
      <div className="flex justify-center py-20">
        <Spinner size="lg" color="accent" />
      </div>
    );

  if (!isAdmin)
    return (
      <Card className="bg-danger/10 p-6">
        <h1 className="font-display text-2xl">Admin access required</h1>
        <p className="mt-1 text-sm text-muted">
          {user
            ? `Signed in as ${user.fullName}, but the audit log is for admins only.`
            : "Sign in at the admin page to view the audit log."}{" "}
          <Link href="/admin" className="text-accent underline-offset-2 hover:underline">
            Go to /admin
          </Link>
        </p>
      </Card>
    );

  if (loading)
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-40 rounded-xl" />
          <Skeleton className="h-3.5 w-56" />
        </div>
        <div className="flex flex-col gap-3.5 rounded-2xl border border-border bg-surface p-4">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex items-center gap-2">
              <Skeleton className="h-5 w-20 rounded-full" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-3.5 w-16" />
            </div>
          ))}
        </div>
      </div>
    );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 border-b border-border/75 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">
            Security &amp; Activity Trail
          </p>
          <h1 className="font-display text-3xl sm:text-4xl">
            Audit <span className="text-gradient italic">Log</span>
          </h1>
          <p className="mt-1 text-sm text-muted">
            {filteredEntries.length} recorded {filteredEntries.length === 1 ? "event" : "events"} across{" "}
            {groups.length} {groups.length === 1 ? "account" : "accounts"}.
          </p>
        </div>

        {/* Search + Filter Controls */}
        <div className="flex flex-col gap-2 sm:items-end">
          <div className="flex min-h-9.5 w-full items-center gap-2 rounded-xl border border-border bg-surface px-3 py-1.5 sm:w-68">
            <Icon name="search" className="shrink-0 text-xs text-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search user, entity or action…"
              aria-label="Search audit log"
              className="w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery("")}
                className="text-xs text-muted hover:text-foreground"
              >
                ×
              </button>
            )}
          </div>
          <div role="group" aria-label="Filter by event category" className="flex flex-wrap gap-1.5">
            {FILTER_OPTIONS.map((f) => {
              const active = bucket === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setBucket(f.key)}
                  className={`min-h-8.5 cursor-pointer rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "bg-accent text-accent-foreground shadow-2xs"
                      : "border border-border/75 bg-surface text-muted hover:text-foreground"
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {error && (
        <Card className="bg-danger/10 p-4">
          <p className="text-sm text-danger">{error}</p>
        </Card>
      )}

      {groups.length === 0 && !error && (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-surface p-10 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/illustrations/empty-audit.svg"
            alt=""
            className="h-28 w-auto opacity-90"
          />
          <p className="font-display text-xl">
            {entries.length === 0 ? "Nothing recorded yet" : "No matching audit events"}
          </p>
          <p className="max-w-sm text-sm text-muted">
            {entries.length === 0
              ? "Every sign-in, edit and deletion lands here as it happens."
              : "Try clearing the search query or switching back to All activity."}
          </p>
        </div>
      )}

      {groups.map(([username, list], gi) => (
        <UserAccordion
          key={username}
          username={username}
          entries={list}
          defaultOpen={gi === 0}
        />
      ))}
    </div>
  );
}

function UserAccordion({
  username,
  entries,
  defaultOpen = false,
}: {
  username: string;
  entries: AuditEntry[];
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className="overflow-hidden rounded-2xl border border-border/80 bg-surface shadow-2xs">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-13 w-full cursor-pointer items-center gap-3 px-4 py-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent/12 font-mono text-xs font-bold text-accent">
          {username.slice(0, 1).toUpperCase()}
        </span>
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="truncate font-mono text-sm font-bold text-foreground">
            @{username}
          </span>
          <Chip size="sm" variant="soft">
            {entries.length}
          </Chip>
        </span>
        <span className="shrink-0 font-mono text-xs text-muted">
          latest {fmtWhen(entries[0].created_at)}
        </span>
        <span
          aria-hidden
          className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs text-muted transition-all duration-300 ${
            open ? "rotate-180 bg-accent/12 text-accent" : "hover:bg-foreground/8"
          }`}
        >
          <Icon name="chevronDown" />
        </span>
      </button>

      <div className={`acc-panel ${open ? "open" : ""}`}>
        <div className="overflow-hidden">
          <div className="border-t border-border/75 px-4">
            <ul className="flex flex-col divide-y divide-border/60">
              {entries.map((e) => {
                const style = ACTION_STYLES[e.action] ?? {
                  label: e.action,
                  color: "default" as const,
                };
                return (
                  <li
                    key={e.id}
                    className="flex flex-col gap-1.5 py-3 text-sm sm:flex-row sm:items-center sm:gap-3"
                  >
                    {/* Top row on mobile (left badges on desktop) */}
                    <div className="flex items-center justify-between gap-2 sm:shrink-0">
                      <div className="flex items-center gap-2">
                        <Chip size="sm" color={style.color} variant="soft">
                          {style.label}
                        </Chip>
                        {e.entity && (
                          <code className="rounded-md bg-surface-secondary px-1.5 py-0.5 font-mono text-[11px] text-muted sm:hidden">
                            {e.entity}
                            {e.entity_id ? ` #${e.entity_id}` : ""}
                          </code>
                        )}
                      </div>
                      <span className="font-mono text-xs tabular-nums text-muted sm:hidden">
                        {fmtWhen(e.created_at)}
                      </span>
                    </div>

                    {/* Full-width readable summary (never squeezed into a narrow column!) */}
                    <span className="min-w-0 flex-1 leading-snug text-foreground/92">
                      {e.summary || `${e.action} ${e.entity ?? ""}`}
                    </span>

                    {/* Right metadata on desktop */}
                    <div className="hidden shrink-0 items-center gap-3 sm:flex">
                      {e.entity && (
                        <code className="rounded-md bg-surface-secondary px-2 py-0.5 font-mono text-xs text-muted">
                          {e.entity}
                          {e.entity_id ? ` #${e.entity_id}` : ""}
                        </code>
                      )}
                      <span className="w-28 text-right font-mono text-xs tabular-nums text-muted">
                        {fmtWhen(e.created_at)}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
