"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Vertical scroll area with a hidden scrollbar and gradient scroll shadows
 * (top/bottom) that appear while there is more content in that direction.
 * On <lg the container is plain (page scrolls as before); the internal
 * scrolling + fades only engage at lg+, where the itinerary workspace fills
 * the remaining viewport height.
 */
export default function ScrollFade({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrolledDown, setScrolledDown] = useState(false);
  const [moreBelow, setMoreBelow] = useState(false);

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const overflows = el.scrollHeight > el.clientHeight + 4;
    setScrolledDown(overflows && el.scrollTop > 4);
    setMoreBelow(overflows && el.scrollTop + el.clientHeight < el.scrollHeight - 4);
  }, []);

  useEffect(() => {
    update();
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    // Content can grow (accordion expand, filter changes) without scrolling.
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [update]);

  return (
    <div className={`relative lg:flex lg:min-h-0 lg:flex-col ${className}`}>
      <div
        ref={ref}
        onScroll={update}
        className="no-scrollbar lg:min-h-0 lg:flex-1 lg:overflow-y-auto"
      >
        {children}
      </div>
      <div
        aria-hidden
        className={`scroll-fade-top hidden lg:block ${scrolledDown ? "opacity-100" : "opacity-0"}`}
      />
      <div
        aria-hidden
        className={`scroll-fade-bottom hidden lg:block ${moreBelow ? "opacity-100" : "opacity-0"}`}
      />
    </div>
  );
}