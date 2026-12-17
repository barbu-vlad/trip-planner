"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

/**
 * Wraps content in a subtle scroll-triggered reveal. Uses a 1% intersection
 * threshold (so tall cards/tables always trigger), caps stagger delays so
 * large lists never stay dim, and includes a fallback timer so items inside
 * tabs or masonry columns are guaranteed to become visible.
 */
export default function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cappedDelay = Math.min(Math.max(0, delay), 220);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const show = () => el.classList.add("is-visible");

    if (typeof IntersectionObserver === "undefined") {
      show();
      return;
    }

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting || entry.intersectionRatio > 0) {
            show();
            io.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.01, rootMargin: "60px 0px 60px 0px" }
    );
    io.observe(el);

    // Fallback: guarantee visibility even when mounted inside tabs or columns
    // whose layout settles asynchronously.
    const fallback = window.setTimeout(show, 650 + cappedDelay);

    return () => {
      io.disconnect();
      window.clearTimeout(fallback);
    };
  }, [cappedDelay]);

  return (
    <div
      ref={ref}
      className={`reveal ${className}`}
      style={
        cappedDelay
          ? ({ "--reveal-delay": `${cappedDelay}ms` } as CSSProperties)
          : undefined
      }
    >
      {children}
    </div>
  );
}
