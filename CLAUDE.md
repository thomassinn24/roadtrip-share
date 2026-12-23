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

## MVP (current focus)
One flow: enter a start and end, add stops, see the driving route on a map, save the trip. Deployed.
Until the MVP is deployed, only work on tasks this flow needs. Everything else goes in the Backlog in TODO.md, including the full demo scope below.

## Full demo scope (after the MVP)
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

## Working rules
The plan and task list live in TODO.md. I need to understand and defend every line in interviews, and I've been inconsistent, so keep the work in small pieces.

### Teach first, then ask
- I'm new to most of this stack. Before asking me about a decision or using a new tool, explain it in plain English with a small example from this project. Then ask.
- Ask about an existing technical decision only when we reach the code it affects, not all at once.

### Each task
- Do one task at a time from TODO.md, with small diffs. No unrelated changes. Stop and wait for me when it's done.
- Before coding, tell me the approach and one alternative, in plain language.
- Choose the simplest code that works. Use clear names and match the existing style. Comments explain why, not what.
- Don't add a dependency or abstraction without explaining why we need it now, and ask before adding it.
- Let me write the core logic first (database schema, ownership checks, routing logic, Recreate): give me hints, then review my version honestly. You can write boilerplate, setup and styling.
- Test important behavior and failure cases, and run the tests before saying something is done.

### After each task
- Have me explain the change in my own words. Correct me if I'm wrong, and don't move on until I get it.
- Tell me how to test it, ask me one interview-style question about it, and suggest a commit.

### Records and scope
- Record real decisions in DECISIONS.md: what we chose, what we rejected, why, and the downside. Never make up reasons or results.
- If I ask for extra features before the first version is done, remind me and add them to the Backlog in TODO.md.

### Sessions
- "start session": tell me where we left off (from TODO.md) and give me one task.
- "end session": update TODO.md and write down the exact next step.
