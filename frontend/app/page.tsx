"use client";

import Link from "next/link";
import { Button } from "@heroui/react";
import { Skeleton } from "@/components/Skeleton";
import { useTrip } from "@/lib/trip";
import { useAuth } from "@/lib/auth";
import { tripDateLabel } from "@/lib/types";
import Reveal from "@/components/Reveal";
import TripLogo from "@/components/TripLogo";
import AssetImage from "@/components/AssetImage";
import { Icon } from "@/components/Icon";

export default function LandingPage() {
  const { trips, loading, error } = useTrip();
  const { user } = useAuth();

  return (
    <div className="flex flex-col gap-16">
      {/* ---------- Hero ---------- */}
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
          /* Trip-list skeleton: two placeholder trip cards */
          <div className="grid gap-4 sm:grid-cols-2">
            {[0, 1].map((i) => (
              <div key={i} className="glass flex flex-col gap-3 rounded-3xl p-6">
                <Skeleton className="size-14 rounded-2xl" />
                <Skeleton className="h-5 w-2/3 rounded-md" />
                <Skeleton className="h-3.5 w-1/3" />
              </div>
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
              return (
                <Reveal key={t.id} delay={i * 80} className="h-full">
                  <Link
                    href={`/${t.slug}`}
                    className="glass card-lift group flex h-full flex-col gap-3 rounded-3xl p-6 no-underline"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-3xl text-accent">
                        <TripLogo logoUrl={t.logo_url} flag={t.flag} className="size-full text-3xl" />
                      </span>
                      {days && (
                        <span className="glass rounded-full px-3 py-1 text-xs font-semibold text-muted">
                          {days} day{days === 1 ? "" : "s"}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="font-display text-2xl font-bold text-foreground">
                        {t.title}
                        {t.subtitle && (
                          <>
                            {" "}
                            <span className="text-gradient">{t.subtitle}</span>
                          </>
                        )}
                      </span>
                      <span className="text-sm text-muted">
                        {tripDateLabel(t) || "Dates to be announced"}
                      </span>
                    </div>
                    {t.assigned_users && t.assigned_users.length > 0 && (
                      <span className="flex items-center gap-2">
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
                                className="size-7 rounded-full object-cover ring-2 ring-background"
                              />
                            ) : (
                              <span
                                key={u.id}
                                title={u.fullName}
                                className="flex size-7 items-center justify-center rounded-full bg-accent/20 text-[10px] font-bold text-accent ring-2 ring-background"
                              >
                                {u.fullName.slice(0, 1).toUpperCase()}
                              </span>
                            )
                          )}
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-sm text-muted">
                          <Icon name="users" /> {t.assigned_users.length} traveling
                        </span>
                      </span>
                    )}
                    <span className="mt-auto inline-flex items-center gap-1 pt-2 text-sm font-semibold text-accent">
                      Open itinerary
                      <span className="transition-transform duration-200 group-hover:translate-x-1">
                        →
                      </span>
                    </span>
                  </Link>
                </Reveal>
              );
            })}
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