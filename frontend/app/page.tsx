"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@heroui/react";
import { Skeleton } from "@/components/Skeleton";
import { useTrip } from "@/lib/trip";
import { useAuth } from "@/lib/auth";
import { tripDateLabel } from "@/lib/types";
import { api } from "@/lib/api";
import Reveal from "@/components/Reveal";
import TripLogo from "@/components/TripLogo";
import AssetImage from "@/components/AssetImage";
import { Icon } from "@/components/Icon";
import { TRIP_ICONS } from "@/lib/icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

/** Confirmed/total item counts per trip, for the cover-card progress bar. */
type TripProgress = { done: number; total: number };

export default function LandingPage() {
  const { trips, loading, error } = useTrip();
  const { user } = useAuth();

  // Progress on the cover cards: one batched fetch per trip (all four
  // collections at once). Failure just hides that trip's bar.
  const [progress, setProgress] = useState<Record<number, TripProgress>>({});
  useEffect(() => {
    if (!user || trips.length === 0) return;
    let cancelled = false;
    void (async () => {
      const entries = await Promise.all(
        trips.map(async (t) => {
          try {
            const lists = await Promise.all([
              api.list<{ plan_status?: string | null }>(`/trips/${t.slug}/accommodations`),
              api.list<{ plan_status?: string | null }>(`/trips/${t.slug}/flights`),
              api.list<{ plan_status?: string | null }>(`/trips/${t.slug}/transports`),
              api.list<{ plan_status?: string | null }>(`/trips/${t.slug}/activities`),
            ]);
            const all = lists.flat();
            return [
              t.id,
              { done: all.filter((x) => x.plan_status !== "draft").length, total: all.length },
            ] as const;
          } catch {
            return [t.id, null] as const;
          }
        })
      );
      if (cancelled) return;
      setProgress(
        Object.fromEntries(
          entries.filter((e): e is readonly [number, TripProgress] => e[1] !== null)
        )
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [user, trips]);

  return (
    <div className="flex flex-col gap-16">
      {/* ---------- Hero ----------
          Unauthenticated: editorial split hero over the topographic backdrop.
          Signed in: compact header above the trip shelf. */}
      {user ? (
        <Reveal>
          <section className="flex flex-col items-center gap-5 pt-10 text-center sm:pt-16">
            <span className="glass inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-accent">
              <Icon name="compass" /> Trip Planner
            </span>
            <h1 className="max-w-3xl font-display text-4xl font-bold leading-tight sm:text-6xl">
              Plan trips together,{" "}
              <span className="text-gradient">keep every detail in one place</span>
            </h1>
            <p className="max-w-xl text-base text-muted sm:text-lg">
              Day-by-day itineraries, live flight status, the map and shared
              costs — pick a trip below to dive in.
            </p>
          </section>
        </Reveal>
      ) : (
        <Reveal>
          <section className="bg-topography relative overflow-hidden rounded-3xl border border-border/60 px-6 py-14 sm:px-12 sm:py-20">
            {/* Soft canvas wash so the topography stays subtle. */}
            <span
              aria-hidden
              className="absolute inset-0"
              style={{
                background:
                  "linear-gradient(150deg, color-mix(in oklab, var(--background) 30%, transparent), color-mix(in oklab, var(--accent) 10%, transparent))",
              }}
            />
            <div className="relative grid items-center gap-10 lg:grid-cols-2">
              <div className="flex flex-col items-start gap-5">
                <span className="glass inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-accent">
                  <Icon name="compass" /> Trip Planner
                </span>
                <h1 className="font-display text-4xl font-bold leading-tight sm:text-6xl">
                  Every journey,{" "}
                  <span className="text-gradient">mapped to the last detail</span>
                </h1>
                <p className="max-w-xl text-base text-muted sm:text-lg">
                  Shared itineraries, live flight status, route-optimised driving
                  legs and a ledger that settles itself — built for travelling
                  together.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    onPress={() =>
                      window.dispatchEvent(
                        new CustomEvent("open-login", { detail: { view: "signin" } })
                      )
                    }
                  >
                    <Icon name="key" className="mr-1.5" /> Sign in
                  </Button>
                  <Button
                    variant="secondary"
                    onPress={() =>
                      window.dispatchEvent(
                        new CustomEvent("open-login", { detail: { view: "signup" } })
                      )
                    }
                  >
                    Create account
                  </Button>
                </div>
              </div>
              <div className="hidden justify-center lg:flex">
                <span className="glass flex size-56 items-center justify-center rounded-[2rem] text-accent shadow-[var(--surface-shadow)]">
                  <FontAwesomeIcon icon={TRIP_ICONS.brand} className="text-8xl" />
                </span>
              </div>
            </div>
          </section>
        </Reveal>
      )}

      {/* ---------- Feature bento (unauthenticated landing) ----------
          Asymmetric 4-card grid: OSRM Routing · Group Ledger · Boarding
          Passes · AI Map Co-Pilot. */}
      {!user && (
        <Reveal>
          <section className="grid gap-4 lg:grid-cols-6">
            {(
              [
                {
                  icon: TRIP_ICONS.route,
                  tint: "var(--cat-drive)",
                  title: "OSRM routing",
                  text: "Every stop routed along real roads — total distance and drive time computed automatically, one tap into Google, Apple or Waze.",
                  span: "lg:col-span-4",
                },
                {
                  icon: TRIP_ICONS.costs,
                  tint: "var(--cat-budget)",
                  title: "Group ledger",
                  text: "Who paid, who owes — with suggested transfers that settle the trip in a handful of payments.",
                  span: "lg:col-span-2",
                },
                {
                  icon: TRIP_ICONS.flight,
                  tint: "var(--cat-flight)",
                  title: "Boarding passes",
                  text: "Flights live as tickets: gates, terminals, baggage, live delays — and booking refs one tap away.",
                  span: "lg:col-span-2",
                },
                {
                  icon: TRIP_ICONS.copilot,
                  tint: "var(--cat-activity)",
                  title: "AI map co-pilot",
                  text: "Ask about a spot on the map and the assistant finds nearby places, drafts the activity and files it on the right day.",
                  span: "lg:col-span-4",
                },
              ] as const
            ).map((f, i) => (
              <Reveal key={f.title} delay={i * 70} className={`${f.span} h-full`}>
                <div className="glass card-lift flex h-full flex-col gap-2.5 rounded-2xl p-6">
                  <span
                    className="flex size-11 items-center justify-center rounded-xl text-lg"
                    style={{
                      backgroundColor: `color-mix(in oklab, ${f.tint} 13%, transparent)`,
                      color: f.tint,
                    }}
                  >
                    <FontAwesomeIcon icon={f.icon} />
                  </span>
                  <span className="font-display text-xl font-bold">{f.title}</span>
                  <span className="text-sm text-muted">{f.text}</span>
                </div>
              </Reveal>
            ))}
          </section>
        </Reveal>
      )}

      {/* ---------- Trips ---------- */}
      <section id="trips" className="flex flex-col gap-5 scroll-mt-24">
        <div className="flex items-end justify-between gap-2">
          <h2 className="font-display text-2xl font-bold sm:text-3xl">
            Trips <span className="text-gradient">ready to explore</span>
          </h2>
          {!loading && trips.length > 0 && (
            <span className="text-sm text-muted">
              {trips.length} trip{trips.length === 1 ? "" : "s"}
            </span>
          )}
        </div>

        {loading && (
          /* Trip-list skeleton: two placeholder cover cards */
          <div className="grid gap-4 sm:grid-cols-2">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="aspect-[16/10] w-full rounded-2xl" />
            ))}
          </div>
        )}

        {!loading && !user && (
          <div className="glass flex flex-col items-center gap-3 rounded-2xl p-10 text-center">
            <span className="text-3xl">
              <Icon name="lock" />
            </span>
            <p className="font-semibold">Trips are private</p>
            <p className="max-w-md text-sm text-muted">
              Create your passkey account first — an admin will activate it and
              assign you to a trip. Already have an account? Sign in instead.
            </p>
            <div className="mt-2 flex flex-col items-center gap-2 sm:flex-row">
              <Button
                variant="primary"
                onPress={() =>
                  window.dispatchEvent(
                    new CustomEvent("open-login", { detail: { view: "signup" } })
                  )
                }
              >
                <Icon name="key" className="mr-1.5" /> Create account
              </Button>
              <Button
                variant="secondary"
                onPress={() =>
                  window.dispatchEvent(
                    new CustomEvent("open-login", { detail: { view: "signin" } })
                  )
                }
              >
                Sign in
              </Button>
            </div>
          </div>
        )}

        {!loading && !error && user && trips.length === 0 && (
          <div className="glass flex flex-col items-center gap-2 rounded-2xl p-10 text-center">
            <span className="text-3xl">🗺️</span>
            <p className="font-semibold">No trips assigned to you yet</p>
            <p className="text-sm text-muted">
              Ask an admin to activate your account and assign you to a trip.
            </p>
          </div>
        )}

        {!loading && error && (
          <div className="glass rounded-2xl bg-danger/10 p-4">
            <p className="text-sm text-danger">Could not reach the API: {error}</p>
          </div>
        )}

        {!loading && !error && trips.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2">
            {trips.map((t, i) => {
              const days =
                t.start_date && t.end_date
                  ? Math.round(
                      (new Date(t.end_date + "T00:00:00").getTime() -
                        new Date(t.start_date + "T00:00:00").getTime()) /
                        86_400_000
                    ) + 1
                  : null;
              const p = progress[t.id];
              return (
                <Reveal key={t.id} delay={i * 80} className="h-full">
                  {/* 16:10 editorial cover card: topographic canvas + trip
                      logo, dark scrim, glass date badge, serif title, avatar
                      stack and a confirmed-items progress bar. */}
                  <Link
                    href={`/${t.slug}`}
                    className="group relative block aspect-[16/10] w-full overflow-hidden rounded-2xl border border-border/70 no-underline shadow-sm transition-shadow hover:shadow-md"
                  >
                    {/* Cover canvas */}
                    <span aria-hidden className="bg-topography absolute inset-0" />
                    <span
                      aria-hidden
                      className="absolute inset-0"
                      style={{
                        background:
                          "linear-gradient(155deg, color-mix(in oklab, var(--accent) 24%, transparent), transparent 60%)",
                      }}
                    />
                    <span className="absolute inset-0 flex items-center justify-center opacity-90">
                      <TripLogo
                        logoUrl={t.logo_url}
                        flag={t.flag}
                        className="text-7xl transition-transform duration-500 ease-out group-hover:scale-110"
                      />
                    </span>
                    {/* Reading scrim for the text below */}
                    <span
                      aria-hidden
                      className="absolute inset-x-0 bottom-0 h-3/5"
                      style={{
                        background:
                          "linear-gradient(to top, rgba(10, 22, 24, 0.82), rgba(10, 22, 24, 0.35) 55%, transparent)",
                      }}
                    />
                    {/* Top-left glass date badge + days */}
                    <span className="absolute left-3 top-3 flex items-center gap-2">
                      <span className="glass rounded-full px-3 py-1 text-xs font-semibold text-foreground">
                        {tripDateLabel(t) || "Dates TBA"}
                      </span>
                      {days && (
                        <span className="glass rounded-full px-2.5 py-1 text-xs font-semibold text-foreground">
                          {days} d
                        </span>
                      )}
                    </span>
                    {/* Bottom editorial block */}
                    <span className="absolute inset-x-0 bottom-0 flex flex-col gap-2 p-4 text-white">
                      <span className="font-display text-2xl font-bold leading-tight">
                        {t.title}
                        {t.subtitle && (
                          <>
                            {" "}
                            <span className="opacity-80">{t.subtitle}</span>
                          </>
                        )}
                      </span>
                      <span className="flex flex-wrap items-center justify-between gap-2">
                        {t.assigned_users && t.assigned_users.length > 0 ? (
                          <span className="flex -space-x-2">
                            {t.assigned_users.slice(0, 5).map((u) =>
                              u.avatarUrl ? (
                                <AssetImage
                                  key={u.id}
                                  src={u.avatarUrl}
                                  alt=""
                                  title={u.fullName}
                                  width={28}
                                  height={28}
                                  className="size-7 rounded-full object-cover ring-2 ring-white/70"
                                />
                              ) : (
                                <span
                                  key={u.id}
                                  title={u.fullName}
                                  className="flex size-7 items-center justify-center rounded-full bg-white/25 text-[10px] font-bold text-white ring-2 ring-white/70"
                                >
                                  {u.fullName.slice(0, 1).toUpperCase()}
                                </span>
                              )
                            )}
                            <span className="!ml-3 inline-flex items-center gap-1.5 text-xs text-white/85">
                              <Icon name="users" /> {t.assigned_users.length} traveling
                            </span>
                          </span>
                        ) : (
                          <span />
                        )}
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-white/90">
                          Open itinerary
                          <span className="transition-transform duration-200 group-hover:translate-x-1">
                            →
                          </span>
                        </span>
                      </span>
                      {/* Confirmed-items progress */}
                      {p && p.total > 0 && (
                        <span className="flex items-center gap-2">
                          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/25">
                            <span
                              className="block h-full rounded-full bg-white/90"
                              style={{ width: `${(p.done / p.total) * 100}%` }}
                            />
                          </span>
                          <span className="font-mono text-[10px] tabular-nums text-white/85">
                            {p.done}/{p.total} confirmed
                          </span>
                        </span>
                      )}
                    </span>
                  </Link>
                </Reveal>
              );
            })}

            {/* Dashed "plan a new journey" card — journeys are created by the
                trip admin, so this points there. */}
            <Reveal delay={trips.length * 80} className="h-full">
              <Link
                href="/admin"
                className="bg-topography flex h-full min-h-40 w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border p-6 text-center no-underline transition-colors hover:border-accent/50"
              >
                <span className="flex size-11 items-center justify-center rounded-xl bg-accent/12 text-lg text-accent">
                  <Icon name="compass" />
                </span>
                <span className="font-display text-lg font-bold">
                  Plan a new journey
                </span>
                <span className="max-w-56 text-xs text-muted">
                  New trips are created and assigned by your trip admin — head
                  to the admin console to request one.
                </span>
              </Link>
            </Reveal>
          </div>
        )}
      </section>

      {/* ---------- How it works ---------- */}
      <Reveal>
        <section className="flex flex-col gap-5">
          <h2 className="font-display text-2xl font-bold sm:text-3xl">
            How it <span className="text-gradient">works</span>
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {(
              [
                {
                  icon: "key",
                  title: "Sign up with a passkey",
                  text: "Your name, a photo and a passkey — fingerprint, Face ID or security key. No passwords, no email.",
                },
                {
                  icon: "check",
                  title: "An admin activates you",
                  text: "The trip admin approves the account and assigns you to a trip, as a viewer or an editor.",
                },
                {
                  icon: "pencil",
                  title: "Edit together",
                  text: "Editors keep the itinerary, costs and trip details up to date. Everyone else follows along, read-only.",
                },
              ] as const
            ).map((s, i) => (
              <div
                key={s.title}
                className="glass card-lift flex flex-col gap-2 rounded-2xl p-5"
              >
                <span className="flex size-11 items-center justify-center rounded-xl bg-accent/12 text-xl text-accent">
                  <Icon name={s.icon} />
                </span>
                <span className="font-display text-lg font-bold">
                  {i + 1}. {s.title}
                </span>
                <span className="text-sm text-muted">{s.text}</span>
              </div>
            ))}
          </div>
        </section>
      </Reveal>

      {/* ---------- CTA ---------- */}
      {!user && (
        <Reveal>
          <section className="glass flex flex-col items-center gap-3 rounded-3xl p-10 text-center">
            <span className="text-3xl">
              <Icon name="userLock" />
            </span>
            <h2 className="font-display text-xl font-bold">
              Joining a trip?
            </h2>
            <p className="max-w-md text-sm text-muted">
              Create your account with a passkey from the sign-in button above —
              an admin will activate it and assign your trip.
            </p>
          </section>
        </Reveal>
      )}
    </div>
  );
}