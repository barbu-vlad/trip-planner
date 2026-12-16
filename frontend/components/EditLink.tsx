"use client";

import { Icon } from "@/components/Icon";

/**
 * "Edit" affordance for itinerary cards.
 *
 * Instead of an always-visible pencil glyph, a compact labelled pill that
 * fades in when the parent card is hovered (desktop) and stays visible on
 * touch/small screens where hover doesn't exist. The pill also reveals
 * itself on keyboard focus so it stays reachable without a mouse.
 *
 * The parent element must carry the `group` class for the hover reveal.
 */
export default function EditLink({
  href,
  className = "",
}: {
  href: string;
  /** Extra classes (e.g. spacing) merged onto the pill. */
  className?: string;
}) {
  return (
    <a
      href={href}
      // Cards toggle on click — don't let the link bubble into the toggle.
      onClick={(e) => e.stopPropagation()}
      title="Edit this item on the costs page"
      aria-label="Edit this item on the costs page"
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-foreground/12 bg-background/70 px-2.5 py-1 text-xs font-medium text-muted backdrop-blur-sm transition-[opacity,border-color,background-color,color] duration-200 hover:border-foreground/30 hover:bg-foreground/6 hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-accent sm:opacity-0 sm:group-hover:opacity-100 ${className}`}
    >
      Edit
      <Icon name="edit" className="-mr-0.5 text-[11px]" />
    </a>
  );
}