"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useParams } from "next/navigation";
import { API_BASE } from "@/lib/api";
import { fmtDate, money } from "@/lib/types";
import { Icon } from "@/components/Icon";

/**
 * Public, read-only trip view behind a share link (/share/<token>).
 *
 * Flow: enter the password the trip owner sent → the backend verifies it and
 * hands out a short-lived scoped access token → all trip data is fetched with
 * that token. When the link hides sensitive data the server has already
 * stripped per-person costs, payers, "updated by" names and the crew list,
 * so this page simply never sees them.
 */

interface ShareTrip {
  slug: string;
  title: string;
  subtitle?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  currency?: string | null;
  transport?: string | null;
  assigned_users?: { fullName: string; avatarUrl: string | null; role?: string }[];
}

interface Item {
  id: number;
  title?: string | null;
  name?: string | null;
  description?: string | null;
  notes?: string | null;
  image_url?: string | null;
  cost_ron?: number | string | null;
  cost_original?: number | string | null;
  cost_currency?: string | null;
  plan_status?: string | null;
  category?: string | null;
  activity_date?: string | null;
  transport_date?: string | null;
  check_in?: string | null;
  check_out?: string | null;
  nights?: number | null;
  flight_date?: string | null;
  code?: string | null;
  airline?: string | null;
  route?: string | null;
  booking_url?: string | null;
  location?: string | null;
  assignments?: { fullName: string; cost_ron: number | string }[];
  payers?: { fullName: string; paid_ron: number | string }[];
}

interface ShareData {
  hideSensitive: boolean;
  expiresAt: string | null;
  trip: ShareTrip;
  accommodations: Item[];
  flights: Item[];
  activities: Item[];
  transports: Item[];
}

const num = (v: unknown) => Number(v || 0);

function StatusChip({ status }: { status?: string | null }) {
  if (status !== "draft" && status !== "confirmed") return null;
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
        status === "draft" ? "bg-amber-500/15 text-amber-600" : "bg-emerald-500/15 text-emerald-600"
      }`}
    >
      {status}
    </span>
  );
}

function ItemCard({
  icon,
  label,
  title,
  when,
  body,
  cost,
  status,
  people,
}: {
  icon: ReactNode;
  label: string;
  title: string;
  when?: string | null;
  body?: ReactNode;
  cost?: string | null;
  status?: string | null;
  people?: ReactNode;
}) {
  return (
    <div className="glass flex flex-col gap-1.5 rounded-2xl p-4">
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
        {icon} {label}
        <span className="ml-auto flex items-center gap-1.5">
          <StatusChip status={status} />
        </span>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-display text-base font-semibold leading-snug">{title}</span>
        {cost && <span className="shrink-0 text-sm font-bold">{cost}</span>}
      </div>
      {when && <span className="text-xs text-muted">{when}</span>}
      {body}
      {people}
    </div>
  );
}

export default function SharePage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? "";

  const [password, setPassword] = useState("");
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [data, setData] = useState<ShareData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  const load = useCallback(
    async (tk: string, pass: string) => {
      setBusy(true);
      setError(null);
      try {
        const vres = await fetch(`${API_BASE}/api/public/share/${encodeURIComponent(tk)}/verify`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: pass }),
        });
        if (!vres.ok) {
          const body = await vres.json().catch(() => ({}));
          if (vres.status === 404) setNotFound(true);
          throw new Error(body?.message || body?.error || "Could not open this link");
        }
        const v = await vres.json();
        const dres = await fetch(`${API_BASE}/api/public/share/${encodeURIComponent(tk)}/data`, {
          headers: { Authorization: `Bearer ${v.accessToken}` },
        });
        if (!dres.ok) {
          const body = await dres.json().catch(() => ({}));
          if (dres.status === 404 || dres.status === 410) setNotFound(true);
          throw new Error(body?.message || body?.error || "Could not load the trip");
        }
        setData(await dres.json());
        setAccessToken(v.accessToken);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Something went wrong");
      } finally {
        setBusy(false);
      }
    },
    []
  );

  // Auto-retry the data fetch if the scoped token expires while the page
  // stays open (it lives at most 24h, links may expire sooner).
  useEffect(() => {
    if (accessToken && data && data.expiresAt && new Date(data.expiresAt).getTime() < Date.now())
      setNotFound(true);
  }, [accessToken, data]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim() || busy) return;
    load(token, password.trim());
  };

  const cur = data?.trip.currency || "RON";
  const hide = data?.hideSensitive ?? true;

  // ---------- Password gate ----------
  if (!data) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-5 px-4 py-20 text-center">
        <span className="flex size-14 items-center justify-center rounded-3xl bg-accent/12 text-2xl text-accent">
          <Icon name="key" />
        </span>
        {notFound ? (
          <>
            <h1 className="font-display text-2xl font-bold">Link unavailable</h1>
            <p className="text-sm text-muted">
              This share link has expired or was revoked by the trip owner.
            </p>
          </>
        ) : (
          <>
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
          </>
        )}
      </div>
    );
  }

  // ---------- Read-only trip view ----------
  const { trip, accommodations, flights, activities, transports } = data;
  const total =
    [...accommodations, ...flights, ...activities, ...transports].reduce(
      (s, x) => s + num(x.cost_ron),
      0
    );

  // Settlement (only when the owner allows sensitive data): what each person
  // paid vs. what they bear (direct assignments + an even share of the
  // unassigned pool across the crew).
  const crew = trip.assigned_users ?? [];
  let settlement: { name: string; paid: number; bears: number }[] | null = null;
  if (!hide && crew.length) {
    const paid = new Map<string, number>();
    const bears = new Map<string, number>();
    let unassigned = 0;
    for (const item of [...accommodations, ...flights, ...activities, ...transports]) {
      const c = num(item.cost_ron);
      if (item.payers?.length)
        for (const p of item.payers) paid.set(p.fullName, (paid.get(p.fullName) || 0) + num(p.paid_ron));
      if (item.assignments?.length)
        for (const a of item.assignments) bears.set(a.fullName, (bears.get(a.fullName) || 0) + num(a.cost_ron));
      else unassigned += c;
    }
    const share = crew.length ? unassigned / crew.length : 0;
    settlement = crew.map((u) => ({
      name: u.fullName,
      paid: paid.get(u.fullName) || 0,
      bears: (bears.get(u.fullName) || 0) + share,
    }));
  }

  const dateRange =
    trip.start_date && trip.end_date
      ? `${fmtDate(trip.start_date)} → ${fmtDate(trip.end_date)}`
      : trip.start_date
        ? `from ${fmtDate(trip.start_date)}`
        : "";

  const peopleLine = (item: Item) => {
    if (hide || (!item.assignments?.length && !item.payers?.length)) return null;
    const bits: string[] = [];
    if (item.assignments?.length)
      bits.push("for " + item.assignments.map((a) => `${a.fullName} (${money(a.cost_ron, cur)})`).join(" · "));
    if (item.payers?.length)
      bits.push("paid by " + item.payers.map((p) => `${p.fullName} (${money(p.paid_ron, cur)})`).join(" · "));
    return (
      <div className="flex items-center gap-1.5 text-[11px] text-muted">
        <Icon name="users" /> {bits.join(" · ")}
      </div>
    );
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8">
      {/* Hero */}
      <header className="flex flex-col gap-2">
        <span className="w-fit rounded-full bg-accent/12 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-accent">
          Read-only shared view
        </span>
        <h1 className="font-display text-3xl font-bold leading-tight sm:text-4xl">{trip.title}</h1>
        {trip.subtitle && <p className="text-muted">{trip.subtitle}</p>}
        <p className="text-sm text-muted">
          {dateRange}
          {data.expiresAt && <> · link expires {fmtDate(data.expiresAt)}</>}
        </p>
      </header>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { label: "Stays", value: accommodations.length },
          { label: "Flights", value: flights.length },
          { label: "Activities", value: activities.length },
          { label: "Transports", value: transports.length },
          { label: "Total", value: money(total, cur) },
        ].map((s) => (
          <div key={s.label} className="glass rounded-2xl p-3 text-center">
            <div className="font-display text-lg font-bold">{s.value}</div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">
              {s.label}
            </div>
          </div>
        ))}
      </div>

      {/* Items by section */}
      {(
        [
          {
            title: "Stays",
            icon: <Icon name="bed" />,
            items: accommodations.map((a) => ({
              key: `acc-${a.id}`,
              icon: <Icon name="bed" />,
              label: "stay",
              title: a.name || "Stay",
              when: a.check_in && a.check_out ? `${fmtDate(a.check_in)} → ${fmtDate(a.check_out)}` : null,
              body: a.location ? <span className="text-xs text-muted">{a.location}</span> : null,
              cost: money(a.cost_ron, cur),
              status: a.plan_status,
              item: a,
            })),
          },
          {
            title: "Flights",
            icon: <Icon name="plane" />,
            items: flights.map((f) => ({
              key: `flt-${f.id}`,
              icon: <Icon name="plane" />,
              label: "flight",
              title: [f.airline, f.code].filter(Boolean).join(" ") || "Flight",
              when: f.flight_date ? fmtDate(f.flight_date) : null,
              body: f.route ? <span className="text-xs text-muted">{f.route}</span> : null,
              cost: money(f.cost_ron, cur),
              status: f.plan_status,
              item: f,
            })),
          },
          {
            title: "Activities & extras",
            icon: <Icon name="pin" />,
            items: activities.map((a) => ({
              key: `act-${a.id}`,
              icon: <Icon name="pin" />,
              label: a.category || "activity",
              title: a.title || "Activity",
              when: a.activity_date ? fmtDate(a.activity_date) : null,
              body: a.description ? (
                <p className="text-xs leading-relaxed text-muted">{a.description}</p>
              ) : null,
              cost: num(a.cost_ron) > 0 ? money(a.cost_ron, cur) : null,
              status: a.plan_status,
              item: a,
            })),
          },
          {
            title: "Transports",
            icon: <Icon name="car" />,
            items: transports.map((t) => ({
              key: `trn-${t.id}`,
              icon: <Icon name="car" />,
              label: t.category || "transport",
              title: t.title || "Transport",
              when: t.transport_date ? fmtDate(t.transport_date) : null,
              body: t.description ? (
                <p className="text-xs leading-relaxed text-muted">{t.description}</p>
              ) : null,
              cost: money(t.cost_ron, cur),
              status: t.plan_status,
              item: t,
            })),
          },
        ] as const
      ).map(
        (section) =>
          section.items.length > 0 && (
            <section key={section.title} className="flex flex-col gap-2">
              <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-muted">
                {section.icon} {section.title}
              </h2>
              <div className="flex flex-col gap-2">
                {section.items.map((it) => (
                  <ItemCard
                    key={it.key}
                    icon={it.icon}
                    label={it.label}
                    title={it.title}
                    when={it.when}
                    body={it.body}
                    cost={it.cost}
                    status={it.status}
                    people={peopleLine(it.item)}
                  />
                ))}
              </div>
            </section>
          )
      )}

      {/* Settlement — only when the owner allowed sensitive data */}
      {settlement && settlement.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-muted">
            <Icon name="euro" /> Settlement
          </h2>
          <div className="glass flex flex-col gap-2 rounded-2xl p-4">
            {settlement.map((s) => {
              const net = s.paid - s.bears;
              return (
                <div key={s.name} className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-medium">{s.name}</span>
                  <span className="text-xs text-muted">
                    paid {money(s.paid, cur)} · bears {money(s.bears, cur)} ·{" "}
                    <span className={net >= 0 ? "text-emerald-600" : "text-amber-600"}>
                      {net >= 0 ? "gets back" : "owes"} {money(Math.abs(net), cur)}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <footer className="pt-4 text-center text-[11px] text-muted">
        Shared read-only view · you cannot edit anything here.
      </footer>
    </div>
  );
}