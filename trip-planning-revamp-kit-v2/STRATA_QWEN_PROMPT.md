# Trip Planning (`trip.isabar.org`) — 2026 UI/UX Revamp Specification

## Role & Mission
You are a Principal Frontend Engineer and Design Systems Architect. Refactor the UI of **Trip Planning** (`trip.isabar.org`) into a modern, editorial 2026 split-screen travel workspace modeled on Swiss cartography and warm paper surfaces.

**STRICT PRESERVATION RULES:**
- Do NOT break existing API routes, database schemas, OSRM routing calculations, authentication, or audit logging.
- Inspect `package.json`, `app/layout.tsx`, `app/globals.css`, and existing route components BEFORE modifying any files.
- Use **FontAwesome** exclusively for all UI icons (do NOT install or import Lucide, Heroicons, or Phosphor).

---

## Tech Stack
- **Framework:** Next.js (App Router, React 19). Keep data-fetching pages as Server Components; isolate interactive widgets and animations into `"use client"` leaf components.
- **UI Library:** HeroUI 3.2 (`@heroui/styles`, CSS-first theming).
- **Styling:** Tailwind CSS v4 (CSS `@theme` & OKLCH custom properties).
- **Icons:** FontAwesome (`@fortawesome/react-fontawesome` + `@fortawesome/free-solid-svg-icons` + `@fortawesome/free-brands-svg-icons`, or existing FontAwesome setup in `package.json`). Use the centralized registry in `code-templates/icons.ts`.
- **Animations:** `motion` (`import { motion, AnimatePresence, MotionConfig } from "motion/react"`). Wrap root layout in `<MotionConfig reducedMotion="user">`.
- **Maps:** Leaflet + OpenStreetMap + OSRM driving routes.

---

## Visual Design System (Phase 1)

### 1.1 Typography (`app/layout.tsx`)
Bind three Google Fonts using `next/font/google`:
- `--font-display`: `Instrument_Serif` (weight `400`, normal & italic) -> Destination titles (`Scotland Highlands & Skye`) and landing headlines.
- `--font-sans`: `Plus_Jakarta_Sans` (weights `400, 500, 600, 700`) -> UI labels, nav pills, card body.
- `--font-mono`: `JetBrains_Mono` (weights `400, 500, 600`) -> IATA codes (`OTP -> EDI`), booking refs (`D15NGF`), OSRM telemetry (`1,618 km • 32h 36m`), RON/GBP amounts (`tabular-nums`).

### 1.2 Color Tokens & Utilities (`tokens/globals.css`)
Merge `tokens/globals.css` into `app/globals.css`. Key semantic surfaces:
- **Light Mode ("Cartographic Paper"):** Warm alabaster background (`#FAF8F5`), pure white cards (`#FFFFFF`) with subtle stone borders (`#E5E0D8`), Deep Fjord Pine accent (`#0B5D51`), soft sage pills (`#E6F4F0`).
- **Dark Mode ("Midnight Atlas"):** Deep slate background (`#0D1619`), elevated slate cards (`#142126`), Bioluminescent Mint accent (`#38C9B0`).
- **Category Accents (Left card borders + timeline nodes + KPI badges):**
  - Flight: Indigo (`#4F46E5`)
  - Stay: Moss Emerald (`#0B5D51`)
  - Road Trip / Drive: Terracotta (`#D96B43`)
  - Activity: Coral (`#E05246`)
  - Budget / Costs: Olive Sage (`#3F7D58`)

---

## Layout & Component Architecture (Phase 2)

### 2.1 Top Navigation Bar (`components/navigation/TopNav.tsx`)
Sticky glass header (`h-16 sticky top-0 z-50 bg-background/85 backdrop-blur-xl border-b border-border/70`):
- **Left:** `/brand/logo-mark.svg` (32x32 rounded-xl badge) + `Trip Planning` bold sans wordmark + subtle breadcrumb divider showing `Trips / Scotland Highlands & Skye` and monospace subtitle `trip.isabar.org/scotland`.
- **Center:** Segmented pill container (`rounded-full bg-surface-secondary/80 p-1 border border-border/60`) with `Itinerary`, `Interactive Map`, `Costs & Ledger`, `Admin`, `Audit`. Use `motion.span` with `layoutId="active-nav-pill"` (`spring`, `stiffness: 380, damping: 32`) for the active white/elevated pill.
- **Right:**
  - Overlapping traveler avatar stack + small `Active` green presence pill.
  - Light/Dark theme toggle button (`faSun` / `faMoon`).
  - `Share Trip` secondary pill button (`faShareNodes`).
  - `+ Add Item` solid Fjord Pine primary button (`faPlus`).

### 2.2 Trip Sub-Header & KPI Strip (`components/trip/TripHeaderStrip.tsx`)
Single cohesive horizontal bar below the navbar (`px-6 py-4 border-b border-border/60 bg-background`):
- **Left:** Editorial serif title (`font-display text-3xl lg:text-4xl tracking-tight`) + date range & duration metadata (`faCalendarDays` `13 – 22 May 2027` • `faClock` `10 Days`).
- **Center (6 Clickable KPI Cards):** Compact rounded-xl cards (`bg-surface border border-border/70 px-3 py-2 flex items-center gap-2.5 hover:border-accent/40 transition-colors`):
  1. `10 Days` (`13–22 May`) — indigo icon badge (`faCalendar`)
  2. `5 Stays` (`Confirmed`) — emerald icon badge (`faBed`)
  3. `36 Legs` (`1,618 km total`) — terracotta icon badge (`faRoute`)
  4. `29 Activities` (`Highlands`) — coral icon badge (`faPersonHiking`)
  5. `2 Flights` (`FR838 / FR5614`) — indigo icon badge (`faPlane`)
  6. `lei 14,955.11` (`Total budget`) — sage icon badge (`faWallet`)
  *Clicking a KPI card toggles that category filter in the timeline.*
- **Right:** Status segmented toggle (`All items`, `Confirmed`, `Drafts`) with numeric count badges.

---

## Page-by-Page Implementation (Phase 3)

### 3.1 Split-Screen Trip Workspace (`/[trip]/itinerary`)
On desktop (`lg:grid-cols-12 h-[calc(100vh-11.5rem)] overflow-hidden`), render a **50/50 Split-Screen Studio** (6 cols left scrollable itinerary, 6 cols right sticky full-bleed map). On mobile/tablet, stack cleanly or toggle via the top nav.

**Left Pane — Timeline & Day Switcher:**
- **Day Switcher Row:** Horizontal scrollable pill strip (`Day 1 (Thu 13 May)`, `Day 2` ... `Day N`) + `Quick day switchers` jump dropdown. Active day uses solid white card pill with border and subtle shadow.
- **Vertical Timeline Spine:** A 1.5px vertical line (`bg-border`) running along the left margin (`pl-12`), with 32px circular category icon badges (`faPlane`, `faCarSide`, `faBed`, `faPersonHiking`) positioned on the spine for each item.
- **Card Archetypes (All cards have `rounded-2xl bg-surface border border-border/75 shadow-sm hover:shadow-md transition-all` and a 4px left color accent stripe):**
  1. **Flight Boarding Pass Card** (see `code-templates/BoardingPassCard.tsx`):
     - Two-column ticket layout separated by a **perforated vertical dashed divider** with top and bottom circular cutouts (`.boarding-pass-divider`).
     - Left: `Flight FR838`, bold `OTP -> EDI` in `font-mono`, airport names, `Dep 11:40 EEST • Arr 13:25 (03:45)`.
     - Right: `CONFIRMED` / `DRAFT` pill (`faCheck`), `Booking ref: D15NGF` (click-to-copy), `Passengers: 4` (`faUsers`), `Baggage checked` (`faSuitcaseRolling`).
  2. **OSRM Road Trip Card:**
     - Terracotta left border (`--color-drive`).
     - Title `Road Trip / OSRM`, route string (`Edinburgh Airport -> Royal Mile & Victoria Street • 17 km • 27m`).
     - Right side: 3 compact square icon buttons opening Google Maps, Apple Maps, and Waze. Hovering this card highlights the corresponding OSRM polyline on the right-hand map and smoothly pans (`flyTo`).
  3. **Stay / Accommodation Card:**
     - Moss Emerald left border (`--color-stay`).
     - Left: Property name, nights & date range, `lei 5,966.68 (lei 1,491.67 pp)` in `font-mono tabular-nums`, status pill, check-in details.
     - Right: Crisp `w-32 h-24 rounded-xl object-cover` property photo thumbnail (or compact camera dropzone button if no photo yet).
  4. **Activity Card:**
     - Coral left border (`--color-activity`).
     - Activity title, time + status subtitle (`14:30 • confirmed activity`), expandable description & photo strip on click.
- Wrap filtered timeline items in `<AnimatePresence mode="popLayout">` with subtle `y: 10 -> 0, opacity: 0 -> 1` spring transitions.

**Right Pane — Interactive Styled OSM Map:**
- Edge-to-edge Leaflet container (`w-full h-full relative`).
- **Map Tiles:** Use CartoDB Voyager (`https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png`) in Light Mode and CartoDB Dark Matter (`https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png`) in Dark Mode (see `code-templates/map-theme.ts`).
- **Custom Markers:** Render `/map-markers/pin-*.svg` via `L.divIcon` with optional numbered stop badges (`1`, `2`, `3`).
- **Floating Glass HUD Overlays (absolute inside map container):**
  - **Top-Left:** Glass search bar (`Search a place or add waypoint...` with `faMagnifyingGlass`).
  - **Bottom-Right (Stacked):**
    1. `OSRM Route Summary` glass card: `1,618 km • 32h 36m total driving`, `36 legs`, active day highlight note.
    2. `AI Co-Pilot` glass pill/card: `/illustrations/copilot-spark.svg` (or `faWandMagicSparkles`) + `Ask Co-Pilot — 5 nearby spots found within 200m` that opens the AI assistant drawer.

### 3.2 Full Interactive Map Page (`/[trip]/map`)
Reuse the exact same styled Leaflet component and OSRM leg list, giving the map 7 columns (`lg:col-span-7`) and the day-by-day OSRM driving legs panel 5 columns (`lg:col-span-5`) with synced hover highlighting.

### 3.3 Costs & Settle Up (`/[trip]/costs`)
- Add a slim horizontal **stacked spend proportion bar** above the KPI cards (`Stays`, `Flights`, `Transports`, `Activities`).
- Upgrade the **Settle Up** panel with per-person paid-vs-owes progress bars and a **"Suggested Transfers"** pill row whenever balances are non-zero (fix any misleading "Everyone is settled up" label when negative balances exist).
- Keep the 3-column accommodation photo grid; display original currency (`£931.50`) and converted RON (`lei 5,966.68`) in `font-mono tabular-nums`.

### 3.4 Trip Hub (`/`) & Public Landing Page
- **Authenticated Trip Hub:** Replace plain white trip boxes with **16:10 editorial cover cards** (full-bleed destination photo, dark gradient scrim, top-left glass date badge, serif title, traveler avatar stack, and confirmed-items progress bar) + a dashed topographic `+ Plan a new journey` card.
- **Unauthenticated Landing Page:** Editorial split hero with `/illustrations/topography-pattern.svg` subtle backdrop + 4-card asymmetric Bento grid showcasing OSRM Routing, Group Ledger, Boarding Passes, and AI Map Co-Pilot.

### 3.5 Admin & Audit (`/admin`, `/audit`)
Apply `--surface`, `--border`, `rounded-2xl`, and `font-mono tabular-nums` timestamps so Admin and Audit match the main workspace seamlessly. Use `/illustrations/empty-audit.svg` for empty states.

---

## Execution Protocol for Qwen / Strata
1. **Audit Repo:** Read `package.json`, `app/layout.tsx`, `app/globals.css`, and the existing route files. Confirm how FontAwesome is currently installed and imported.
2. **Copy Assets:** Place `public/brand/`, `public/illustrations/`, `public/map-markers/`, and `public/site.webmanifest` into the project's `public/` directory.
3. **Phase 1 (Tokens & Fonts):** Update `app/layout.tsx` and `app/globals.css`.
4. **Phase 2 (Shared UI):** Build `TopNav`, `TripHeaderStrip`, `BoardingPassCard`, and `map-theme.ts` using `code-templates/` as reference.
5. **Phase 3 (Pages):** Refactor `/[trip]/itinerary` (split-screen), `/[trip]/map`, `/[trip]/costs`, `/`, `/admin`, and `/audit`.
6. **Verify:** Run `npx tsc --noEmit` and `npm run build` (or dev check) to confirm zero TypeScript errors, zero missing FontAwesome imports, and zero React hydration warnings.
