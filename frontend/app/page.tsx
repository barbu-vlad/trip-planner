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
import AssetImage from "@/components/AssetImage";
import { Icon } from "@/components/Icon";
import { TRIP_ICONS } from "@/lib/icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

type TripProgress = { done: number; total: number };

const FALLBACK_COVERS = [
  "/covers/highlands.png",
  "/covers/coastal.svg",
  "/covers/alpine.svg",
  "/covers/city.svg",
];

export default function LandingPage() {
  const { trips, loading, error } = useTrip();
  const { user, isAdmin } = useAuth();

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
    <div className="flex flex-col gap-12">
      {/* ---------- Hero ----------
          Unauthenticated: editorial split hero with bespoke Cartographic Studio illustration.
          Signed in: sleek, above-the-fold studio header so trip cards appear immediately. */}
      {user ? (
        <section className="flex flex-col justify-between gap-4 border-b border-border/75 pb-5 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">
              Trip Planning Studio
            </p>
            <h1 className="mt-1 font-display text-3xl leading-tight sm:text-5xl">
              Your <span className="text-gradient italic">journeys</span>, mapped together
            </h1>
            <p className="mt-1 max-w-xl text-sm text-muted">
              Day-by-day timelines, OSRM road routing, live flight tracking and group cost settlement.
            </p>
          </div>
          {isAdmin && (
            <Link
              href="/admin?newTrip=1"
              className="inline-flex min-h-10 shrink-0 items-center gap-2 self-start rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground no-underline shadow-sm transition hover:opacity-95 sm:self-auto"
            >
              <Icon name="plus" className="text-xs" /> New trip
            </Link>
          )}
        </section>
      ) : (
        <Reveal>
          <section className="bg-topography relative overflow-hidden rounded-3xl border border-border/80 bg-surface px-6 py-10 shadow-sm sm:px-10 sm:py-14">
            <span
              aria-hidden
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "linear-gradient(145deg, color-mix(in oklab, var(--background) 55%, transparent), color-mix(in oklab, var(--accent) 9%, transparent))",
              }}
            />
            <div className="relative grid items-center gap-8 lg:grid-cols-12">
              <div className="flex flex-col items-start gap-4 lg:col-span-7">
                <span className="inline-flex items-center gap-2 rounded-full border border-accent/25 bg-accent/10 px-3.5 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-accent">
                  <Icon name="compass" /> Cartographic Travel Studio
                </span>
                <h1 className="font-display text-4xl leading-[1.08] sm:text-6xl">
                  Every journey,{" "}
                  <span className="text-gradient italic">mapped to the last detail</span>
                </h1>
                <p className="max-w-xl text-base leading-relaxed text-muted sm:text-lg">
                  Shared itineraries, live flight boarding passes, route-optimised OSRM driving legs
                  and a group ledger that settles itself — crafted for travelling together.
                </p>
                <div className="mt-1 flex flex-wrap gap-2.5">
                  <Button
                    variant="primary"
                    className="min-h-11 px-5"
                    onPress={() =>
                      window.dispatchEvent(
                        new CustomEvent("open-login", { detail: { view: "signin" } })
                      )
                    }
                  >
                    <Icon name="key" className="mr-1.5" /> Sign in with passkey
                  </Button>
                  <Button
                    variant="secondary"
                    className="min-h-11 px-5"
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
              <div className="flex justify-center lg:col-span-5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/illustrations/hero-studio.svg"
                  alt="Interactive route map, flight boarding pass and group ledger preview"
                  className="w-full max-w-md drop-shadow-sm"
                />
              </div>
            </div>
          </section>
        </Reveal>
      )}

      {/* ---------- Feature bento (unauthenticated landing) ---------- */}
      {!user && (
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-6">
          {(
            [
              {
                icon: TRIP_ICONS.route,
                tint: "var(--cat-drive)",
                title: "OSRM road routing",
                text: "Every stop routed along real roads — total distance and drive time computed automatically, one tap into Google Maps, Apple Maps or Waze.",
                span: "lg:col-span-4",
              },
              {
                icon: TRIP_ICONS.costs,
                tint: "var(--cat-budget)",
                title: "Group ledger",
                text: "Who paid, who owes — multi-currency conversion with suggested transfers that settle the trip cleanly.",
                span: "lg:col-span-2",
              },
              {
                icon: TRIP_ICONS.flight,
                tint: "var(--cat-flight)",
                title: "Live boarding passes",
                text: "Flights live as perforated tickets: gates, terminals, baggage, live delays and one-tap booking refs.",
                span: "lg:col-span-2",
              },
              {
                icon: TRIP_ICONS.copilot,
                tint: "var(--cat-activity)",
                title: "AI Map Co-Pilot",
                text: "Paste a Booking.com link, PDF confirmation or screenshot — or click any spot on the map to discover nearby places and add them in one click.",
                span: "lg:col-span-4",
              },
            ] as const
          ).map((f) => (
            <div
              key={f.title}
              className={`${f.span} card-lift flex h-full flex-col gap-2.5 rounded-2xl border border-border/80 bg-surface p-6 shadow-2xs`}
            >
              <span
                className="flex size-11 items-center justify-center rounded-xl text-lg"
                style={{
                  backgroundColor: `color-mix(in oklab, ${f.tint} 14%, transparent)`,
                  color: f.tint,
                }}
              >
                <FontAwesomeIcon icon={f.icon} />
              </span>
              <h3 className="font-display text-2xl">{f.title}</h3>
              <p className="text-sm leading-relaxed text-muted">{f.text}</p>
            </div>
          ))}
        </section>
      )}

      {/* ---------- Trips Shelf ---------- */}
      <section id="trips" className="flex flex-col gap-4 scroll-mt-24">
        {!user && (
          <div className="flex items-end justify-between gap-2">
            <h2 className="font-display text-3xl">
              Private <span className="text-gradient italic">trip workspaces</span>
            </h2>
          </div>
        )}

        {loading && (
          <div className="grid gap-4 sm:grid-cols-2">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="aspect-[16/10] w-full rounded-2xl" />
            ))}
          </div>
        )}

        {!loading && !user && (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-border/80 bg-surface p-8 text-center shadow-2xs sm:p-10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/illustrations/empty-trips.svg"
              alt=""
              className="h-24 w-auto opacity-90"
            />
            <p className="font-display text-2xl">Trips are invite-only</p>
            <p className="max-w-md text-sm text-muted">
              Create your passkey account in seconds — an admin activates your access and assigns
              you to your shared trips.
            </p>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2.5">
              <Button
                variant="primary"
                className="min-h-10"
                onPress={() =>
                  window.dispatchEvent(
                    new CustomEvent("open-login", { detail: { view: "signup" } })
                  )
                }
              >
                <Icon name="key" className="mr-1.5" /> Create passkey account
              </Button>
              <Button
                variant="secondary"
                className="min-h-10"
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
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-border/80 bg-surface p-10 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/illustrations/empty-trips.svg"
              alt=""
              className="h-24 w-auto opacity-90"
            />
            <p className="font-display text-2xl">No trips assigned yet</p>
            <p className="max-w-sm text-sm text-muted">
              {isAdmin
                ? "Create your first trip in the admin console to get started."
                : "Ask a trip admin to assign your account to a trip."}
            </p>
            {isAdmin && (
              <Link
                href="/admin?newTrip=1"
                className="mt-1 inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground no-underline"
              >
                <Icon name="plus" /> Create first trip
              </Link>
            )}
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl border border-danger/30 bg-danger/10 p-4">
            <p className="text-sm text-danger">Could not reach the API: {error}</p>
          </div>
        )}

        {!loading && !error && trips.length > 0 && (
          <div className="grid gap-5 sm:grid-cols-2">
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
              const fallbackCover =
                t.slug === "scotland"
                  ? "/covers/highlands.png"
                  : FALLBACK_COVERS[i % FALLBACK_COVERS.length];
              // Detect whether logo_url is a flag SVG/icon vs a scenic cover photo.
              const isFlagAsset = Boolean(
                t.logo_url &&
                  (/flag|saltire/i.test(t.logo_url) ||
                    t.logo_url.endsWith(".svg") ||
                    t.logo_url.startsWith("data:image/svg+xml")) &&
                  !t.logo_url.startsWith("/covers/")
              );
              const coverSrc = !t.logo_url || isFlagAsset ? fallbackCover : t.logo_url;

              return (
                <Link
                  key={t.id}
                  href={`/${t.slug}`}
                  className="group relative block aspect-[16/10] w-full overflow-hidden rounded-2xl border border-border/80 bg-[#0D1619] no-underline shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg"
                >
                  {/* Full-bleed scenic cover image */}
                  <AssetImage
                    src={coverSrc}
                    alt=""
                    width={960}
                    height={600}
                    className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-700 ease-out group-hover:scale-105"
                  />

                  {/* Deep editorial reading scrim guaranteeing AAA white-text contrast */}
                  <span
                    aria-hidden
                    className="absolute inset-0"
                    style={{
                      background:
                        "linear-gradient(to top, rgba(8, 18, 20, 0.94) 0%, rgba(8, 18, 20, 0.68) 44%, rgba(8, 18, 20, 0.18) 76%, rgba(8, 18, 20, 0.25) 100%)",
                    }}
                  />

                  {/* Top badges: dark-glass date & duration on left, optional flag emblem on right */}
                  <span className="absolute inset-x-3.5 top-3.5 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <span className="rounded-full border border-white/18 bg-black/50 px-3 py-1 text-xs font-semibold text-white backdrop-blur-md">
                        {tripDateLabel(t) || "Dates TBA"}
                      </span>
                      {days && (
                        <span className="rounded-full border border-white/18 bg-black/50 px-2.5 py-1 font-mono text-xs font-semibold text-white backdrop-blur-md">
                          {days}d
                        </span>
                      )}
                    </span>
                    {(isFlagAsset && t.logo_url) ? (
                      <span className="flex size-8 items-center justify-center overflow-hidden rounded-full border border-white/25 bg-black/45 backdrop-blur-md">
                        <AssetImage
                          src={t.logo_url}
                          alt=""
                          width={32}
                          height={32}
                          className="size-full object-cover"
                        />
                      </span>
                    ) : t.flag ? (
                      <span className="flex size-8 items-center justify-center rounded-full border border-white/20 bg-black/45 text-base backdrop-blur-md">
                        {t.flag}
                      </span>
                    ) : null}
                  </span>

                  {/* Bottom editorial title, crew stack & confirmation bar */}
                  <span className="absolute inset-x-0 bottom-0 flex flex-col gap-2.5 p-4 text-white sm:p-5">
                    <span className="font-display text-3xl leading-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)] sm:text-4xl">
                      {t.title}
                      {t.subtitle && (
                        <>
                          {" "}
                          <span className="italic text-[#7CE5D3]">{t.subtitle}</span>
                        </>
                      )}
                    </span>

                    <span className="flex flex-wrap items-center justify-between gap-2">
                      {t.assigned_users && t.assigned_users.length > 0 ? (
                        <span className="flex items-center">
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
                                  className="size-7 rounded-full object-cover ring-2 ring-black/60"
                                />
                              ) : (
                                <span
                                  key={u.id}
                                  title={u.fullName}
                                  className="flex size-7 items-center justify-center rounded-full bg-white/25 text-[10px] font-bold text-white ring-2 ring-black/60"
                                >
                                  {u.fullName.slice(0, 1).toUpperCase()}
                                </span>
                              )
                            )}
                          </span>
                          <span className="ml-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-white/90">
                            {t.assigned_users.length} traveling
                          </span>
                        </span>
                      ) : (
                        <span />
                      )}
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-sm transition-colors group-hover:bg-white/25">
                        Open studio
                        <span className="transition-transform duration-200 group-hover:translate-x-0.5">
                          →
                        </span>
                      </span>
                    </span>

                    {p && p.total > 0 && (
                      <span className="flex items-center gap-2.5 pt-0.5">
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/22">
                          <span
                            className="block h-full rounded-full bg-[#38C9B0]"
                            style={{ width: `${(p.done / p.total) * 100}%` }}
                          />
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-white/90">
                          {p.done}/{p.total} confirmed
                        </span>
                      </span>
                    )}
                  </span>
                </Link>
              );
            })}

            {/* Role-aware "Plan a new journey" card */}
            {isAdmin ? (
              <Link
                href="/admin?newTrip=1"
                className="bg-topography group flex aspect-[16/10] min-h-48 w-full flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed border-border bg-surface/50 p-6 text-center no-underline transition-all hover:border-accent/60 hover:bg-accent/[0.04]"
              >
                <span className="flex size-12 items-center justify-center rounded-2xl bg-accent/12 text-lg text-accent transition-transform duration-200 group-hover:scale-105">
                  <Icon name="plus" />
                </span>
                <span className="font-display text-2xl text-foreground">
                  Create a new journey
                </span>
                <span className="max-w-xs text-xs leading-relaxed text-muted">
                  Set destination dates, cover artwork, currency and assign editors or viewers in the admin console.
                </span>
              </Link>
            ) : (
              <div className="bg-topography flex aspect-[16/10] min-h-48 w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-surface/40 p-6 text-center">
                <span className="flex size-11 items-center justify-center rounded-xl bg-accent/10 text-base text-accent">
                  <Icon name="compass" />
                </span>
                <span className="font-display text-2xl text-foreground">
                  Planning another trip?
                </span>
                <span className="max-w-xs text-xs leading-relaxed text-muted">
                  Ask your trip admin to create a new trip workspace and assign your account to it.
                </span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* ---------- How it works (shown only when signed out) ---------- */}
      {!user && (
        <section className="flex flex-col gap-4">
          <h2 className="font-display text-3xl">
            How it <span className="text-gradient italic">works</span>
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {(
              [
                {
                  icon: "key" as const,
                  title: "Sign up with a passkey",
                  text: "Your name, a photo and a device passkey — Face ID, Touch ID or security key. Zero passwords.",
                },
                {
                  icon: "check" as const,
                  title: "Admin activates access",
                  text: "The trip admin approves your account and assigns you to a trip as a viewer or an editor.",
                },
                {
                  icon: "sparkles" as const,
                  title: "Plan & settle together",
                  text: "Drop links into Co-Pilot, explore routes on the map, and keep shared group costs balanced.",
                },
              ]
            ).map((s, i) => (
              <div
                key={s.title}
                className="card-lift flex flex-col gap-2 rounded-2xl border border-border/80 bg-surface p-5 shadow-2xs"
              >
                <span className="flex size-10 items-center justify-center rounded-xl bg-accent/12 text-base text-accent">
                  <Icon name={s.icon} />
                </span>
                <h3 className="font-display text-xl">
                  {i + 1}. {s.title}
                </h3>
                <p className="text-sm leading-relaxed text-muted">{s.text}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
