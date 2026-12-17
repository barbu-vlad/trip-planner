// Centralized FontAwesome Icon Registry for Trip Planning (trip.isabar.org)
// Works with @fortawesome/react-fontawesome + @fortawesome/free-solid-svg-icons
// If you use FontAwesome CSS classes instead, map these names to `fa-solid fa-*`.

import {
  faBed,
  faCalendarDays,
  faCarSide,
  faCheck,
  faChevronDown,
  faClock,
  faCompass,
  faCopy,
  faLocationDot,
  faMagnifyingGlass,
  faMap,
  faMapLocationDot,
  faMoon,
  faPersonHiking,
  faPlane,
  faPlus,
  faRoute,
  faShareNodes,
  faSuitcaseRolling,
  faSun,
  faUsers,
  faWallet,
  faWandMagicSparkles,
  faCamera,
  faArrowRight,
  faShieldHalved,
  faClipboardList,
} from "@fortawesome/free-solid-svg-icons";

export const TRIP_ICONS = {
  brand: faCompass,
  itinerary: faCalendarDays,
  map: faMap,
  costs: faWallet,
  admin: faShieldHalved,
  audit: faClipboardList,

  // Categories
  flight: faPlane,
  stay: faBed,
  drive: faCarSide,
  route: faRoute,
  activity: faPersonHiking,
  pin: faLocationDot,
  mapPin: faMapLocationDot,

  // Actions & Metadata
  add: faPlus,
  share: faShareNodes,
  search: faMagnifyingGlass,
  copilot: faWandMagicSparkles,
  themeLight: faSun,
  themeDark: faMoon,
  confirmed: faCheck,
  clock: faClock,
  users: faUsers,
  baggage: faSuitcaseRolling,
  copy: faCopy,
  camera: faCamera,
  arrowRight: faArrowRight,
  chevronDown: faChevronDown,
} as const;

export type TripIconKey = keyof typeof TRIP_ICONS;
