"use client";

import { useState, type ReactNode } from "react";
import { Card, Chip } from "@heroui/react";
import AssetImage from "@/components/AssetImage";
import EditLink from "@/components/EditLink";
import { Icon, type IconName } from "./Icon";
import { chipTint } from "./TimelineBullet";

/** Category labels are stored lowercase ("nature", "sight"…); always show
 *  them with a capital first letter for a consistent look. */
const capLabel = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/**
 * Collapsible timeline card used by the itinerary page.
 *
 * Collapsed: one compact row (category chip, title, chips, small thumbnail
 * when a photo exists). Expanded: full-width photo with credit line + body.
 *
 * The expand/collapse animates via the CSS grid-rows 0fr→1fr trick, so the
 * height eases smoothly without measuring the content in JS.
 */
export function TimelineAccordion({
  category,
  title,
  subtitle,
  chips,
  image,
  imageCredit,
  photoSlot,
  updated,
  defaultOpen = false,
  editHref,
  accent,
  children,
}: {
  /** Category label shown as a Chip at the top-left of the card — the icon
   *  lives on the timeline bullet now, so the label stays text-only. */
  category?: { label: string };
  title: ReactNode;
  subtitle?: ReactNode;
  chips?: ReactNode;
  image?: string | null;
  imageCredit?: ReactNode;
  /** Editors: click/drop-to-upload placeholder shown where the photo would
   *  be (collapsed thumbnail + expanded figure) when there is no image. */
  photoSlot?: ReactNode;
  /** "Updated by X · date" caption shown at the bottom of the expanded card. */
  updated?: string | null;
  defaultOpen?: boolean;
  /** When set, shows an "Edit" pill in the header (revealed on hover). */
  editHref?: string;
  /** Category colour (same as the timeline bullet) — draws a matching hairline
   *  border around the card so entry and bullet read as one unit. */
  accent?: string | null;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <Card
      // `.tl-card` (globals.css): shadow-first surface — hairline inner
      // highlight + ambient shadows at rest, lift + accent halo + sheen on
      // hover. No hard border.
      // `p-0! gap-0!` cancels HeroUI's default `.card { p-4; gap-3 }` — the
      // layouts below own their padding, so the card isn't double-padded.
      className="tl-card group cursor-pointer overflow-hidden p-0! gap-0!"
      // Hairline border in the category colour + a 4px left accent stripe
      // (the card archetypes of the 2026 kit: flight / stay / drive / activity
      // each announce their category at a glance).
      style={
        accent
          ? {
              border: `1px solid color-mix(in srgb, ${accent} 45%, transparent)`,
              borderLeft: `4px solid ${accent}`,
            }
          : undefined
      }
      // The whole card surface toggles the panel; the inner button only
      // provides the accessible control (its clicks bubble up here).
      onClick={() => setOpen((o) => !o)}
    >
      {/* Category label: text-only Chip tinted in the category colour — the
          icon lives on the timeline bullet next to the card (no duplication). */}
      {category && (
        <div className="px-2.5 pt-2 sm:hidden">
          <Chip
            size="sm"
            variant="soft"
            style={accent ? chipTint(accent) : undefined}
            className={`rounded-lg ${accent ? "border" : ""}`}
          >
            {capLabel(category.label)}
          </Chip>
        </div>
      )}

      {/* Shared header fragments — rendered by both layouts below. The
          category icon lives in the top-left chip now, so the title row has
          no icon tile of its own. */}
      {(() => {
        const chevron = (
          <span
            aria-hidden
            className={`flex size-7 shrink-0 items-center justify-center rounded-full text-sm text-muted transition-all duration-300 ${
              open ? "rotate-180 bg-accent/12 text-accent" : "group-hover:bg-foreground/8"
            }`}
          >
            <Icon name="chevronDown" />
          </span>
        );
        return (
          <>
            {/* ---------- Mobile (<sm): stacked card layout ----------
                Title owns its own row (wraps to two lines instead of being
                truncated away), chips + edit share a footer row. The
                thumbnail is dropped here — the photo appears when the card
                is expanded. */}
            <div className="sm:hidden">
              <button
                type="button"
                aria-expanded={open}
                className="flex w-full cursor-pointer items-start gap-2.5 p-2.5 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 font-semibold leading-snug">{title}</span>
                  {subtitle && (
                    <span className="mt-0.5 block text-sm leading-snug text-muted">
                      {subtitle}
                    </span>
                  )}
                </span>
                <span className="mt-0.5">{chevron}</span>
              </button>
              {/* Edit moved into the expanded content — the collapsed card
                  stays clean (chips only). */}
              {chips && (
                <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5">
                  <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                    {chips}
                  </span>
                </div>
              )}
            </div>

            {/* ---------- Desktop (≥sm): single compact row ----------
                The card row IS the whole card (no separate chip band), so the
                status chip / edit pill / chevron sit at the vertical centre of
                the card rather than lining up with the title. */}
            <div className="hidden w-full items-center gap-2 sm:flex">
              <button
                type="button"
                aria-expanded={open}
                // No thumbnail on image-less cards — a touch more breathing
                // room so the row doesn't feel squashed (image cards are
                // already tall from the 4.5rem photo). Mobile keeps p-2.5.
                className={`flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left ${
                  image || photoSlot ? "px-2 py-1.5" : "px-3 py-3"
                }`}
              >
                <span className="min-w-0 flex-1">
                  {category && (
                    <Chip
                      size="sm"
                      variant="soft"
                      style={accent ? chipTint(accent) : undefined}
                      className={`mb-1 rounded-lg ${accent ? "border" : ""}`}
                    >
                      {capLabel(category.label)}
                    </Chip>
                  )}
                  <span className="block truncate font-semibold">{title}</span>
                  {subtitle && (
                    <span className="mt-0.5 block truncate text-sm text-muted">
                      {subtitle}
                    </span>
                  )}
                </span>
              </button>
              {chips && (
                <span className="flex shrink-0 items-center gap-1.5">{chips}</span>
              )}
              {/* Edit moved into the expanded content — see below. */}
              {/* Thumbnail sits at the END of the card — right before the
                  chevron — so every card's photo lines up in one column on
                  the right edge. It's its own toggle button (it sits outside
                  the main row button). */}
              {(image || photoSlot) && (
                <button
                  type="button"
                  aria-expanded={open}
                  aria-label={open ? "Collapse card" : "Expand card"}
                  onClick={() => setOpen((o) => !o)}
                  // Photo cards: the frame border sits flush on the button
                  // edge. Add-photo cards: the margin goes OUTSIDE the frame
                  // border (the ring lives on the inset span below), so the
                  // border wraps the dotted control with breathing room
                  // around the border itself.
                  className={`h-[4.5rem] w-28 shrink-0 cursor-pointer ${
                    image
                      ? "overflow-hidden rounded-xl ring-1 ring-foreground/10"
                      : ""
                  }`}
                >
                  {image ? (
                    <AssetImage
                      src={image}
                      alt=""
                      width={112}
                      height={72}
                      className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-110"
                    />
                  ) : (
                    <span className="m-1.5 block h-[calc(100%-0.75rem)] w-[calc(100%-0.75rem)] overflow-hidden rounded-xl ring-1 ring-foreground/10">
                      {photoSlot}
                    </span>
                  )}
                </button>
              )}
              <span className="mr-2 shrink-0">{chevron}</span>
            </div>
          </>
        );
      })()}

      {/* Smooth height animation: grid row eases between 0fr and 1fr;
          the .acc-panel CSS delays `visibility:hidden` until the collapse
          finishes so collapsed cards leave the a11y tree and tab order. */}
      <div className={`acc-panel ${open ? "open" : ""}`}>
        <div className="overflow-hidden">
          <div
            className="border-t border-foreground/10 px-2.5 py-2"
            // Clicks on links/buttons inside the expanded content (photo
            // credit, booking URL…) open their target without collapsing
            // the card — every other click still toggles via the card.
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("a, button")) e.stopPropagation();
            }}
          >
            {/* Two-column on desktop: photo left, text right. Stacked on
                mobile (photo on top, full width). */}
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:gap-3.5">
              {image ? (
                <figure className="w-full shrink-0 sm:w-[55%] sm:max-w-[480px]">
                  {/* Keep the photo's original aspect ratio; the column caps
                      its width so it never dominates the card. next/image's
                      optimizer resizes by width only, so the source aspect
                      ratio is preserved. `sizes` mirrors the column widths. */}
                  <span className="block overflow-hidden rounded-xl ring-1 ring-foreground/10">
                    <AssetImage
                      src={image}
                      alt={typeof title === "string" ? title : ""}
                      width={1200}
                      height={800}
                      sizes="(max-width: 640px) 90vw, 480px"
                      className="h-auto w-full animate-fade-in"
                    />
                  </span>
                  {imageCredit && (
                    <figcaption className="mt-1 text-[11px] text-muted/80">
                      {imageCredit}
                    </figcaption>
                  )}
                </figure>
              ) : (
                photoSlot && (
                  <div className="h-44 w-full shrink-0 overflow-hidden rounded-xl sm:w-[55%] sm:max-w-[480px]">
                    {photoSlot}
                  </div>
                )
              )}
              <div className="min-w-0 flex-1">
                {children}
                {/* The edit action lives here now (removed from the collapsed
                    title row) — right-aligned above the "updated by" line. */}
                {editHref && (
                  <div className="mt-2 flex justify-end">
                    <EditLink href={editHref} />
                  </div>
                )}
                {updated && (
                  <div className="mt-2 border-t border-foreground/8 pt-1.5 text-right text-[11px] text-muted/80">
                    {updated}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
