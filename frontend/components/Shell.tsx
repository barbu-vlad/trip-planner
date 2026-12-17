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
import { Icon, type IconName } from "./Icon";
import ThemeToggle from "./ThemeToggle";
import { ShareModal } from "./ShareModal";
import { motion } from "motion/react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { TRIP_ICONS } from "@/lib/icons";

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
  // Monospace nav subtitle shows the real host once mounted (SSR-neutral).
  const [host, setHost] = useState("trip.isabar.org");
  useEffect(() => {
    setHost(window.location.host);
  }, []);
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

  // The trip workspace (/{slug}) fills the viewport on desktop with an
  // internally scrolling timeline — the site footer would create a stray
  // global scroll, so it steps aside at lg+ on that one page (mobile keeps
  // the normal page scroll and the footer).
  const STATIC_TOP_ROUTES = new Set([
    "account",
    "admin",
    "audit",
    "map",
    "costs",
    "share",
    "share-target",
    "uploads",
    "api",
  ]);
  const seg0 = pathname.split("/").filter(Boolean)[0] ?? "";
  const isTripWorkspace =
    pathname !== "/" &&
    seg0 !== "" &&
    !STATIC_TOP_ROUTES.has(seg0) &&
    trips.some((t) => t.slug === seg0);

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
        {/* Container: full width below 1536px, 1536px up to 1920px, 1920px
            above (large-desktop resolutions). */}
        <div className="mx-auto flex h-16 max-w-none items-center justify-between gap-2 px-4 min-[1536px]:max-w-[1536px] min-[1920px]:max-w-[1920px]">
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
            className="group flex min-w-0 items-center gap-2.5 no-underline"
          >
            {/* Brand badge — the kit's logo mark. */}
            <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-xl ring-1 ring-foreground/10 transition-transform duration-200 group-hover:scale-105">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/logo-mark.svg" alt="" className="size-8" />
            </span>
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className="shrink-0 text-sm font-bold tracking-tight text-foreground">
                  Trip Planning
                </span>
                {trip && (
                  <>
                    <span className="shrink-0 text-muted/50">/</span>
                    <span className="truncate text-sm font-medium text-muted">
                      {trip.title}
                    </span>
                  </>
                )}
              </span>
              <span className="truncate font-mono text-[10px] text-muted/75">
                {trip ? `${host}/${slug}` : host}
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
              className="hidden rounded-lg border border-foreground/10 bg-foreground/5 px-3 py-1.5 text-sm text-foreground outline-none backdrop-blur-sm md:block"
            >
              {trips.map((t) => (
                <option key={t.slug} value={t.slug}>
                  {t.title}
                </option>
              ))}
            </select>
          )}

          {/* Segmented pill nav — the active pill slides between tabs
              (motion layoutId, kit spring: 380/32). */}
          <nav
            aria-label="Trip sections"
            className="hidden items-center gap-0.5 rounded-lg border border-border/60 bg-surface-secondary/80 p-1 sm:flex"
          >
            {tabs.map((t) => {
              const active = isActive(t.href);
              return (
                <Link
                  key={t.href}
                  href={t.href}
                  className={`relative rounded-lg px-4 py-1.5 text-sm font-medium no-underline transition-colors duration-150 ${
                    active ? "text-foreground" : "text-muted hover:text-foreground"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="active-nav-pill"
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                      className="absolute inset-0 rounded-lg bg-surface shadow-sm ring-1 ring-foreground/5"
                    />
                  )}
                  <span className="relative">{t.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            {/* Overlapping traveler avatars + presence pill. */}
            {trip && (trip.assigned_users?.length ?? 0) > 0 && (
              <span className="mr-1 hidden items-center lg:flex">
                <span className="flex -space-x-2">
                  {(trip.assigned_users ?? []).slice(0, 3).map((u, i) =>
                    u.avatarUrl ? (
                      <AssetImage
                        key={u.id ?? i}
                        src={u.avatarUrl}
                        alt={u.fullName}
                        width={24}
                        height={24}
                        className="size-6 rounded-full object-cover ring-2 ring-background"
                      />
                    ) : (
                      <span
                        key={u.id ?? i}
                        className="flex size-6 items-center justify-center rounded-full bg-accent/15 text-[10px] font-bold text-accent ring-2 ring-background"
                      >
                        {u.fullName.slice(0, 1).toUpperCase()}
                      </span>
                    )
                  )}
                </span>
                <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-semibold text-success">
                  <span className="size-1.5 rounded-full bg-success" />
                  Active
                </span>
              </span>
            )}
            {/* Theme toggle: header on sm+, inside the hamburger drawer on
                mobile (the mobile header keeps just share + avatar). */}
            <ThemeToggle className="max-sm:hidden" />
            {/* Share + add-item actions (editors inside a trip). */}
            {user && slug && <ShareModal slug={slug} />}
            {user && slug && (
              <Link
                href={`/${slug}/costs`}
                className="hidden items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-sm font-semibold text-accent-foreground no-underline shadow-sm transition-transform hover:scale-[1.02] md:inline-flex"
              >
                <FontAwesomeIcon icon={TRIP_ICONS.add} className="text-xs" />
                Add Item
              </Link>
            )}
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

      {/* Same width ladder as the header: full-bleed below 1536px, 1536px
          up to 1920px, 1920px above. */}
      <main className="mx-auto w-full max-w-none flex-1 px-4 py-8 pb-24 sm:pb-8 min-[1536px]:max-w-[1536px] min-[1920px]:max-w-[1920px]">{children}</main>

      <footer className={`mt-10 ${isTripWorkspace ? "lg:hidden" : ""}`}>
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

            {/* Theme switcher — lives in the drawer on mobile so the compact
                header keeps its space for share + account. */}
            <div className="mt-3 flex items-center justify-between rounded-xl bg-foreground/5 px-3 py-2">
              <span className="text-sm text-foreground">Theme</span>
              <ThemeToggle />
            </div>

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