"use client";

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { TRIP_ICONS } from "@/lib/icons";
import { prefGet, prefSet } from "@/lib/consent";

/**
 * Light/Dark theme toggle. Syncs across all mounted instances (desktop header,
 * mobile drawer, /account preferences) via a window custom event and persists
 * to localStorage("tp-theme").
 */

const THEME_EVENT = "tp-theme-change";

export function applyTheme(theme: "light" | "dark") {
  const el = document.documentElement;
  el.classList.toggle("dark", theme === "dark");
  el.setAttribute("data-theme", theme);
  // Persisted on the device only when the user consented to preference storage.
  prefSet("tp-theme", theme);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: theme }));
  }
}

export function currentTheme(): "light" | "dark" {
  if (typeof window === "undefined") return "light";
  const stored = prefGet("tp-theme");
  if (stored === "light" || stored === "dark") return stored;
  const attr = document.documentElement.getAttribute("data-theme");
  if (attr === "light" || attr === "dark") return attr;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export default function ThemeToggle({ className = "" }: { className?: string }) {
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    setTheme(currentTheme());
    const onSync = (e: Event) => {
      const next = (e as CustomEvent).detail;
      if (next === "light" || next === "dark") setTheme(next);
    };
    window.addEventListener(THEME_EVENT, onSync);
    return () => window.removeEventListener(THEME_EVENT, onSync);
  }, []);

  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    applyTheme(next);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      className={`flex size-9 cursor-pointer items-center justify-center rounded-full border border-border bg-surface-secondary/70 text-foreground/80 transition-colors hover:border-accent/40 hover:bg-surface-secondary hover:text-foreground ${className}`}
    >
      <FontAwesomeIcon
        icon={theme === "dark" ? TRIP_ICONS.themeLight : TRIP_ICONS.themeDark}
        className="text-sm"
      />
    </button>
  );
}
