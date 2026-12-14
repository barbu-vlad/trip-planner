# 🏴󠁧󠁢󠁳󠁣󠁴󠁿 Trip Planner

Interactive trip planner for **13–22 May 2027** — Lucian Fintescu, Diana Fintescu,
Adriana Barbu Isaila, Vlad Barbu.

- **Itinerary** — flights (Ryanair D15NGF, FR838 / FR5614), all 5 stays with Booking.com links, activities grouped by day.
- **Map** — OpenStreetMap + Leaflet (free, no API key) with Edinburgh Airport, every accommodation and activity, plus the best driving route between them (OSRM routing) with **km and drive time per leg**.
- **Costs** — everything editable (accommodations, flights, activities), all prices in **RON for 4 persons**, live totals + per-person split. Add the car rental as an activity/extras row (category `transport`).
- **PWA** — installable on Android & iOS (install popup appears automatically; on iOS use Share → Add to Home Screen).

## Stack

| Piece | Tech |
|---|---|
| Frontend | Next.js 15 + HeroUI + Tailwind (PWA: manifest + service worker) |
| Backend | NestJS 11 (TypeScript) REST API |
| Database | PostgreSQL 16 (auto-seeded with the trip data on first start) |
| Map | Leaflet + OpenStreetMap tiles + OSRM public routing (all free) |

## Run locally (dev)

```bash
# database
docker run -d --name scotland-db -e POSTGRES_USER=scotland \
  -e POSTGRES_PASSWORD=scotland -e POSTGRES_DB=scotland -p 5432:5432 postgres:16-alpine

# backend
cd backend && npm install
PGHOST=localhost PGUSER=scotland PGPASSWORD=scotland PGDATABASE=scotland npm start

# frontend (new terminal)
cd frontend && npm install
NEXT_PUBLIC_API_URL=http://localhost:4000 npm run dev
```

Open http://localhost:3000

## Deploy

The compose stack contains **no credentials and no defaults** — every value is
injected by the environment. Three ways to supply them:

| Where | Mechanism |
|---|---|
| Local dev | `.env` file next to `docker-compose.yml` (gitignored; `cp .env.example .env`) |
| Local, no file in repo | shell `export`s, or `docker compose --env-file ~/secrets/trip-planner.env up -d` |
| Synology / Portainer | the stack's **Environment variables** UI — never a file |

### Local

```bash
cp .env.example .env   # fill in local values
docker compose up -d --build
```

### Production (trip.isabar.org + trip-api.isabar.org, Portainer on Synology)

1. Push the code to a **private** git repository. `.env` is gitignored and must
   never reach the NAS — Portainer supplies the values instead.
2. Portainer → **Stacks → Add stack** → name `trip-planner` → source: the git
   repository, compose path `docker-compose.yml`.
3. In the stack's **Environment variables** section define every variable from
   `.env.example` with production values — at minimum:
   `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `ADMIN_USERNAME`,
   `ADMIN_PASSWORD`, `AUTH_SECRET` (`openssl rand -hex 32`),
   `PUBLIC_URL=https://trip.isabar.org`,
   `NEXT_PUBLIC_API_URL=https://trip-api.isabar.org` (build-time value — must be
   set **before** the first deploy), `FLIGHT_POLL_WINDOW_DAYS`, and optionally
   `AERODATABOX_API_KEY`.
4. Deploy the stack — Portainer builds both images on the NAS.
5. Serve both services over HTTPS (required for passkeys), e.g. DSM
   **Control Panel → Login Portal → Reverse Proxy**:
   `trip.isabar.org → localhost:3000` and `trip-api.isabar.org → localhost:4000`,
   with a Let's Encrypt certificate (or use a Cloudflare Tunnel and skip opening
   ports). DNS for both subdomains must point at the NAS first.
6. Verify: `https://trip-api.isabar.org/api/health` responds, then sign in at
   `https://trip.isabar.org/admin` and register a passkey.

Services started by compose:

| Service | Port | Description |
|---|---|---|
| `web` | 3000 | Next.js frontend (PWA) |
| `api` | 4000 | REST API |
| `db` | internal | PostgreSQL (data kept in the `pgdata` volume) |

## Notes

- The database is seeded once, on first start. To reseed: `docker compose down -v && docker compose up -d`
  (locally) or remove the stack's volumes in Portainer.
- Costs entered are **group totals for 4 people**; the Totals card also shows the per-person split.
- The Chalet (Kildonan) coordinates are approximate (north-west Isle of Skye); edit them on the Costs page if the exact listing differs — the map and route update automatically.