/**
 * Central React Query cache keys. Every query/mutation references these so
 * invalidation never drifts from the keys used for fetching.
 */
export const qk = {
  /** Trip list — private to the signed-in user (admin sees all). */
  trips: (userId?: number | null) => ["trips", userId ?? "anon"] as const,
  /** All four cost entities of one trip (accommodations/flights/...). */
  tripData: (slug: string) => ["trip-data", slug] as const,
  /** Cost summary + per-person split of one trip. */
  summary: (slug: string) => ["summary", slug] as const,
  /** Exchange rates (public, effectively static for a session). */
  rates: ["rates"] as const,
  /** Admin: user list. */
  adminUsers: ["admin-users"] as const,
  /** Admin: audit log. */
  audit: (limit: number) => ["audit", limit] as const,
};