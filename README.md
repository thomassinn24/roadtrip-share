# Road Trip Share

Plan a road trip: enter a start and an end, add stops, see the driving route on a map, and save the trip to share with a link.

- **Live site:** https://roadtrip-share.vercel.app
- **Live API:** https://roadtrip-share.onrender.com/health

**Status:** early. Both apps are deployed and connected. Place search, the map, routing and saving trips are in progress (see [TODO.md](TODO.md)).

## Stack
- **web/**: React, TypeScript and Vite, hosted on Vercel
- **api/**: Node, Express and TypeScript, hosted on Render
- **Coming next:** MapLibre with OpenFreeMap tiles, OpenRouteService for place search and routing, and Supabase Postgres with Prisma

[ARCHITECTURE.md](ARCHITECTURE.md) explains how the pieces fit together, and [DECISIONS.md](DECISIONS.md) explains why each choice was made.

## Run it locally
You need Node 22 or newer.

```bash
# 1. Create the settings files. Both apps refuse to start without them.
cp api/.env.example api/.env
cp web/.env.example web/.env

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
```bash
cd api
npm test
```

## Deployment
Every push to `main` redeploys both apps.

| App | Host | Settings |
|---|---|---|
| api | Render, root directory `api` | `WEB_ORIGIN` = the web app's address, with no slash at the end |
| web | Vercel, root directory `web` | `VITE_API_URL` = the API's address, with no slash at the end |
