"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, useOverlayState } from "@heroui/react";
import { AuthProvider, useAuth } from "@/lib/auth";
import { TripProvider, useTrip } from "@/lib/trip";
import { tripDateLabel } from "@/lib/types";
import { openAssistant } from "@/lib/assistantBus";
import InstallPrompt from "./InstallPrompt";
import { SharedPhotoAssign } from "./SharedPhotoAssign";
import LoginModal from "./LoginModal";
import PasskeyModal from "./PasskeyModal";
import AssetImage from "./AssetImage";
import { Icon, type IconName } from "./Icon";
import ThemeToggle from "./ThemeToggle";
import { ShareModal } from "./ShareModal";
import { ChatAssistant } from "./ChatAssistant";
import { motion } from "motion/react";

export default function Shell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <TripProvider>
        <ShellInner>{children}</ShellInner>
      </TripProvider>
    </AuthProvider>
  );
}

const QUICK_ADD_ITEMS: {
  kind: "accommodations" | "flights" | "activities" | "transports";
  label: string;
  sub: string;
  icon: IconName;
  tint: string;
}[] = [
  {
    kind: "accommodations",
    label: "Add stay",
    sub: "Hotel, cottage or rental",
    icon: "bed",
    tint: "var(--cat-stay)",
  },
  {
    kind: "flights",
    label: "Add flight",
    sub: "Boarding pass & live tracking",
    icon: "plane",
    tint: "var(--cat-flight)",
  },
  {
    kind: "activities",
    label: "Add activity",
    sub: "Sight, hike, dining or stop",
    icon: "pin",
    tint: "var(--cat-activity)",
  },
  {
    kind: "transports",
    label: "Add transport",
    sub: "Car rental, ferry, train or taxi",
    icon: "car",
    tint: "var(--cat-drive)",
  },
];

function ShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const { isAdmin, user, logout, ready, canEdit } = useAuth();
  const { trips, trip, slug, goToTrip } = useTrip();
  const editable = canEdit(slug);
  const [loginOpen, setLoginOpen] = useState(false);
  const loginState = useOverlayState({ isOpen: loginOpen, onOpenChange: setLoginOpen });
  const [loginView, setLoginView] = useState<"signin" | "signup">("signin");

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

  useEffect(() => {
    const onOpenPasskey = () => setPasskeyOpen(true);
    window.addEventListener("open-passkey-modal", onOpenPasskey);
    return () => window.removeEventListener("open-passkey-modal", onOpenPasskey);
  }, []);

  const [host, setHost] = useState("trip.isabar.org");
  useEffect(() => {
    setHost(window.location.host);
  }, []);

  // Desktop center navigation tabs: trip tabs when inside a trip, plus Admin & Audit for admins.
  const desktopTabs: { href: string; label: string; icon: IconName }[] = [
    ...(slug
      ? [
          { href: `/${slug}`, label: "Itinerary", icon: "calendar" as IconName },
          { href: `/${slug}/map`, label: "Map", icon: "map" as IconName },
          { href: `/${slug}/costs`, label: "Costs", icon: "wallet" as IconName },
        ]
      : user
        ? [{ href: "/", label: "Trips", icon: "compass" as IconName }]
        : []),
    ...(isAdmin
      ? [
          { href: "/admin", label: "Admin", icon: "shield" as IconName },
          { href: "/audit", label: "Audit", icon: "audit" as IconName },
        ]
      : []),
  ];

  // Mobile bottom dock tabs: strictly 3 primary destinations inside a trip
  // (Admin & Audit move into the drawer so the dock never crams 5 icons!).
  const mobileDockTabs: { href: string; label: string; icon: IconName }[] = slug
    ? [
        { href: `/${slug}`, label: "Itinerary", icon: "calendar" },
        { href: `/${slug}/map`, label: "Map", icon: "map" },
        { href: `/${slug}/costs`, label: "Costs", icon: "wallet" },
      ]
    : isAdmin
      ? [
          { href: "/", label: "Trips", icon: "compass" },
          { href: "/admin", label: "Admin", icon: "shield" },
          { href: "/audit", label: "Audit", icon: "audit" },
        ]
      : user && pathname !== "/"
        ? [
            { href: "/", label: "Trips", icon: "compass" },
            { href: "/account", label: "Account", icon: "userPen" },
          ]
        : [];

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    if (slug && href === `/${slug}`) return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  // Both /{slug} (Itinerary split studio) and /{slug}/map (Map split studio)
  // fill the desktop viewport cleanly without stray global footer scroll.
  const isDesktopStudio = Boolean(
    slug && (pathname === `/${slug}` || pathname === `/${slug}/map`)
  );

  // Close popovers on outside click or Escape.
  useEffect(() => {
    if (!userMenuOpen && !addMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (userMenuOpen && userMenuRef.current && !userMenuRef.current.contains(target)) {
        setUserMenuOpen(false);
      }
      if (addMenuOpen && addMenuRef.current && !addMenuRef.current.contains(target)) {
        setAddMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setUserMenuOpen(false);
        setAddMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [userMenuOpen, addMenuOpen]);

  // Route changes close drawer & menus.
  useEffect(() => {
    setDrawerOpen(false);
    setAddMenuOpen(false);
    setUserMenuOpen(false);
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

  const handleQuickAdd = (kind: "accommodations" | "flights" | "activities" | "transports") => {
    setAddMenuOpen(false);
    if (!slug) return;
    if (pathname === `/${slug}/costs`) {
      window.dispatchEvent(new CustomEvent("open-cost-editor", { detail: { kind } }));
    } else {
      router.push(`/${slug}/costs?add=${kind}`);
    }
  };

  const handleOpenCopilot = () => {
    setAddMenuOpen(false);
    setDrawerOpen(false);
    if (slug && pathname === `/${slug}/map`) {
      // Map page now mounts ChatAssistant too, so open directly!
      openAssistant(true);
      return;
    }
    openAssistant(true);
  };

  // Shared read-only trip views (/share/<token>…) bring their own chrome.
  if (pathname.startsWith("/share")) return <>{children}</>;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-50 border-b border-border/80 bg-background/92 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-none items-center justify-between gap-2 px-4 min-[1536px]:max-w-[1536px] min-[1920px]:max-w-[1920px]">
          {!ready ? (
            <div className="flex items-center gap-2.5">
              <span className="size-9 shrink-0 animate-pulse rounded-xl bg-foreground/10" />
              <span className="flex flex-col gap-1.5">
                <span className="h-3.5 w-32 animate-pulse rounded-full bg-foreground/10" />
                <span className="h-2.5 w-20 animate-pulse rounded-full bg-foreground/10" />
              </span>
            </div>
          ) : (
            <div className="flex min-w-0 items-center gap-2.5">
              <Link
                href="/"
                className="group flex min-w-0 items-center gap-2.5 no-underline"
              >
                <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-accent/10 ring-1 ring-foreground/10 transition-transform duration-200 group-hover:scale-105">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/logo-mark.svg" alt="Trip Planning" className="size-8" />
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
                  <span className="truncate font-mono text-[10px] text-muted/80">
                    {trip ? `${host}/${slug}` : host}
                  </span>
                </span>
              </Link>

              {/* Trip switcher — only inside a trip, when more than one exists */}
              {slug && trips.length > 1 && (
                <select
                  aria-label="Switch trip"
                  value={slug}
                  onChange={(e) => goToTrip(e.target.value)}
                  className="hidden min-h-9 rounded-lg border border-border bg-surface-secondary/70 px-2.5 py-1 text-xs font-medium text-foreground outline-none md:block"
                >
                  {trips.map((t) => (
                    <option key={t.slug} value={t.slug}>
                      {t.title}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {/* Segmented pill nav — only rendered when there are actual tabs! */}
          {ready && desktopTabs.length > 0 && (
            <nav
              aria-label="Primary sections"
              className="hidden items-center gap-0.5 rounded-xl border border-border/75 bg-surface-secondary/80 p-1 sm:flex"
            >
              {desktopTabs.map((t) => {
                const active = isActive(t.href);
                return (
                  <Link
                    key={t.href}
                    href={t.href}
                    className={`relative inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium no-underline transition-colors duration-150 ${
                      active ? "text-foreground" : "text-muted hover:text-foreground"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="active-nav-pill"
                        transition={{ type: "spring", stiffness: 380, damping: 32 }}
                        className="absolute inset-0 rounded-lg bg-surface shadow-sm ring-1 ring-foreground/8"
                      />
                    )}
                    <Icon
                      name={t.icon}
                      className={`relative text-xs ${active ? "text-accent" : "opacity-75"}`}
                    />
                    <span className="relative">{t.label}</span>
                  </Link>
                );
              })}
            </nav>
          )}

          <div className="flex items-center gap-2">
            {/* Overlapping traveler avatars + presence pill */}
            {trip && (trip.assigned_users?.length ?? 0) > 0 && (
              <span className="mr-1 hidden items-center xl:flex">
                <span className="flex -space-x-2">
                  {(trip.assigned_users ?? []).slice(0, 4).map((u, i) =>
                    u.avatarUrl ? (
                      <AssetImage
                        key={u.id ?? i}
                        src={u.avatarUrl}
                        alt={u.fullName}
                        title={u.fullName}
                        width={26}
                        height={26}
                        className="size-6.5 rounded-full object-cover ring-2 ring-background"
                      />
                    ) : (
                      <span
                        key={u.id ?? i}
                        title={u.fullName}
                        className="flex size-6.5 items-center justify-center rounded-full bg-accent/15 text-[10px] font-bold text-accent ring-2 ring-background"
                      >
                        {u.fullName.slice(0, 1).toUpperCase()}
                      </span>
                    )
                  )}
                </span>
                <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-success/12 px-2 py-0.5 text-[10px] font-semibold text-success">
                  <span className="size-1.5 rounded-full bg-success" />
                  {trip.assigned_users?.length} crew
                </span>
              </span>
            )}

            <ThemeToggle className="max-sm:hidden" />

            {/* Share + Quick-Add menu (only inside a genuine trip) */}
            {user && slug && trip && <ShareModal slug={slug} />}

            {editable && slug && trip && (
              <div className="relative hidden md:block" ref={addMenuRef}>
                <button
                  type="button"
                  aria-expanded={addMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setAddMenuOpen((v) => !v)}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-sm font-semibold text-accent-foreground shadow-sm transition hover:opacity-95"
                >
                  <Icon name="plus" className="text-xs" />
                  <span>Add item</span>
                  <Icon
                    name="chevronDown"
                    className={`ml-0.5 text-[10px] opacity-80 transition-transform ${
                      addMenuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {addMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 top-full z-50 mt-2 w-64 overflow-hidden rounded-xl border border-border bg-overlay p-1.5 shadow-xl"
                  >
                    {QUICK_ADD_ITEMS.map((item) => (
                      <button
                        key={item.kind}
                        type="button"
                        role="menuitem"
                        onClick={() => handleQuickAdd(item.kind)}
                        className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-foreground/6"
                      >
                        <span
                          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-xs"
                          style={{
                            backgroundColor: `color-mix(in oklab, ${item.tint} 15%, transparent)`,
                            color: item.tint,
                          }}
                        >
                          <Icon name={item.icon} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-foreground">
                            {item.label}
                          </span>
                          <span className="block truncate text-[11px] text-muted">
                            {item.sub}
                          </span>
                        </span>
                      </button>
                    ))}
                    <div className="my-1 h-px bg-border/70" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleOpenCopilot}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-lg bg-accent/8 px-3 py-2 text-left transition-colors hover:bg-accent/15"
                    >
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-xs text-accent-foreground">
                        <Icon name="sparkles" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-accent">
                          Import with Co-Pilot
                        </span>
                        <span className="block truncate text-[11px] text-muted">
                          Paste link, PDF, photo or text
                        </span>
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {!ready ? (
              <span className="size-9 animate-pulse rounded-full bg-foreground/10" />
            ) : user ? (
              <div className="relative" ref={userMenuRef}>
                <button
                  type="button"
                  aria-label="Account menu"
                  aria-expanded={userMenuOpen}
                  title={user.fullName}
                  onClick={() => setUserMenuOpen((v) => !v)}
                  className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full transition-shadow hover:ring-2 hover:ring-accent/40"
                >
                  {user.avatarUrl ? (
                    <AssetImage
                      src={user.avatarUrl}
                      alt=""
                      width={34}
                      height={34}
                      className="size-8.5 rounded-full object-cover ring-1 ring-foreground/15"
                    />
                  ) : (
                    <span className="flex size-8.5 items-center justify-center rounded-full bg-accent/15 text-sm font-bold text-accent ring-1 ring-foreground/10">
                      {user.fullName.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </button>
                {userMenuOpen && (
                  <div className="absolute right-0 top-full z-50 mt-2 w-60 overflow-hidden rounded-xl border border-border bg-overlay shadow-xl">
                    <div className="border-b border-border/70 px-4 py-3">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {user.fullName}
                      </p>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        {user.username && (
                          <span className="font-mono text-xs text-muted">@{user.username}</span>
                        )}
                        {isAdmin && (
                          <span className="rounded-full bg-accent/12 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent">
                            Admin
                          </span>
                        )}
                      </div>
                    </div>
                    <Link
                      href="/"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-foreground no-underline transition-colors hover:bg-foreground/6"
                    >
                      <Icon name="compass" className="text-muted" /> All trips
                    </Link>
                    <Link
                      href="/account"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-foreground no-underline transition-colors hover:bg-foreground/6"
                    >
                      <Icon name="userPen" className="text-muted" /> My account
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        passkeyState.open();
                      }}
                      className="flex w-full cursor-pointer items-center gap-2.5 px-4 py-2.5 text-left text-sm text-foreground transition-colors hover:bg-foreground/6"
                    >
                      <Icon name="key" className="text-muted" /> Add passkey
                    </button>
                    {isAdmin && (
                      <div className="border-t border-border/70">
                        <Link
                          href="/admin"
                          onClick={() => setUserMenuOpen(false)}
                          className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-foreground no-underline transition-colors hover:bg-foreground/6"
                        >
                          <Icon name="shield" className="text-muted" /> Admin panel
                        </Link>
                        <Link
                          href="/audit"
                          onClick={() => setUserMenuOpen(false)}
                          className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-foreground no-underline transition-colors hover:bg-foreground/6"
                        >
                          <Icon name="audit" className="text-muted" /> Audit log
                        </Link>
                      </div>
                    )}
                    <div className="border-t border-border/70">
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          logout();
                        }}
                        className="flex w-full cursor-pointer items-center gap-2.5 px-4 py-2.5 text-left text-sm text-danger transition-colors hover:bg-danger/8"
                      >
                        <Icon name="signOut" /> Sign out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <>
                <ThemeToggle className="sm:hidden" />
                <Button
                  size="sm"
                  variant="secondary"
                  className="min-h-10 px-3.5"
                  onPress={() => {
                    setLoginView("signin");
                    loginState.open();
                  }}
                >
                  Sign in
                </Button>
              </>
            )}

            {user && (
              <button
                type="button"
                aria-label="Open menu"
                aria-expanded={drawerOpen}
                className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-foreground transition-colors hover:bg-foreground/8 sm:hidden"
                onClick={() => setDrawerOpen(true)}
              >
                <Icon name="bars" className="text-lg" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main
        className={`mx-auto w-full max-w-none flex-1 px-4 ${
          isDesktopStudio
            ? "py-5 pb-28 sm:pb-6 lg:py-4"
            : "py-6 pb-28 sm:py-8 sm:pb-10"
        } min-[1536px]:max-w-[1536px] min-[1920px]:max-w-[1920px]`}
      >
        {children}
      </main>

      <footer className={`mt-6 pb-24 sm:pb-0 ${isDesktopStudio ? "lg:hidden" : ""}`}>
        <div className="hairline-gradient" />
        <p className="px-4 py-5 text-center text-xs text-muted">
          {trip
            ? [
                tripDateLabel(trip),
                (trip.assigned_users ?? []).map((u) => u.fullName).join(", "),
              ]
                .filter(Boolean)
                .join(" · ")
            : "Trip Planning Studio"}
        </p>
      </footer>

      {/* ---------- Clean Mobile Bottom Dock (<sm) ----------
          Max 3 tabs + 1 contextual action (Co-Pilot inside a trip), eliminating
          both 5-tab crowding and floating FAB collisions on mobile. */}
      {!ready ? null : mobileDockTabs.length > 0 && (
        <nav
          aria-label="Primary mobile navigation"
          className="fixed inset-x-3 bottom-0 z-40 mx-auto max-w-md rounded-2xl border border-border/90 bg-surface/96 shadow-xl backdrop-blur-xl sm:hidden"
          style={{ marginBottom: "calc(0.65rem + env(safe-area-inset-bottom))" }}
        >
          <div className="flex h-15 items-center gap-1 px-2">
            {mobileDockTabs.map((t) => {
              const active = isActive(t.href);
              return (
                <Link
                  key={t.href}
                  href={t.href}
                  className={`flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl no-underline transition-colors ${
                    active ? "text-accent" : "text-muted hover:text-foreground"
                  }`}
                >
                  <span
                    className={`flex h-7 w-12 items-center justify-center rounded-full text-sm transition-colors ${
                      active ? "bg-accent-soft text-accent" : ""
                    }`}
                  >
                    <Icon name={t.icon} />
                  </span>
                  <span className="truncate text-[11px] font-semibold leading-none">
                    {t.label}
                  </span>
                </Link>
              );
            })}

            {/* Contextual 4th slot inside a trip: Co-Pilot button for editors, Sign in for guests */}
            {slug && editable ? (
              <button
                type="button"
                onClick={handleOpenCopilot}
                aria-label="Open Co-Pilot booking assistant"
                className="flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-foreground shadow-sm active:scale-95"
              >
                <Icon name="sparkles" className="text-xs" />
                <span>Co-Pilot</span>
              </button>
            ) : !user ? (
              <div className="shrink-0 pl-1 pr-1">
                <Button
                  size="sm"
                  variant="secondary"
                  className="min-h-10"
                  onPress={() => {
                    setLoginView("signin");
                    loginState.open();
                  }}
                >
                  Sign in
                </Button>
              </div>
            ) : null}
          </div>
        </nav>
      )}

      {/* ---------- Mobile slide-over drawer ---------- */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-[1300] sm:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
        >
          <div
            className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="drawer-panel absolute right-0 top-0 flex h-full w-76 max-w-[86vw] flex-col overflow-y-auto border-l border-border bg-background p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="font-display text-xl text-foreground">
                {trip ? trip.title : "Trip Planning"}
              </span>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setDrawerOpen(false)}
                className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-foreground transition-colors hover:bg-foreground/8"
              >
                <Icon name="xmark" className="text-lg" />
              </button>
            </div>

            {slug && trips.length > 1 && (
              <select
                aria-label="Switch trip"
                value={slug}
                onChange={(e) => goToTrip(e.target.value)}
                className="mb-3 min-h-11 rounded-xl border border-border bg-surface px-3 py-2 text-sm text-foreground"
              >
                {trips.map((t) => (
                  <option key={t.slug} value={t.slug}>
                    {t.title}
                  </option>
                ))}
              </select>
            )}

            <div className="flex flex-col gap-1">
              <Link
                href="/"
                onClick={() => setDrawerOpen(false)}
                className={`flex min-h-11 items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium no-underline ${
                  pathname === "/"
                    ? "bg-accent/12 font-semibold text-accent"
                    : "text-foreground hover:bg-foreground/6"
                }`}
              >
                <Icon name="compass" className="w-4 text-center" />
                <span>All trips</span>
              </Link>

              {slug && trip && (
                <>
                  <div className="mt-2 px-3 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
                    {trip.title}
                  </div>
                  {[
                    { href: `/${slug}`, label: "Itinerary", icon: "calendar" as IconName },
                    { href: `/${slug}/map`, label: "Interactive Map", icon: "map" as IconName },
                    { href: `/${slug}/costs`, label: "Costs & Settle Up", icon: "wallet" as IconName },
                  ].map((t) => (
                    <Link
                      key={t.href}
                      href={t.href}
                      onClick={() => setDrawerOpen(false)}
                      className={`flex min-h-11 items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium no-underline ${
                        isActive(t.href)
                          ? "bg-accent/12 font-semibold text-accent"
                          : "text-foreground hover:bg-foreground/6"
                      }`}
                    >
                      <Icon name={t.icon} className="w-4 text-center" />
                      <span>{t.label}</span>
                    </Link>
                  ))}
                  {editable && (
                    <button
                      type="button"
                      onClick={handleOpenCopilot}
                      className="mt-1 flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl bg-accent/10 px-3 py-2.5 text-left text-sm font-semibold text-accent transition hover:bg-accent/18"
                    >
                      <Icon name="sparkles" className="w-4 text-center" />
                      <span>Open Co-Pilot Assistant</span>
                    </button>
                  )}
                </>
              )}

              {isAdmin && (
                <>
                  <div className="mt-3 px-3 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
                    Administration
                  </div>
                  <Link
                    href="/admin"
                    onClick={() => setDrawerOpen(false)}
                    className={`flex min-h-11 items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium no-underline ${
                      isActive("/admin")
                        ? "bg-accent/12 font-semibold text-accent"
                        : "text-foreground hover:bg-foreground/6"
                    }`}
                  >
                    <Icon name="shield" className="w-4 text-center" />
                    <span>Admin panel</span>
                  </Link>
                  <Link
                    href="/audit"
                    onClick={() => setDrawerOpen(false)}
                    className={`flex min-h-11 items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium no-underline ${
                      isActive("/audit")
                        ? "bg-accent/12 font-semibold text-accent"
                        : "text-foreground hover:bg-foreground/6"
                    }`}
                  >
                    <Icon name="audit" className="w-4 text-center" />
                    <span>Audit log</span>
                  </Link>
                </>
              )}
            </div>

            <div className="mt-4 flex min-h-11 items-center justify-between rounded-xl border border-border bg-surface px-3.5 py-2">
              <span className="text-sm font-medium text-foreground">Appearance</span>
              <ThemeToggle />
            </div>

            <div className="mt-auto pt-4">
              {user ? (
                <div className="flex flex-col gap-1 border-t border-border pt-3">
                  <div className="flex items-center gap-2.5 px-2 py-1.5">
                    {user.avatarUrl ? (
                      <AssetImage
                        src={user.avatarUrl}
                        alt=""
                        width={34}
                        height={34}
                        className="size-8.5 rounded-full object-cover ring-1 ring-foreground/15"
                      />
                    ) : (
                      <span className="flex size-8.5 items-center justify-center rounded-full bg-accent/15 text-sm font-bold text-accent">
                        {user.fullName.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-foreground">
                        {user.fullName}
                      </span>
                      <span className="block truncate font-mono text-[11px] text-muted">
                        {user.username ? `@${user.username}` : ""}
                        {isAdmin ? " · Admin" : ""}
                      </span>
                    </span>
                  </div>
                  <Link
                    href="/account"
                    onClick={() => setDrawerOpen(false)}
                    className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm text-foreground no-underline transition-colors hover:bg-foreground/6"
                  >
                    <Icon name="userPen" className="w-4 text-center text-muted" /> My account
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      passkeyState.open();
                    }}
                    className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm text-foreground transition-colors hover:bg-foreground/6"
                  >
                    <Icon name="key" className="w-4 text-center text-muted" /> Add passkey
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      logout();
                    }}
                    className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm text-danger transition-colors hover:bg-danger/8"
                  >
                    <Icon name="signOut" className="w-4 text-center" /> Sign out
                  </button>
                </div>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  fullWidth
                  className="min-h-11"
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
      <SharedPhotoAssign />
      <ChatAssistant />
    </div>
  );
}
