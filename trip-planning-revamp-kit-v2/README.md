# Trip Planning (`trip.isabar.org`) — Revamp Kit v2

## Contents
- `STRATA_QWEN_PROMPT.md` — Complete phase-by-phase LLM prompt tailored for Strata + Qwen (Next.js + HeroUI 3.2 + Tailwind v4 + FontAwesome + Leaflet/OSRM).
- `tokens/globals.css` — OKLCH light/dark theme variables, frosted glass HUD classes, and perforated boarding-pass CSS divider.
- `code-templates/icons.ts` — Centralized FontAwesome icon registry (`TRIP_ICONS`).
- `code-templates/map-theme.ts` — CartoDB Voyager/Dark Matter Leaflet tile config + numbered SVG marker factory.
- `code-templates/BoardingPassCard.tsx` — Reference perforated flight ticket card using HeroUI 3.2 + Tailwind v4 + FontAwesome.
- `public/brand/` — Vector logos, favicon, supersampled Apple Touch Icon, and 1200x630 OG image.
- `public/map-markers/` — Color-coded Leaflet SVG pins (Flight, Stay, Drive, Activity, Cluster).
- `public/illustrations/` — Topographic backdrop, empty-state vectors, and Co-Pilot sparkle icon.
- `public/site.webmanifest` — PWA web manifest.

## Quick Start
1. Copy `public/*` into your Next.js `public/` directory.
2. Copy `code-templates/icons.ts` and `code-templates/map-theme.ts` into `src/lib/` (or `lib/`).
3. Feed `STRATA_QWEN_PROMPT.md` + `tokens/globals.css` + `code-templates/BoardingPassCard.tsx` into Strata for Qwen to execute phase by phase.
