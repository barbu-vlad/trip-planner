"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, useOverlayState } from "@heroui/react";
import { AuthProvider, useAuth } from "@/lib/auth";
import { TripProvider, useTrip } from "@/lib/trip";
import { tripDateLabel } from "@/lib/types";
import InstallPrompt from "./InstallPrompt";
import { SharedPhotoAssign } from "./SharedPhotoAssign";
import LoginModal from "./LoginModal";
import PasskeyModal from "./PasskeyModal";
import AssetImage from "./AssetImage";
import TripLogo from "./TripLogo";
import { Icon, type IconName } from "./Icon";

export default function Shell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <TripProvider>
        <ShellInner>{children}</ShellInner>
      </TripProvider>
    </AuthProvider>
  );
}

function ShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const { isAdmin, user, logout, ready } = useAuth();
  const { trips, trip, slug, goToTrip } = useTrip();
  const [loginOpen, setLoginOpen] = useState(false);
  const loginState = useOverlayState({ isOpen: loginOpen, onOpenChange: setLoginOpen });
  /** Which tab the login modal opens on (see the "open-login" event below). */
  const [loginView, setLoginView] = useState<"signin" | "signup">("signin");

  // Any page can open the auth modal on a chosen tab by dispatching:
  // window.dispatchEvent(new CustomEvent("open-login", { detail: { view: "signup" } }))
  useEffect(() => {
    const onOpenLogin = (e: Event) => {
      const v = (e as CustomEvent).detail?.view;
      setLoginView(v === "signup" ? "signup" : "signin");
      setLoginOpen(true);
    };
    window.addEventListener("open-login", onOpenLogin);
    return () => window.removeEventListener("open-login", onOpenLogin);
  }, []);
  const [passkeyOpen, setPasskeyOpen] = useState(false);
  const passkeyState = useOverlayState({ isOpen: passkeyOpen, onOpenChange: setPasskeyOpen });

  // On trip pages the nav is trip-scoped (/scotland, /scotland/map, ...);
  // on the landing page only the admin tab (if any) shows. Icons double as
  // the mobile bottom-bar labels.
  const tabs: { href: string; label: string; icon: IconName }[] = [
    ...(slug
      ? [
          { href: `/${slug}`, label: "Itinerary", icon: "calendar" as IconName },
          { href: `/${slug}/map`, label: "Map", icon: "compass" as IconName },
          { href: `/${slug}/costs`, label: "Costs", icon: "euro" as IconName },
        ]
      : []),
    ...(isAdmin
      ? [
          { href: "/admin", label: "Admin", icon: "lock" as IconName },
          { href: "/audit", label: "Audit", icon: "pencil" as IconName },
        ]
      : []),
  ];

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    // The trip root tab (/{slug}) must match EXACTLY — otherwise it would
    // also highlight on /{slug}/map and /{slug}/costs via the prefix rule.
    if (slug && href === `/${slug}`) return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  // Close the account menu on outside click or Escape.
  useEffect(() => {
    if (!userMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node))
        setUserMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setUserMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [userMenuOpen]);

  // Route changes close the drawer.
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  // Mobile drawer: lock body scroll and allow Escape to close.
  useEffect(() => {
    if (!drawerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [drawerOpen]);

  // Shared read-only trip views (/share/<token>…) bring their own chrome
  // (ShareGate: password gate + Itinerary/Map/Costs nav) — skip the app
  // header/drawer entirely so there is no double navigation.
  if (pathname.startsWith("/share")) return <>{children}</>;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="glass sticky top-0 z-50 shadow-[0_1px_2px_0_rgba(0,0,0,0.12)]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4">
          {/* While the session/trip resolves, skeleton the logo tile and
              title lines so they don't pop in after the fact. */}
          {!ready ? (
            <div className="flex items-center gap-2.5">
              <span className="size-11 shrink-0 animate-pulse rounded-full bg-foreground/10" />
              <span className="flex flex-col gap-1.5">
                <span className="h-3.5 w-32 animate-pulse rounded-full bg-foreground/10" />
                <span className="h-2.5 w-20 animate-pulse rounded-full bg-foreground/10" />
              </span>
            </div>
          ) : (
          <Link
            href="/"
            className="group flex items-center gap-2.5 no-underline"
          >
            <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent text-xl text-accent-foreground transition-transform duration-200 group-hover:scale-105">
              <TripLogo logoUrl={trip?.logo_url} flag={trip?.flag} className="text-xl" />
            </span>
            <span className="flex flex-col leading-tight">
              <span className="font-display text-base font-bold tracking-tight text-foreground">
                {trip ? `${trip.title} Trip` : "Trip Planner"}
              </span>
              <span className="text-xs text-muted">
                {trip ? tripDateLabel(trip) : ""}
              </span>
            </span>
          </Link>
          )}

          {/* Trip switcher — only inside a trip, when more than one exists */}
          {slug && trips.length > 1 && (
            <select
              aria-label="Switch trip"
              value={slug}
              onChange={(e) => goToTrip(e.target.value)}
              className="hidden rounded-full border border-foreground/10 bg-foreground/5 px-3 py-1.5 text-sm text-foreground outline-none backdrop-blur-sm md:block"
            >
              {trips.map((t) => (
                <option key={t.slug} value={t.slug}>
                  {t.title}
                </option>
              ))}
            </select>
          )}

          {/* M3 tonal nav: active tab is a primary-container capsule */}
          <nav className="hidden items-center gap-1 rounded-full bg-fill p-1 sm:flex">
            {tabs.map((t) => (
              <Link
                key={t.href}
                href={t.href}
                className={`rounded-full px-4 py-1.5 text-sm font-medium no-underline transition-colors duration-150 ${
                  isActive(t.href)
                    ? "bg-accent-soft font-semibold text-accent"
                    : "text-muted hover:bg-fill-hover hover:text-foreground"
                }`}
              >
                {t.label}
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            {/* While the auth session is being resolved, show skeleton
                placeholders instead of flashing the signed-out layout. */}
            {!ready ? (
              <>
                <span className="h-8 w-24 animate-pulse rounded-full bg-foreground/10" />
                <span className="size-9 animate-pulse rounded-full bg-foreground/10 sm:hidden" />
              </>
            ) : user ? (
              /* Authenticated: avatar only — everything else lives in the
                 dropdown menu (name, add passkey, sign out). */
              <div className="relative" ref={userMenuRef}>
                <button
                  aria-label="Account menu"
                  aria-expanded={userMenuOpen}
                  title={user.fullName}
                  onClick={() => setUserMenuOpen((v) => !v)}
                  className="flex size-9 shrink-0 items-center justify-center rounded-full transition-shadow hover:ring-2 hover:ring-accent/40"
                >
                  {user.avatarUrl ? (
                    <AssetImage
                      src={user.avatarUrl}
                      alt=""
                      width={32}
                      height={32}
                      className="size-8 rounded-full object-cover ring-1 ring-foreground/15"
                    />
                  ) : (
                    <span className="flex size-8 items-center justify-center rounded-full bg-accent/15 text-sm font-bold text-accent ring-1 ring-foreground/10">
                      {user.fullName.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </button>
                {userMenuOpen && (
                  <div className="absolute right-0 top-full z-50 mt-2 w-60 overflow-hidden rounded-2xl bg-overlay shadow-overlay">
                    <div className="border-b border-separator px-4 py-3">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {user.fullName}
                      </p>
                      {isAdmin && (
                        <span className="mt-1 inline-block rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent">
                          Admin
                        </span>
                      )}
                    </div>
                    <Link
                      href="/account"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-foreground no-underline transition-colors hover:bg-fill-hover"
                    >
                      <Icon name="userPen" /> My account
                    </Link>
                    <button
                      onClick={() => {
                        setUserMenuOpen(false);
                        passkeyState.open();
                      }}
                      className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-foreground transition-colors hover:bg-fill-hover"
                    >
                      <Icon name="key" /> Add new passkey
                    </button>
                    <button
                      onClick={() => {
                        setUserMenuOpen(false);
                        logout();
                      }}
                      className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-foreground transition-colors hover:bg-foreground/8"
                    >
                      <Icon name="signOut" /> Sign out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <Button size="sm" variant="secondary" onPress={() => { setLoginView("signin"); loginState.open(); }}>
                Sign in
              </Button>
            )}

            {/* Hamburger + drawer only matter for signed-in users (account
                menu, trip switcher). When signed out the header Sign in
                button is the only relevant action. */}
            {user && (
              <button
                aria-label="Open menu"
                aria-expanded={drawerOpen}
                // Fixed square box so the round hover background is a true
                // circle regardless of the icon inside.
                className="flex size-10 shrink-0 items-center justify-center rounded-full text-foreground transition-colors hover:bg-fill-hover sm:hidden"
                onClick={() => setDrawerOpen(true)}
              >
                <Icon name="bars" className="text-lg" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 pb-24 sm:pb-8">{children}</main>

      <footer className="mt-10">
        <div className="hairline-gradient" />
        <p className="px-4 py-6 text-center text-xs text-muted">
          {trip
            ? [
                tripDateLabel(trip),
                (trip.assigned_users ?? []).map((u) => u.fullName).join(", "),
              ].filter(Boolean).join(" · ")
            : "Trip planner"}
        </p>
      </footer>

      {/* ---------- Mobile bottom bar (<sm) ----------
          Floating M3-style dock: a rounded capsule hovering above the
          content with the page tabs (active tab gets a tonal pill) and a
          contextual slot on the right — the trip switcher inside a trip.
          While auth/trip data resolves a skeleton capsule shows instead;
          when there is nothing to show the bar hides. */}
      {!ready ? (
        <nav
          aria-label="Loading"
          className="fixed inset-x-3 bottom-0 z-40 mx-auto max-w-md rounded-full border border-foreground/10 bg-surface/95 shadow-overlay backdrop-blur-md sm:hidden"
          style={{ marginBottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}
        >
          <div className="flex h-14 items-center justify-around gap-1 px-3">
            {[0, 1, 2].map((i) => (
              <span key={i} className="h-9 w-16 animate-pulse rounded-full bg-foreground/10" />
            ))}
          </div>
        </nav>
      ) : tabs.length > 0 && (
        <nav
          aria-label="Primary"
          className="fixed inset-x-3 bottom-0 z-40 mx-auto max-w-md rounded-full border border-foreground/10 bg-surface/95 shadow-overlay backdrop-blur-md sm:hidden"
          style={{ marginBottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}
        >
          <div className="flex h-14 items-center gap-1 rounded-full px-2">
            {tabs.map((t) => {
              const active = isActive(t.href);
              return (
                <Link
                  key={t.href}
                  href={t.href}
                  className={`flex min-w-0 flex-1 flex-col items-center gap-1 no-underline ${
                    active ? "text-accent" : "text-muted"
                  }`}
                >
                  <span
                    className={`flex h-7 w-14 items-center justify-center rounded-full text-base transition-colors ${
                      active ? "bg-accent-soft" : ""
                    }`}
                  >
                    <Icon name={t.icon} />
                  </span>
                  <span className="truncate text-[10px] font-medium leading-none">
                    {t.label}
                  </span>
                </Link>
              );
            })}

            {/* Contextual right-hand slot */}
            {!user ? (
              <div className="shrink-0 pl-1 pr-2">
                <Button size="sm" variant="secondary" onPress={() => { setLoginView("signin"); loginState.open(); }}>
                  Sign in
                </Button>
              </div>
            ) : slug && trips.length > 1 ? (
              <div className="shrink-0 pl-1 pr-2">
                <select
                  aria-label="Switch trip"
                  value={slug}
                  onChange={(e) => goToTrip(e.target.value)}
                  className="max-w-[7.5rem] rounded-full border border-foreground/10 bg-foreground/5 px-3 py-1.5 text-sm text-foreground"
                >
                  {trips.map((t) => (
                    <option key={t.slug} value={t.slug}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>
        </nav>
      )}

      {/* Mobile drawer — slides in over the content with a dimmed backdrop.
          Replaces the old inline menu that expanded the header and pushed
          the page content down. Includes the trip nav, trip switcher and
          the account actions. */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-[70] sm:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
        >
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="drawer-panel absolute right-0 top-0 flex h-full w-72 max-w-[85vw] flex-col overflow-y-auto bg-background p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="font-display text-base font-bold text-foreground">
                {trip ? `${trip.title} Trip` : "Trip Planner"}
              </span>
              <button
                aria-label="Close menu"
                onClick={() => setDrawerOpen(false)}
                // Fixed square box so the round hover background is a true
                // circle regardless of the icon inside.
                className="flex size-10 shrink-0 items-center justify-center rounded-full text-foreground transition-colors hover:bg-fill-hover"
              >
                <Icon name="xmark" className="text-lg" />
              </button>
            </div>

            {slug && trips.length > 1 && (
              <select
                aria-label="Switch trip"
                value={slug}
                onChange={(e) => goToTrip(e.target.value)}
                className="mb-3 rounded-xl border border-foreground/10 bg-foreground/5 px-3 py-2 text-sm text-foreground"
              >
                {trips.map((t) => (
                  <option key={t.slug} value={t.slug}>
                    {t.title}
                  </option>
                ))}
              </select>
            )}

            <nav className="flex flex-col gap-1">
              {tabs.map((t) => (
                <Link
                  key={t.href}
                  href={t.href}
                  onClick={() => setDrawerOpen(false)}
                  className={`rounded-xl px-3 py-2.5 text-base no-underline ${
                    isActive(t.href)
                      ? "bg-accent/10 font-semibold text-accent"
                      : "text-foreground hover:bg-foreground/8"
                  }`}
                >
                  {t.label}
                </Link>
              ))}
            </nav>

            <div className="mt-auto pt-4">
              {user ? (
                <div className="flex flex-col gap-1 border-t border-foreground/8 pt-3">
                  <div className="flex items-center gap-2.5 px-1 py-1.5">
                    {user.avatarUrl ? (
                      <AssetImage
                        src={user.avatarUrl}
                        alt=""
                        width={32}
                        height={32}
                        className="size-8 rounded-full object-cover ring-1 ring-foreground/15"
                      />
                    ) : (
                      <span className="flex size-8 items-center justify-center rounded-full bg-accent/15 text-sm font-bold text-accent">
                        {user.fullName.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-foreground">
                        {user.fullName}
                      </span>
                      {isAdmin && (
                        <span className="text-[10px] font-bold uppercase tracking-wide text-accent">
                          Admin
                        </span>
                      )}
                    </span>
                  </div>
                  <Link
                    href="/account"
                    onClick={() => setDrawerOpen(false)}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm text-foreground no-underline transition-colors hover:bg-foreground/8"
                  >
                    <Icon name="userPen" /> My account
                  </Link>
                  <button
                    onClick={() => {
                      setDrawerOpen(false);
                      passkeyState.open();
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm text-foreground transition-colors hover:bg-foreground/8"
                  >
                    <Icon name="key" /> Add new passkey
                  </button>
                  <button
                    onClick={() => {
                      setDrawerOpen(false);
                      logout();
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm text-foreground transition-colors hover:bg-foreground/8"
                  >
                    <Icon name="signOut" /> Sign out
                  </button>
                </div>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    setDrawerOpen(false);
                    setLoginView("signin");
                    loginState.open();
                  }}
                >
                  Sign in
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      <LoginModal state={loginState} initialView={loginView} />
      <PasskeyModal state={passkeyState} />
      <InstallPrompt />
      {/* Photos shared into the PWA land here: pick trip + item to assign. */}
      <SharedPhotoAssign />
    </div>
  );
}