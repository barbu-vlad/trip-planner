"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Card, Chip, Spinner } from "@heroui/react";
import { Skeleton } from "@/components/Skeleton";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";
import type { AuditEntry } from "@/lib/types";
import { Icon } from "@/components/Icon";
import Reveal from "@/components/Reveal";

const ACTION_STYLES: Record<string, { label: string; color: "success" | "warning" | "danger" | "accent" | "default" }> = {
  create: { label: "created", color: "success" },
  update: { label: "updated", color: "accent" },
  delete: { label: "deleted", color: "danger" },
  login: { label: "signed in", color: "default" },
  signup: { label: "signed up", color: "warning" },
  approve: { label: "activated", color: "success" },
  disable: { label: "disabled", color: "danger" },
  assign: { label: "assigned", color: "accent" },
};

const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * Admin-only audit trail: every recorded action, grouped by username into
 * accordions (collapsed by default), newest group/activity first.
 */
export default function AuditPage() {
  const { ready, isAdmin, user } = useAuth();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  // Group by username, newest entry first within and across groups.
  const groups = useMemo(() => {
    const map = new Map<string, AuditEntry[]>();
    for (const e of entries) {
      const key = e.username || "system";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(e);
    }
    return [...map.entries()].sort(
      (a, b) =>
        new Date(b[1][0].created_at).getTime() - new Date(a[1][0].created_at).getTime()
    );
  }, [entries]);

  if (!ready)
    return (
      <div className="flex justify-center py-20">
        <Spinner size="lg" color="accent" />
      </div>
    );

  if (!isAdmin)
    return (
      <Card className="bg-danger/10 p-6">
        <h1 className="font-display text-xl font-bold">Admin access required</h1>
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
      /* Page skeleton: heading then the log list */
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-40 rounded-xl" />
          <Skeleton className="h-3.5 w-56" />
        </div>
        <div className="glass flex flex-col gap-3.5 rounded-2xl p-4">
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
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-display text-3xl font-bold">
          Audit <span className="text-gradient">log</span>
        </h1>
        <p className="mt-1 text-sm text-muted">
          Who did what on the site, grouped by account and ordered by time.
          Tap an account to expand its history.
        </p>
      </div>

      {error && (
        <Card className="bg-danger/10 p-4">
          <p className="text-sm text-danger">{error}</p>
        </Card>
      )}

      {groups.length === 0 && !error && (
        <div className="glass flex flex-col items-center gap-3 rounded-2xl p-10 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/illustrations/empty-audit.svg"
            alt=""
            className="h-28 w-auto opacity-90"
          />
          <p className="font-semibold">Nothing recorded yet</p>
          <p className="max-w-sm text-sm text-muted">
            Every sign-in, edit and deletion lands here as it happens — check
            back after some activity.
          </p>
        </div>
      )}

      {groups.map(([username, list], gi) => (
        <Reveal key={username} delay={gi * 60}>
          <UserAccordion username={username} entries={list} />
        </Reveal>
      ))}
    </div>
  );
}

/**
 * One collapsible accordion per user, collapsed by default. The expanded
 * list is capped at 400px and scrolls; fade shadows appear at whichever
 * edges have more content.
 */
function UserAccordion({ username, entries }: { username: string; entries: AuditEntry[] }) {
  const [open, setOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrolledDown, setScrolledDown] = useState(false);
  const [scrollable, setScrollable] = useState(false);
  const [atBottom, setAtBottom] = useState(true);

  // Track scroll position to toggle the fade shadows (and whether the list
  // overflows 400px at all).
  const updateShadows = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const overflows = el.scrollHeight > el.clientHeight + 4;
    setScrollable(overflows);
    setScrolledDown(overflows && el.scrollTop > 4);
    setAtBottom(!overflows || el.scrollTop + el.clientHeight >= el.scrollHeight - 4);
  }, []);

  useEffect(() => {
    if (open) updateShadows();
  }, [open, entries, updateShadows]);

  return (
    <section className="glass overflow-hidden rounded-2xl">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left"
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="truncate font-display text-lg font-bold">@{username}</span>
          <Chip size="sm" variant="soft">
            {entries.length}
          </Chip>
        </span>
        <span className="shrink-0 text-xs text-muted">
          last {fmtWhen(entries[0].created_at)}
        </span>
        <span
          aria-hidden
          className={`flex size-7 shrink-0 items-center justify-center rounded-full text-sm text-muted transition-all duration-300 ${
            open ? "rotate-180 bg-accent/12 text-accent" : "hover:bg-foreground/8"
          }`}
        >
          <Icon name="chevronDown" />
        </span>
      </button>

      {/* Smooth height animation: grid row eases between 0fr and 1fr */}
      <div className={`acc-panel ${open ? "open" : ""}`}>
        <div className="overflow-hidden">
          <div className="relative border-t border-foreground/10">
            <div
              ref={scrollRef}
              onScroll={updateShadows}
              className="max-h-[400px] overflow-y-auto px-4"
            >
              <ul className="flex flex-col divide-y divide-foreground/6">
                {entries.map((e) => {
                  const style = ACTION_STYLES[e.action] ?? {
                    label: e.action,
                    color: "default" as const,
                  };
                  return (
                    <li
                      key={e.id}
                      className="flex flex-wrap items-center gap-2 py-2 text-sm"
                    >
                      <Chip size="sm" color={style.color} variant="soft">
                        {style.label}
                      </Chip>
                      <span className="min-w-0 flex-1 text-foreground/90">
                        {e.summary || `${e.action} ${e.entity ?? ""}`}
                      </span>
                      {e.entity && (
                        <code className="text-xs text-muted">
                          {e.entity}
                          {e.entity_id ? ` #${e.entity_id}` : ""}
                        </code>
                      )}
                      <span className="font-mono text-xs tabular-nums text-muted">
                        {fmtWhen(e.created_at)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
            {/* Scroll shadows: top fade once scrolled, bottom fade while
                there is more below. */}
            <div
              aria-hidden
              className={`scroll-fade-top ${scrolledDown ? "opacity-100" : "opacity-0"}`}
            />
            <div
              aria-hidden
              className={`scroll-fade-bottom ${
                scrollable && !atBottom ? "opacity-100" : "opacity-0"
              }`}
            />
          </div>
        </div>
      </div>
    </section>
  );
}