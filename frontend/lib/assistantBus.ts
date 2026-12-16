/**
 * Tiny event bus connecting the trip map to the chat assistant: the map
 * (search result or a clicked point) seeds the assistant with a ready-made
 * message ("add an activity here…") and opens the panel, so the user only
 * has to attach photos / add details and confirm the proposal.
 *
 * Only one ChatAssistant is mounted per page, so a single handler slot is
 * enough — no full pub/sub needed.
 */

export interface AssistantSeed {
  /** Pre-filled message placed in the assistant input (not sent yet). */
  text: string;
  /** Photos attached to the input as data URLs (e.g. a photo shared into
   *  the PWA that should become a NEW item's picture). */
  images?: string[];
  /** PDFs attached to the input (booking confirmations shared into the PWA). */
  pdfs?: { name: string; dataUrl: string }[];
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