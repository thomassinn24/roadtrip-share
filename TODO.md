# TODO

Status: **MVP done and live (2026-12-31). Login done and live (2027-01-01, tasks 31–37). Next: plan the next feature from the build order (publishing and Explore).**

## What "finished" means for the MVP
One flow, deployed: enter a start and end, add stops, see the driving route on a map, save the trip.

The MVP is done when all of these are true:
- [x] On the live Vercel site, I can search for a start and an end and add stops in between.
- [x] The map shows the stops and the driving route between them.
- [x] If routing fails, I see a clear error instead of a broken page.
- [x] Clicking Save stores the trip, its stops and its route in the database.
- [x] Opening the saved trip's link shows it again, which proves the save worked.
- [x] Trip IDs are random and unguessable, because the link is the only thing protecting a trip.
- [x] API input is validated, requests have size limits and rate limits, the OpenRouteService key stays on the API, and RLS is on for every table.
- [x] Tests cover saving a trip and rejecting bad input, and they pass.
- [x] ARCHITECTURE.md explains how every part works and why, well enough to answer deep-dive interview questions.

There's no login in the MVP. A saved trip can be viewed by anyone with its link, and it can't be edited after saving. Since there's no edit endpoint, nobody can change someone else's trip.

## Tasks (~30–45 min each, in order)

### Finish the skeleton and deploy it
- [x] 1. Review the diff and commit the current work (the web app and CORS).
- [x] 2. Make the API load `api/.env`, then check that changing `WEB_ORIGIN` really changes behavior.
- [x] 3. Turn on TypeScript `strict` mode in the web app, before the map code exists.
- [x] 4. Make missing environment variables fail loudly in production instead of falling back to localhost.
- [x] 5. Pick a test runner and write the first API test (`GET /health`).
- [x] 6. Deploy the API to Render and check `/health` on the live URL.
- [x] 7. Deploy the web app to Vercel, point it at the live API, and set `WEB_ORIGIN` on Render.
- [x] 8. Write a short README: what the app is, the live links, and how to run it locally.

### Place search
- [x] 9. Get an OpenRouteService key, and add `GET /places?q=` to the API, which calls ORS place search. Check it by hand.
- [x] 10. Validate the `q` query on `/places`, with a test that rejects an empty query.
- [x] 11. Web: a search box that calls `/places` and lists the results.
- [x] 12. Web: pick a start, an end and stops from the results into a list kept in React state.

### Map
- [x] 13. Web: add MapLibre (ask first) and show an empty map with OpenFreeMap tiles.
- [x] 14. Web: show the chosen places as markers on the map.

### Route
- [x] 15. API: `POST /route` takes the stop coordinates, calls ORS directions and returns the route.
- [x] 16. API: validate `/route` input, and add tests for bad input and for ORS failing.
- [x] 17. Web: draw the route line on the map.
- [x] 18. Web: show distance and duration, or a clear error if routing failed.

### Save
- [x] 19. Create the Supabase project and put the connection string in `api/.env`.
- [x] 20. Add Prisma and write the Trip model with a random, unguessable ID. Run the first migration.
- [x] 21. Write the Stop and Leg models and run the migration.
- [x] 22. Turn on RLS for every table and check that it's on. (Turned on automatically by the Supabase project. Checked on all four tables after task 21.)
- [x] 23. API: validate `POST /trips` input, with tests for bad input.
- [x] 24. API: save the trip, stops and route in one transaction, with a test for a valid save. (The API asks ORS for the route again, then cuts its geometry into one path per leg using ORS's `way_points`. If ORS fails, return its error and save nothing. The straight-line fallback is in the backlog.)
- [x] 25. API: `GET /trips/:id`, with a test for an unknown ID.
- [x] 26. Web: a Save button that saves the trip and shows its link.
- [x] 27. Web: a page that opens a saved trip from its link. (Vercel needs a rewrite so `/trips/<id>` serves the app instead of a 404.)

### Protect the API and ship
- [x] 28. Limit request body size, with a test that an oversized request is rejected.
- [x] 29. Add rate limiting (ask before adding a library), with a test that too many requests are rejected.
- [x] 30. Check the ORS key and database URL are set on Render (the database URL had to be added early, with task 24), redeploy, and run through the whole flow on the live site. Mention in the README that free Supabase projects pause after 7 days with no activity. Check rate limiting works per user behind Render's proxy (`trust proxy` set to 1), and that a saved trip's link opens directly on Vercel.

## Login (after the MVP)
Decided 2026-12-31: sign in with **email and password** (Supabase Auth, with confirmation emails off so anyone can try it right away). **Anyone can plan, but saving needs an account**, so every new trip has an owner. Shared links still open without logging in. The trips saved before login keep working, with no owner.

Done when, on the live site: I can sign up, log in, stay logged in after a refresh, and log out. Save only works when logged in, and the saved trip belongs to me. The API rejects saves without a valid login. A shared link still opens for someone who isn't logged in.

- [x] 31. Supabase: turn on email and password sign-in and turn off "Confirm email" (you, in the dashboard). Put the project URL and publishable key in `web/.env` and `.env.example` (these are public values).
- [x] 32. Web: add `@supabase/supabase-js` (ask first). A sign-up and log-in form, showing the signed-in email with a Log out button, and staying signed in after a refresh.
- [x] 33. Web: show "Log in to save" instead of Save when signed out, and send the login token with each save.
- [x] 34. API: add `jose` (ask first) and check Supabase login tokens: the signature (from Supabase's public keys), the issuer, the audience and the expiry. Tests use keys made in the test.
- [x] 35. Database: a `User` table (its ID is the Supabase user ID) and `Trip.ownerId` (empty for trips saved before login). Migrate Supabase and the test database.
- [x] 36. API: `POST /trips` answers 401 without a valid token, and saves the trip with its owner (creating the User row if needed) in the same transaction. Tests.
- [x] 37. Add the settings on Vercel and Render, push, and run through login and saving on the live site.

## Backlog
- Ownership checks for editing, once trips can be edited
- A "My trips" list
- Publish, public trip page and Explore list
- Recreate Trip, with tests (the most important feature after the MVP)
- Remove and reorder stops
- Editing a trip after it's saved
- Days and notes on stops
- Straight-line fallback with a retry button when routing fails
- One photo per stop, with GPS metadata stripped
- Mobile layout
- Seed trips for the demo
- Use the same TypeScript version in api/ and web/
- A separate Supabase project for development, so local testing can't touch live data (found 2026-12-27, task 20)
- Revisit Prisma 8 once its client package catches up, which also clears the `npm audit` warnings from the Prisma command-line tool
- Benchmarks: measure API response times and web load time, and record the method and results (asked 2026-12-31)
- Stop browsers from caching `GET /health`, so it can't say "ok" while the API is down (found 2026-12-23 during the CORS experiment)

## Next step
Plan the next feature. The build order in CLAUDE.md says publishing and Explore (a trip's visibility, a public trip page, an Explore list), then Recreate. Break it into tasks like the login section and ask the product questions first.
