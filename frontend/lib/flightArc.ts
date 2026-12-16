/**
 * Flight arcs for the trip map.
 *
 * Flights carry no coordinates — just a free-form route string ("OTP-LHR",
 * "Departure → Edinburgh (EDI)"). This module resolves the two endpoints of
 * each flight to real coordinates so the map can draw a dotted great-circle
 * style arch between them, and keeps the map's default focus on the
 * destination (the arch endpoints never join the fitBounds set).
 */

/**
 * The trip's home airport — where "Departure"/"Return" placeholders in a
 * route string point to. The itinerary already hardcodes the destination
 * airport (see AIRPORT in useRouteLegs); this is the same idea for the
 * origin. Edit if a trip starts elsewhere, or simply put the IATA codes in
 * the flight's route text ("OTP → Edinburgh (EDI)") to override.
 */
export const HOME_AIRPORT = {
  code: "OTP",
  name: "Henri Coandă International (OTP)",
  lat: 44.5711,
  lng: 26.1021,
};

/** IATA code → coordinates for the airports this app is likely to see.
 *  Unknown codes simply don't draw an arc (no network geocoding). */
const IATA: Record<string, { lat: number; lng: number }> = {
  OTP: { lat: 44.5711, lng: 26.1021 }, // Bucharest Otopeni
  BBU: { lat: 44.5032, lng: 26.1211 }, // Bucharest Băneasa
  CLJ: { lat: 46.7852, lng: 23.6862 }, // Cluj-Napoca
  EDI: { lat: 55.95, lng: -3.3725 }, // Edinburgh
  GLA: { lat: 55.8642, lng: -4.4331 }, // Glasgow
  LHR: { lat: 51.47, lng: -0.4543 }, // London Heathrow
  LGW: { lat: 51.1537, lng: -0.1821 }, // London Gatwick
  STN: { lat: 51.885, lng: 0.235 }, // London Stansted
  LTN: { lat: 51.8747, lng: -0.3683 }, // London Luton
  MAN: { lat: 53.3637, lng: -2.275 }, // Manchester
  AMS: { lat: 52.3105, lng: 4.7683 }, // Amsterdam Schiphol
  CDG: { lat: 49.0097, lng: 2.5479 }, // Paris Charles de Gaulle
  ORY: { lat: 48.7262, lng: 2.3652 }, // Paris Orly
  BRU: { lat: 50.9014, lng: 4.4844 }, // Brussels
  FCO: { lat: 41.8003, lng: 12.2389 }, // Rome Fiumicino
  MXP: { lat: 45.6306, lng: 8.7281 }, // Milan Malpensa
  VCE: { lat: 45.5053, lng: 12.3519 }, // Venice
  BCN: { lat: 41.2974, lng: 2.0833 }, // Barcelona
  MAD: { lat: 40.4983, lng: -3.5676 }, // Madrid Barajas
  LIS: { lat: 38.7756, lng: -9.1354 }, // Lisbon
  DUB: { lat: 53.4264, lng: -6.2499 }, // Dublin
  OPO: { lat: 41.2481, lng: -8.6814 }, // Porto
  WAW: { lat: 52.1657, lng: 20.9671 }, // Warsaw Chopin
  KRK: { lat: 50.0777, lng: 19.7848 }, // Kraków
  PRG: { lat: 50.1008, lng: 14.26 }, // Prague
  BUD: { lat: 47.4395, lng: 19.2611 }, // Budapest
  VIE: { lat: 48.1103, lng: 16.5697 }, // Vienna
  ZRH: { lat: 47.4647, lng: 8.5492 }, // Zurich
  GVA: { lat: 46.2381, lng: 6.109 }, // Geneva
  MUC: { lat: 48.3537, lng: 11.786 }, // Munich
  BER: { lat: 52.3667, lng: 13.5033 }, // Berlin
  CPH: { lat: 55.618, lng: 12.6508 }, // Copenhagen
  ARN: { lat: 59.6519, lng: 17.9186 }, // Stockholm Arlanda
  OSL: { lat: 60.1939, lng: 11.1004 }, // Oslo
  HEL: { lat: 60.3172, lng: 24.9633 }, // Helsinki
  DUS: { lat: 51.2895, lng: 6.7668 }, // Düsseldorf
  STR: { lat: 48.6899, lng: 9.222 }, // Stuttgart
  ATH: { lat: 37.9364, lng: 23.9445 }, // Athens
  IST: { lat: 41.2753, lng: 28.7519 }, // Istanbul
  SAW: { lat: 40.8986, lng: 29.3092 }, // Istanbul Sabiha
  SOF: { lat: 42.6952, lng: 23.4062 }, // Sofia
  SVO: { lat: 55.9726, lng: 37.4146 }, // Moscow Sheremetyevo
  LED: { lat: 59.8003, lng: 30.2625 }, // St Petersburg
};

export interface ResolvedPoint {
  lat: number;
  lng: number;
  /** Human label for popups/tooltips. */
  label: string;
}

function resolve(code: string): ResolvedPoint | null {
  const c = IATA[code];
  if (!c) return null;
  return { lat: c.lat, lng: c.lng, label: code };
}

/**
 * Resolve a flight's free-form route string to two endpoints, or null when
 * they cannot be determined. Handles "OTP-LHR", "OTP → LHR",
 * "Edinburgh (EDI)"-style parenthesised codes, and placeholder words:
 * a lone code with "depart…" on one side means HOME → code, and with
 * "return/back/home" on the other means code → HOME.
 */
export function parseFlightEndpoints(route: string | null): [ResolvedPoint, ResolvedPoint] | null {
  if (!route) return null;
  const codes = [...new Set(route.toUpperCase().match(/\b[A-Z]{3}\b/g) ?? [])];
  if (codes.length >= 2) {
    const a = resolve(codes[0]);
    const b = resolve(codes[1]);
    if (a && b && (a.lat !== b.lat || a.lng !== b.lng)) return [a, b];
    return null;
  }
  if (codes.length === 1) {
    const known = resolve(codes[0]);
    if (!known) return null;
    const lower = route.toLowerCase();
    const before = lower.split(known.label.toLowerCase())[0] ?? "";
    const after = lower.split(known.label.toLowerCase())[1] ?? "";
    const home = { lat: HOME_AIRPORT.lat, lng: HOME_AIRPORT.lng, label: HOME_AIRPORT.code };
    if (/depart|origin|base|start|home/.test(before) || /depart/.test(lower)) return [home, known];
    if (/return|back|home/.test(after)) return [known, home];
    return null;
  }
  return null;
}

/**
 * Points of a quadratic-bezier arch between two coordinates — the classic
 * "flight path" curve. The control point sits perpendicular to the segment,
 * capped so short hops stay subtle. Returns null for identical points.
 */
export function arcLatLngs(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
  steps = 48
): [number, number][] | null {
  const dx = b.lng - a.lng;
  const dy = b.lat - a.lat;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return null;
  // Perpendicular unit vector; the arc bulges to the left of the heading.
  const off = Math.min(dist * 0.22, 9);
  const cx = (a.lng + b.lng) / 2 + (-dy / dist) * off;
  const cy = (a.lat + b.lat) / 2 + (dx / dist) * off;
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push([
      u * u * a.lat + 2 * u * t * cy + t * t * b.lat,
      u * u * a.lng + 2 * u * t * cx + t * t * b.lng,
    ]);
  }
  return pts;
}