import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/fontawesome-common-types";
import {
  faArrowRight,
  faBars,
  faBed,
  faBus,
  faCalendarDays,
  faCamera,
  faCar,
  faChevronDown,
  faCircleCheck,
  faClipboardList,
  faCompass,
  faCreditCard,
  faEuroSign,
  faGlobe,
  faImage,
  faKey,
  faListUl,
  faLocationDot,
  faLock,
  faMagnifyingGlass,
  faMap,
  faMoneyBillTransfer,
  faMoon,
  faMountainSun,
  faPencil,
  faPenToSquare,
  faPlane,
  faPlus,
  faRightFromBracket,
  faRoute,
  faShareNodes,
  faShieldHalved,
  faShip,
  faSignsPost,
  faSliders,
  faStar,
  faStopwatch,
  faSuitcaseRolling,
  faSun,
  faTaxi,
  faTrain,
  faTrash,
  faTriangleExclamation,
  faUpRightFromSquare,
  faUserLock,
  faUserPen,
  faUsers,
  faWallet,
  faWandMagicSparkles,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { faApple, faGoogle, faWaze } from "@fortawesome/free-brands-svg-icons";

/**
 * Central icon registry — every UI icon in the app comes from here, so the
 * whole interface uses one consistent icon family (Font Awesome Free)
 * instead of ad-hoc emoji or mismatched symbols.
 */
export const ICONS = {
  bars: faBars,
  xmark: faXmark,
  chevronDown: faChevronDown,
  arrowRight: faArrowRight,
  plus: faPlus,
  key: faKey,
  signOut: faRightFromBracket,
  plane: faPlane,
  bed: faBed,
  suitcase: faSuitcaseRolling,
  pin: faLocationDot,
  mountain: faMountainSun,
  car: faCar,
  taxi: faTaxi,
  ship: faShip,
  train: faTrain,
  bus: faBus,
  compass: faCompass,
  map: faMap,
  list: faListUl,
  globe: faGlobe,
  users: faUsers,
  star: faStar,
  calendar: faCalendarDays,
  stopwatch: faStopwatch,
  route: faRoute,
  signsPost: faSignsPost,
  warning: faTriangleExclamation,
  pencil: faPencil,
  edit: faPenToSquare,
  check: faCircleCheck,
  lock: faLock,
  shield: faShieldHalved,
  audit: faClipboardList,
  userLock: faUserLock,
  userPen: faUserPen,
  euro: faEuroSign,
  wallet: faWallet,
  transfer: faMoneyBillTransfer,
  card: faCreditCard,
  trash: faTrash,
  image: faImage,
  camera: faCamera,
  share: faShareNodes,
  sparkles: faWandMagicSparkles,
  search: faMagnifyingGlass,
  sliders: faSliders,
  sun: faSun,
  moon: faMoon,
  external: faUpRightFromSquare,
  google: faGoogle,
  apple: faApple,
  waze: faWaze,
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
 */
export function faSvg(
  name: IconName,
  opts?: { size?: number; className?: string; inline?: boolean }
): string {
  const icon = ICONS[name];
  const [w, h, , , path] = icon.icon;
  const d = Array.isArray(path) ? path.join(" ") : path;
  const size = opts?.size ?? 14;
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
