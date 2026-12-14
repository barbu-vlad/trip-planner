"use client";

/**
 * Fixed, non-interactive backdrop. Material 3 keeps canvases calm: a flat
 * #F8F9FA-style background with a whisper of primary tint at the top (the
 * way Google apps tint the area under the app bar). Purely decorative.
 */
export default function AuroraBackground() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      {/* Flat canvas */}
      <div className="absolute inset-0 bg-background" />
      {/* Very subtle primary tint fading down from the app bar */}
      <div
        className="absolute inset-x-0 top-0 h-64 opacity-[0.05] dark:opacity-[0.08]"
        style={{
          background: "linear-gradient(to bottom, var(--accent), transparent)",
        }}
      />
    </div>
  );
}