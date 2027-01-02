# Road Trip Share

Plan a road trip: enter a start and an end, add stops, see the driving route on a map, and save the trip to share with a link.

- **Live site:** https://roadtrip-share.vercel.app
- **Live API:** https://roadtrip-share.onrender.com/health

**Status:** the MVP is finished and live. You can search for places, pick a start, stops and an end, see the driving route on a map with its distance and time, save the trip, and share a link that opens it again. What's left is in [TODO.md](TODO.md).

## Stack
- **web/**: React, TypeScript and Vite, hosted on Vercel
- **web/**: MapLibre GL JS with free OpenFreeMap tiles for the map
- **api/**: Node, Express and TypeScript, hosted on Render. OpenRouteService for place search and routing
- **Coming next:** Supabase Postgres with Prisma for saving trips

[ARCHITECTURE.md](ARCHITECTURE.md) explains how the pieces fit together, and [DECISIONS.md](DECISIONS.md) explains why each choice was made.

## Run it locally
You need Node 22 or newer.

```bash
# 1. Create the settings files. Both apps refuse to start without them.
cp api/.env.example api/.env
cp web/.env.example web/.env
#    Then fill in api/.env: ORS_API_KEY (free at openrouteservice.org) and
#    DATABASE_URL (Supabase > Connect > Session pooler) and SUPABASE_URL (the project URL).
#    Fill in web/.env too: VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY. See the comments in each file.

# 2. Start the API on http://localhost:3001
cd api
npm install
npm run dev

# 3. In a second terminal, start the web app on http://localhost:5173
cd web
npm install
npm run dev
```

Open http://localhost:5173. It should say "API status: ok".

## Tests
The API tests save real trips, so they need a local Postgres database (for example [Postgres.app](https://postgresapp.com)). They never touch the live Supabase database. One-time setup:
```bash
createdb roadtrip_share_test
cd api
DATABASE_URL="postgresql://$USER@localhost:5432/roadtrip_share_test" npx prisma migrate deploy
```
Then run them:
```bash
cd api
npm test
```
After adding a new migration, run the `migrate deploy` line again so the test database catches up.

## Deployment
Every push to `main` redeploys both apps.

| App | Host | Settings |
|---|---|---|
| api | Render, root directory `api` | `WEB_ORIGIN` = the web app's address, with no slash at the end. `ORS_API_KEY` and `DATABASE_URL` (secrets, same as in `api/.env`). `SUPABASE_URL` = the Supabase project URL (public, used to check logins) |
| web | Vercel, root directory `web` | `VITE_API_URL` = the API's address, with no slash at the end. `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (public, same as in `web/.env`) |

New database migrations are applied from a laptop with `npx prisma migrate dev` (there's one Supabase database for now).

**Free plan limits to know before a demo:**
- **Render** puts the API to sleep after about 15 minutes with no traffic. The first request after that takes up to a minute.
- **Supabase** pauses free projects after 7 days with no activity. Saving and opening trips then fails until the project is restored from the Supabase dashboard.
- **OpenRouteService** refuses routes longer than 6,000 km on the free plan.
