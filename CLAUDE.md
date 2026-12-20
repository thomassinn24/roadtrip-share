# Project brief: road trip sharing app

I'm building a road trip sharing web app on my own. It's a solo resume project, so I need to understand and explain all of the code in interviews. I have about 2 weeks and am aiming for a working, deployed demo.

## Core idea
Users publish road trips with stops, notes, photos and a driving route on a map. Anyone can click "Recreate Trip" to get their own editable copy. Recreate is the most important feature.

## Stack
- web/: React, TypeScript, Vite, MapLibre GL JS with OpenFreeMap tiles
- api/: Node, Express, TypeScript, Prisma
- Supabase for Postgres, auth and photo storage
- OpenRouteService for routing and place search, called only from the API so the key stays private
- Deploy web to Vercel and api to Render

## Demo scope
1. Login
2. Trip editor: add, remove and reorder stops, with map and driving route
3. Publish a trip, public trip page, simple Explore list
4. Recreate Trip
5. One photo per stop, with GPS metadata stripped

Out of scope: search filters, saved trips, costs, comments, likes, profiles, admin pages, flights and hotels.

## Data model
- User: linked to Supabase auth ID
- Trip: owner, title, description, visibility (draft or public), recreatedFromId (nullable)
- Stop: trip, day, position, name, lat, lng, notes
- Leg: trip, from stop, to stop, mode (only "drive" for now), distance, duration, route geometry
- Photo: stop, storage path, credited user

## Key rules
- Recreate copies the trip, stops and legs in one database transaction into a private draft owned by the new user. It reuses saved route geometry, and the copy stays independent of the original.
- Only a trip's owner can edit it or view its draft. The API enforces this, not just the UI.
- If routing fails, still save the trip and show straight lines with a retry option.
- Validate all API input. Enable row-level security on Supabase tables. Never commit secrets.

## Build order
1. React page showing a response from GET /health, then deploy both apps
2. Database and login
3. Trip editor, map and routing
4. Publishing and Explore
5. Recreate, with tests
6. Photos
7. Mobile layout, error handling, seed trips

## How to work with me
- Do one small step at a time, then stop and wait for me.
- Before each step, explain the plan and any important decision in plain language.
- You can write setup and styling. For the database schema, ownership checks, routing logic and Recreate, guide me with hints and let me write the first version, then review it.
- After each step, tell me how to test it and ask me one interview-style question about it.
- Keep the code simple, and ask before adding a library or going beyond scope.
- Add important decisions to DECISIONS.md: what we chose, what we rejected and why.
- Suggest a commit after each working step.
