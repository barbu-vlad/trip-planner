"use client";

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { TRIP_ICONS } from "@/lib/icons";

/**
 * Light/Dark theme toggle (revamp kit: faSun / faMoon in the top nav).
 * The choice lives in localStorage and is applied to <html> as both the
 * `.dark` class (existing Tailwind dark: variant hook) and the
 * `data-theme` attribute (kit convention) — the map tiles watch for it.
 */

export function applyTheme(theme: "light" | "dark") {
  const el = document.documentElement;
  el.classList.toggle("dark", theme === "dark");
  el.setAttribute("data-theme", theme);
}

export function currentTheme(): "light" | "dark" {
  try {
    const stored = localStorage.getItem("tp-theme");
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    /* private mode */
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export default function ThemeToggle({ className = "" }: { className?: string }) {
  const [theme, setTheme] = useState<"light" | "dark">("light");

  // Sync with whatever the no-flash script (or a previous session) applied.
  useEffect(() => {
    setTheme(currentTheme());
  }, []);

  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    applyTheme(next);
    try {
      localStorage.setItem("tp-theme", next);
    } catch {
      /* private mode */
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      title={theme === "dark" ? "Light mode" : "Dark mode"}
      className={`flex size-9 cursor-pointer items-center justify-center rounded-full border border-foreground/10 bg-foreground/5 text-foreground/70 transition-colors hover:bg-foreground/10 hover:text-foreground ${className}`}
    >
      <FontAwesomeIcon icon={theme === "dark" ? TRIP_ICONS.themeLight : TRIP_ICONS.themeDark} className="text-sm" />
    </button>
  );
}