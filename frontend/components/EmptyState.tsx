import { useMemo, type ReactNode } from "react";
import { ICONS, Icon, type IconName } from "@/components/Icon";

/**
 * Placeholder shown when a tab / section has no entries of its type.
 *
 * The panel paints a soft "image" background: the type's glyph scattered
 * across a tile, tinted with the feature colour (same palette as the
 * timeline bullets), behind a centred caption. Pure SVG data-URI, so it
 * works in both light and dark themes without an extra asset.
 */
export function EmptyState({
  icon,
  color = "#64748B",
  title,
  hint,
  action,
}: {
  icon: IconName;
  /** Feature tint (e.g. TIMELINE_STYLE.flight.color). */
  color?: string;
  /** Main line, e.g. "No flights yet". */
  title: string;
  /** Optional smaller explanation below the title. */
  hint?: ReactNode;
  /** Optional call to action (e.g. an "+ Add" button). */
  action?: ReactNode;
}) {
  const bg = useMemo(() => {
    const def = ICONS[icon];
    const [w, h, , , path] = def.icon;
    const d = Array.isArray(path) ? path.join(" ") : path;
    const tile = 240;
    // Scattered glyphs at varied size/rotation — a calm wallpaper, not a grid.
    const glyph = (
      x: number,
      y: number,
      target: number,
      rot: number,
      opacity: number
    ) => {
      const s = target / h;
      return (
        `<g fill='${color}' opacity='${opacity}' transform='translate(${x} ${y}) scale(${s.toFixed(3)}) rotate(${rot} ${w / 2} ${h / 2})'><path d='${d}'/></g>`
      );
    };
    const svg =
      `<svg xmlns='http://www.w3.org/2000/svg' width='${tile}' height='${tile}' viewBox='0 0 ${tile} ${tile}'>` +
      glyph(16, 20, 46, -18, 0.08) +
      glyph(150, 8, 30, 14, 0.06) +
      glyph(88, 96, 54, 8, 0.05) +
      glyph(8, 150, 30, -10, 0.06) +
      glyph(176, 140, 44, 20, 0.08) +
      glyph(96, 196, 26, -24, 0.05) +
      `</svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  }, [icon, color]);

  return (
    <div
      className="relative flex flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border border-dashed border-foreground/15 px-6 py-12 text-center"
      style={{ backgroundImage: bg }}
      role="status"
    >
      {/* Soft veil so the caption stays readable over the pattern. */}
      <span
        aria-hidden
        className="absolute inset-0 bg-background/55 dark:bg-background/45"
      />
      <span
        className="relative flex size-12 items-center justify-center rounded-full text-lg"
        style={{ backgroundColor: `${color}22`, color }}
      >
        <Icon name={icon} />
      </span>
      <p className="relative font-display text-base font-semibold">{title}</p>
      {hint && <p className="relative max-w-sm text-sm text-muted">{hint}</p>}
      {action && <div className="relative mt-2">{action}</div>}
    </div>
  );
}