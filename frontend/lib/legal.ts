/**
 * Single source of truth for the legal pages (/privacy, /cookies, /terms).
 *
 * ⚠️  FILL IN the values marked TODO before going live — they are rendered
 * verbatim in the policies. Bump `lastUpdated` (and `CONSENT_VERSION` in
 * lib/consent.ts if the cookie categories change) whenever you edit them.
 */
export const LEGAL = {
  /** Name of the person or company operating the service (data controller). */
  controllerName: "TODO: Your full legal name or company name",
  /** Registered / postal address of the controller. */
  controllerAddress: "TODO: Street, number, city, postal code, country",
  /** Company registration number / VAT ID, if a company. Leave "" if none. */
  registrationId: "",
  /** Contact address for privacy requests (access, erasure, …). */
  contactEmail: "TODO: privacy@your-domain.org",
  /** Data Protection Officer, if you appointed one. Leave "" if none. */
  dpoEmail: "",
  /** Public site URL (shown in the policies). */
  siteUrl: "https://trip.isabar.org",
  siteName: "Trip Planner",
  /** Country whose law governs the Terms (and whose courts are competent). */
  governingCountry: "Romania",
  /** Supervisory authority users can complain to (change to match the controller's country). */
  authorityName: "Autoritatea Națională de Supraveghere a Prelucrării Datelor cu Caracter Personal (ANSPDCP)",
  authorityUrl: "https://www.dataprotection.ro",
  /** ISO date the policies were last changed. */
  lastUpdated: "2026-12-17",
} as const;

export const isPlaceholder = (v: string) => v.startsWith("TODO");
