/**
 * Tiny event bus connecting the trip header, mobile dock, and map to the
 * Booking Assistant (Co-Pilot): allows opening/toggling the panel from any
 * toolbar button or seeding it with a pre-filled prompt + attachments.
 */

export interface AssistantSeed {
  /** Pre-filled message placed in the assistant input (not sent yet). Empty opens the panel as-is. */
  text?: string;
  /** Photos attached to the input as data URLs. */
  images?: string[];
  /** PDFs attached to the input. */
  pdfs?: { name: string; dataUrl: string }[];
  /** Toggle open/closed if no text is provided. */
  toggle?: boolean;
}

type Handler = (seed: AssistantSeed) => void;

let handler: Handler | null = null;

/** ChatAssistant registers here on mount; returns an unregister function. */
export function onAssistantSeed(fn: Handler): () => void {
  handler = fn;
  return () => {
    if (handler === fn) handler = null;
  };
}

/** Fire a seed at the mounted assistant (no-op when none is mounted). */
export function seedAssistant(
  text: string,
  images?: string[],
  pdfs?: { name: string; dataUrl: string }[]
): void {
  handler?.({ text, images, pdfs });
}

/** Open (or toggle) the Booking Assistant from the header or mobile bottom dock. */
export function openAssistant(toggle = false): void {
  handler?.({ toggle });
}
