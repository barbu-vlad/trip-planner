"use client";

import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useParams } from "next/navigation";
import { ShareContext, type ShareData } from "@/lib/shareContext";
import { API_BASE } from "@/lib/api";
import { fmtDate } from "@/lib/types";
import { Icon, type IconName } from "@/components/Icon";
import ThemeToggle from "@/components/ThemeToggle";

/**
 * Gate + chrome for the read-only shared trip (/share/<token>…).
 *
 * 1. Asks for the password the trip owner sent (persisted in sessionStorage
 *    per token, so page-to-page navigation and reloads don't re-ask).
 * 2. Verifies it against the public API and fetches the trip payload once.
 * 3. Renders the app-style navigation (Itinerary / Map / Costs) and provides
 *    the payload to the three shared pages through ShareContext.
 */

const TABS: { segment: string; label: string; icon: IconName }[] = [
  { segment: "", label: "Itinerary", icon: "calendar" },
  { segment: "map", label: "Map", icon: "map" },
  { segment: "costs", label: "Costs", icon: "wallet" },
];

export default function ShareGate({ children }: { children: ReactNode }) {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? "";
  const pathname = usePathname();

  const [password, setPassword] = useState("");
  const [data, setData] = useState<ShareData | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  const passKey = `share_pass_${token}`;

  // Tab switches remount this component: without this flag the password
  // form paints for a split second before the auto-unlock effect below
  // runs. Seed it from the stored password so the first paint is already
  // the "opening" state, never the gate.
  const [restoring, setRestoring] = useState(() => {
    try {
      return Boolean(token && sessionStorage.getItem(`share_pass_${token}`));
    } catch {
      return false;
    }
  });

  /** Fetch the trip payload with a scoped access token. */
  const fetchData = useCallback(
    async (tk: string, at: string): Promise<ShareData> => {
      const res = await fetch(
        `${API_BASE}/api/public/share/${encodeURIComponent(tk)}/data`,
        { headers: { Authorization: `Bearer ${at}` } }
      );
      if (!res.ok) {
        if (res.status === 404 || res.status === 410) setNotFound(true);
        throw new Error(res.status === 401 ? "Session expired — re-enter the password" : "Could not load the trip");
      }
      return res.json();
    },
    []
  );

  /** Verify the password, then load the payload. */
  const unlock = useCallback(
    async (pass: string): Promise<boolean> => {
      setBusy(true);
      setError(null);
      try {
        const vres = await fetch(
          `${API_BASE}/api/public/share/${encodeURIComponent(token)}/verify`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password: pass }),
          }
        );
        if (!vres.ok) {
          const body = await vres.json().catch(() => ({}));
          if (vres.status === 404) setNotFound(true);
          throw new Error(body?.message || body?.error || "Could not open this link");
        }
        const v = await vres.json();
        try {
          sessionStorage.setItem(passKey, pass);
        } catch {
          /* private mode */
        }
        const d = await fetchData(token, v.accessToken);
        setAccessToken(v.accessToken);
        setData(d);
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Something went wrong");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [token, passKey, fetchData]
  );

  // Auto-unlock with the stored password (navigation/reload within the tab).
  useEffect(() => {
    if (!token || data) return;
    let stored: string | null = null;
    try {
      stored = sessionStorage.getItem(passKey);
    } catch {
      /* private mode */
    }
    if (stored) {
      setRestoring(true);
      void unlock(stored).finally(() => setRestoring(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  /** Re-fetch after the access token expired (re-verify with stored password). */
  const refresh = useCallback(async () => {
    if (!data) return;
    if (accessToken) {
      try {
        setData(await fetchData(token, accessToken));
        return;
      } catch {
        /* fall through to re-verify */
      }
    }
    let stored: string | null = null;
    try {
      stored = sessionStorage.getItem(passKey);
    } catch {
      /* private mode */
    }
    if (stored) await unlock(stored);
  }, [data, accessToken, token, passKey, fetchData, unlock]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim() || busy) return;
    void unlock(password.trim());
  };

  // ---------- Link unavailable (expired / revoked) ----------
  if (notFound) {
    return (
      <GateFrame>
        <span className="flex size-14 items-center justify-center rounded-3xl bg-foreground/8 text-2xl text-muted">
          <Icon name="lock" />
        </span>
        <h1 className="font-display text-2xl font-bold">Link unavailable</h1>
        <p className="text-sm text-muted">
          This share link has expired or was revoked by the trip owner.
        </p>
      </GateFrame>
    );
  }

  // ---------- Restoring a stored session (never show the gate) ----------
  if (!data && restoring) {
    return (
      <GateFrame>
        <span className="flex size-14 animate-pulse items-center justify-center rounded-3xl bg-accent/12 text-2xl text-accent">
          <Icon name="compass" />
        </span>
        <h1 className="font-display text-2xl font-bold">Opening the trip…</h1>
        <p className="text-sm text-muted">One moment — checking your access.</p>
      </GateFrame>
    );
  }

  // ---------- Password gate ----------
  if (!data) {
    return (
      <GateFrame>
        <span className="flex size-14 items-center justify-center rounded-3xl bg-accent/12 text-2xl text-accent">
          <Icon name="key" />
        </span>
        <h1 className="font-display text-2xl font-bold">Shared trip</h1>
        <p className="text-sm text-muted">
          Enter the password you were given to open the read-only trip view.
        </p>
        <form onSubmit={submit} className="flex w-full flex-col gap-3">
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Share password"
            autoComplete="off"
            autoFocus
            className="w-full rounded-2xl border border-foreground/15 bg-background px-4 py-3 text-center font-mono tracking-widest outline-none focus:border-accent"
          />
          <button
            type="submit"
            disabled={busy || !password.trim()}
            className="rounded-2xl bg-accent px-4 py-3 text-sm font-semibold text-accent-foreground transition disabled:opacity-50"
          >
            {busy ? "Opening…" : "Open trip"}
          </button>
        </form>
        {error && (
          <p className="rounded-xl border border-red-500/30 bg-red-500/8 px-3 py-2 text-xs text-red-500">
            {error}
          </p>
        )}
      </GateFrame>
    );
  }

  // ---------- Unlocked: app-style chrome + content ----------
  const base = `/share/${token}`;
  const curPath = pathname || base;
  return (
    <ShareContext.Provider value={{ token, data, refresh: () => void refresh() }}>
      <div className="flex min-h-screen flex-col">
        <header className="glass sticky top-0 z-50 shadow-[0_1px_2px_0_rgba(0,0,0,0.12)]">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent/12 text-accent">
                  <Icon name="compass" />
                </span>
                <div className="min-w-0">
                  <div className="truncate font-display text-sm font-bold leading-tight">
                    {data.trip.title}
                  </div>
                  <div className="text-[11px] text-muted">
                    Read-only shared view
                    {data.expiresAt && <> · expires {fmtDate(data.expiresAt)}</>}
                  </div>
                </div>
              </div>
              <ThemeToggle />
            </div>
            <nav className="flex items-center gap-1.5" aria-label="Shared trip sections">
              {TABS.map((t) => {
                const href = t.segment ? `${base}/${t.segment}` : base;
                const active =
                  t.segment === ""
                    ? curPath === base || curPath === `${base}/`
                    : curPath.startsWith(`${base}/${t.segment}`);
                return (
                  <Link
                    key={t.label}
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm no-underline transition-all ${
                      active
                        ? "bg-accent font-semibold text-accent-foreground shadow-md shadow-accent/25"
                        : "bg-foreground/[0.05] text-foreground hover:bg-foreground/[0.1] dark:bg-foreground/[0.08]"
                    }`}
                  >
                    <Icon name={t.icon} /> {t.label}
                  </Link>
                );
              })}
            </nav>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
        <footer className="px-4 pb-6 text-center text-[11px] text-muted">
          Shared read-only view · nothing here can be edited.
        </footer>
      </div>
    </ShareContext.Provider>
  );
}

/** Centered card frame for the gate / unavailable states. */
function GateFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="glass flex w-full max-w-md flex-col items-center gap-5 rounded-3xl p-8 text-center">
        {children}
      </div>
    </div>
  );
}