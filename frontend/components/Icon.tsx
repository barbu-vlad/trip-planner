import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/fontawesome-common-types";
import {
  faBars,
  faBed,
  faBus,
  faCalendarDays,
  faCar,
  faChevronDown,
  faCircleCheck,
  faCompass,
  faCreditCard,
  faEuroSign,
  faKey,
  faLock,
  faMoneyBillTransfer,
  faUserLock,
  faUserPen,
  faLocationDot,
  faMountainSun,
  faPencil,
  faPenToSquare,
  faPlane,
  faRightFromBracket,
  faRoute,
  faShip,
  faSignsPost,
  faStar,
  faStopwatch,
  faSuitcaseRolling,
  faTaxi,
  faTrain,
  faTrash,
  faTriangleExclamation,
  faUpRightFromSquare,
  faUsers,
  faXmark,
  faImage,
  faCamera,
} from "@fortawesome/free-solid-svg-icons";
import { faApple, faWaze } from "@fortawesome/free-brands-svg-icons";

/**
 * Central icon registry — every UI icon in the app comes from here, so the
 * whole interface uses one consistent icon family (Font Awesome Free, solid)
 * instead of ad-hoc emoji. Add new icons to this map and reference them by
 * name everywhere else.
 */
export const ICONS = {
  bars: faBars, // ☰ mobile menu
  xmark: faXmark, // ✕ close
  chevronDown: faChevronDown, // ▾ accordion
  key: faKey, // 🔑 passkeys
  signOut: faRightFromBracket, // ↩ sign out
  plane: faPlane, // ✈️ flights / airport
  bed: faBed, // 🛏️ stays / check-in
  suitcase: faSuitcaseRolling, // 🧳 check-out / moving day
  pin: faLocationDot, // 📍 activities / pins
  mountain: faMountainSun, // 🏔️ nature activities
  car: faCar, // 🚗 transport
  taxi: faTaxi, // 🚕
  ship: faShip, // ⛴️ ferry
  train: faTrain, // 🚆
  bus: faBus, // 🚌
  compass: faCompass, // 🧭 fallback / branding
  users: faUsers, // 👥 crew
  star: faStar, // ★ activity map marker
  calendar: faCalendarDays, // 🗓️ days
  stopwatch: faStopwatch, // ⏱️ driving time
  route: faRoute, // distance
  signsPost: faSignsPost, // legs
  warning: faTriangleExclamation, // ⚠️ schedule note
  pencil: faPencil, // ✏️ edit
  edit: faPenToSquare, // ✎ square-pen — the canonical "edit" glyph
  check: faCircleCheck, // ✅ approved
  lock: faLock, // 🔒 private
  userLock: faUserLock, // 🔐 join a trip
  userPen: faUserPen, // 📝 my account / profile edit
  euro: faEuroSign, // 💶 totals
  transfer: faMoneyBillTransfer, // 💱 other-currency entry
  card: faCreditCard, // 💳 paid by
  trash: faTrash, // 🗑 delete
  image: faImage, // 🖼 photo placeholder / add photo
  camera: faCamera, // 📷 take a photo
  external: faUpRightFromSquare, //  open external link
  apple: faApple, //  Apple Maps direction links
  waze: faWaze, //  Waze navigation links
} satisfies Record<string, IconDefinition>;

export type IconName = keyof typeof ICONS;

/** React icon component — use everywhere in JSX. */
export function Icon({
  name,
  className,
}: {
  name: IconName;
  className?: string;
}) {
  return <FontAwesomeIcon icon={ICONS[name]} className={className} />;
}

/**
 * Raw SVG string for contexts that build HTML directly (Leaflet markers,
 * popovers, divIcon markup) where a React component can't be rendered.
 * Uses `currentColor`, so it inherits the container's text colour.
 */
export function faSvg(
  name: IconName,
  opts?: { size?: number; className?: string; inline?: boolean }
): string {
  const icon = ICONS[name];
  const [w, h, , , path] = icon.icon;
  const d = Array.isArray(path) ? path.join(" ") : path;
  const size = opts?.size ?? 14;
  // inline: sit next to text (popovers, links) instead of on its own line.
  const style = opts?.inline
    ? "display:inline-block;vertical-align:-0.125em"
    : "display:block";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" ` +
    `width="${size}" height="${size}" fill="currentColor" ` +
    `class="${opts?.className ?? ""}" style="${style}" aria-hidden="true">` +
    `<path d="${d}"/></svg>`
  );
}