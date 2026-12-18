"use client";

import { useState, type ReactNode } from "react";
import { Card, Chip } from "@heroui/react";
import AssetImage from "@/components/AssetImage";
import EditLink from "@/components/EditLink";
import { Icon } from "./Icon";
import { chipTint } from "./TimelineBullet";

const capLabel = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/**
 * Collapsible timeline card used by the itinerary page.
 *
 * Collapsed: one compact row (category chip, title, metadata chips, and a clean
 * thumbnail ONLY when an actual photo exists — no nested/duplicate upload boxes).
 * Expanded: photo (or single upload dropzone when editable) + details + edit link.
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
  onDelete,
  accent,
  children,
}: {
  category?: { label: string };
  title: ReactNode;
  subtitle?: ReactNode;
  chips?: ReactNode;
  image?: string | null;
  imageCredit?: ReactNode;
  photoSlot?: ReactNode;
  updated?: string | null;
  defaultOpen?: boolean;
  editHref?: string;
  onDelete?: () => void;
  accent?: string | null;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <Card
      className="tl-card group cursor-pointer overflow-hidden p-0! gap-0!"
      style={
        accent
          ? {
              border: `1px solid color-mix(in srgb, ${accent} 42%, transparent)`,
              borderLeft: `4px solid ${accent}`,
            }
          : undefined
      }
      onClick={() => setOpen((o) => !o)}
    >
      {category && (
        <div className="px-3 pt-2.5 sm:hidden">
          <Chip
            size="sm"
            variant="soft"
            style={accent ? chipTint(accent) : undefined}
            className={`rounded-md ${accent ? "border" : ""}`}
          >
            {capLabel(category.label)}
          </Chip>
        </div>
      )}

      {(() => {
        const chevron = (
          <span
            aria-hidden
            className={`flex size-8 shrink-0 items-center justify-center rounded-full text-xs text-muted transition-all duration-300 ${
              open ? "rotate-180 bg-accent/12 text-accent" : "group-hover:bg-foreground/8"
            }`}
          >
            <Icon name="chevronDown" />
          </span>
        );

        const deleteBtn = onDelete ? (
          <button
            type="button"
            aria-label={typeof title === "string" ? `Delete ${title}` : "Delete item"}
            title="Delete"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-xs text-muted/60 transition-colors hover:bg-danger/10 hover:text-danger"
          >
            <Icon name="trash" />
          </button>
        ) : null;

        return (
          <>
            {/* ---------- Mobile (<sm): clean stacked header ---------- */}
            <div className="sm:hidden">
              <div className="flex w-full items-start gap-1.5 px-3 py-2.5">
                <button
                  type="button"
                  aria-expanded={open}
                  className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 text-left focus:outline-none"
                >
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 font-semibold leading-snug text-foreground">
                      {title}
                    </span>
                    {subtitle && (
                      <span className="mt-0.5 block text-xs leading-snug text-muted">
                        {subtitle}
                      </span>
                    )}
                  </span>
                  {image && (
                    <span className="h-12 w-16 shrink-0 overflow-hidden rounded-lg ring-1 ring-foreground/10">
                      <AssetImage
                        src={image}
                        alt=""
                        width={80}
                        height={60}
                        className="h-full w-full object-cover"
                      />
                    </span>
                  )}
                </button>
                {deleteBtn && <span className="mt-0.5">{deleteBtn}</span>}
                <span className="mt-0.5">{chevron}</span>
              </div>
              {chips && (
                <div
                  className="flex items-center justify-between gap-2 px-3 pb-2.5"
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("button, [role='combobox']")) {
                      e.stopPropagation();
                    }
                  }}
                >
                  <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                    {chips}
                  </span>
                </div>
              )}
            </div>

            {/* ---------- Desktop (≥sm): compact single-row header ---------- */}
            <div className="hidden w-full items-center gap-2.5 pr-2.5 sm:flex">
              <button
                type="button"
                aria-expanded={open}
                className={`flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left focus:outline-none ${
                  image ? "px-3 py-2" : "px-3 py-2.5"
                }`}
              >
                <span className="min-w-0 flex-1">
                  {category && (
                    <Chip
                      size="sm"
                      variant="soft"
                      style={accent ? chipTint(accent) : undefined}
                      className={`mb-1 rounded-md ${accent ? "border" : ""}`}
                    >
                      {capLabel(category.label)}
                    </Chip>
                  )}
                  <span className="block truncate text-sm font-semibold text-foreground">
                    {title}
                  </span>
                  {subtitle && (
                    <span className="mt-0.5 block truncate text-xs text-muted">
                      {subtitle}
                    </span>
                  )}
                </span>
              </button>

              {chips && (
                <span
                  className="flex shrink-0 items-center gap-1.5"
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("button, [role='combobox']")) {
                      e.stopPropagation();
                    }
                  }}
                >
                  {chips}
                </span>
              )}

              {image && (
                <span className="my-1.5 h-14 w-22 shrink-0 overflow-hidden rounded-lg ring-1 ring-foreground/10">
                  <AssetImage
                    src={image}
                    alt=""
                    width={96}
                    height={64}
                    className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-105"
                  />
                </span>
              )}

              {deleteBtn}
              {chevron}
            </div>
          </>
        );
      })()}

      {/* ---------- Expanded details & single photo/upload slot ---------- */}
      <div className={`acc-panel ${open ? "open" : ""}`}>
        <div className="overflow-hidden">
          <div
            className="border-t border-border/80 px-3 py-3"
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("a, button, input, [role='button']")) {
                e.stopPropagation();
              }
            }}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
              {image ? (
                <figure className="w-full shrink-0 sm:w-[48%] sm:max-w-[420px]">
                  <span className="block overflow-hidden rounded-xl ring-1 ring-foreground/10">
                    <AssetImage
                      src={image}
                      alt={typeof title === "string" ? title : ""}
                      width={1200}
                      height={800}
                      sizes="(max-width: 640px) 90vw, 420px"
                      className="h-auto max-h-64 w-full object-cover animate-fade-in"
                    />
                  </span>
                  {imageCredit && (
                    <figcaption className="mt-1 text-[11px] text-muted/85">
                      {imageCredit}
                    </figcaption>
                  )}
                </figure>
              ) : (
                photoSlot && (
                  <div className="h-36 w-full shrink-0 overflow-hidden rounded-xl sm:w-52">
                    {photoSlot}
                  </div>
                )
              )}
              <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                <div>{children}</div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
                  <span className="text-[11px] text-muted/85">{updated ?? ""}</span>
                  {editHref && <EditLink href={editHref} />}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
