# Architecture

Road Trip Share lets you build a road trip (a start, an end and stops), see the driving route on a map, and save it with a shareable link.

This document is for explaining the system in interviews. **Built** means it exists in the code today. **Planned** means it's in [TODO.md](TODO.md) but not written yet. The reasons behind each choice are in [DECISIONS.md](DECISIONS.md).

Last updated: 2026-12-31, after task 37. **The MVP is finished and live, and so is login** (2027-01-01): saving needs a valid login and each new trip gets an owner.

## The pieces

Live site: https://roadtrip-share.vercel.app (web, on Vercel)
Live API: https://roadtrip-share.onrender.com/health (API, on Render)

```
 Browser                        Our server                  Outside services
┌──────────────────┐  HTTPS   ┌──────────────────┐  HTTPS   ┌───────────────────────┐
│ web/ (React)     │ ───────▶ │ api/ (Express)   │ ───────▶ │ OpenRouteService      │
│ hosted on Vercel │ ◀─────── │ hosted on Render │          │ (place search, routes)│
└──────────────────┘   JSON   │                  │  SQL     ├───────────────────────┤
         │                    │                  │ ───────▶ │ Supabase Postgres     │
         │ map tiles          └──────────────────┘          └───────────────────────┘
         ▼
 OpenFreeMap (public, no key)
```

| Piece | Job | Status |
|---|---|---|
| `web/` | React + TypeScript single-page app, built by Vite. Shows the UI and the map. Holds no secrets. | Built: place search box (`PlaceSearch.tsx`), trip list (`TripPlan.tsx`), map (`TripMap.tsx`), route summary (`RouteSummary.tsx`), title box and Save button (`SaveTrip.tsx`), saved trip page (`TripPage.tsx`), with all API calls in `api.ts`. Login form and Log out (`Account.tsx`), with the current session tracked by `useSession.ts` |
| `api/` | Node + Express + TypeScript. The only code that talks to ORS and the database. Validates every request. | Built: `/health`, `/places`, CORS, `.env` loading, required settings checked at startup |
| OpenRouteService (at `api.heigit.org`) | Turns "Seattle" into coordinates, and coordinates into a driving route. Needs a secret key. All calls live in `api/src/ors.ts`. | Built: place search and `POST /route` (validated and tested). Drawn on the map, with distance, time and errors shown below it |
| Supabase Postgres | Stores trips, stops and legs. Accessed through Prisma, only by the API. | Project created (Postgres 17, US East). The Data API is off and RLS turns on automatically for new tables. Built: `Trip`, `Stop` and `Leg` tables, with RLS on all of them. Built: saving and loading |
| Supabase Auth | Sign-up and login with email and password. The browser talks to it directly through `@supabase/supabase-js` (`web/src/supabase.ts`) using the public URL and publishable key. "Confirm email" is off. | Built: sign up, log in, log out, session saved in localStorage and refreshed by the library. The Save button reads "Log in to save" when logged out, and `saveTrip` in `api.ts` sends `Authorization: Bearer <token>`, fetched with `getSession()` right before sending so an expired token gets refreshed first. Built: `createLoginVerifier` in `api/src/auth.ts` checks a token against Supabase's public keys, and `POST /trips` requires it (task 36) |
| MapLibre + OpenFreeMap | Draws the map in the browser. The tiles are free and need no key. | Built: map with a marker per place and the driving route line (`TripMap.tsx`) |

## Main request flows

**Health check (built)**
Render calls `GET /health` to decide whether a deploy is live. The web page stopped calling it in task 11, once the search box took over proving the connection.

**Place search (built)**
1. The user types in the search box and presses Enter or Search. It searches on submit rather than on every keystroke, which keeps it simple and saves ORS quota. The button is disabled while a search runs, so double clicks don't send duplicate requests.
2. `searchPlaces()` in `web/src/api.ts` calls `GET /places?q=Seattle`, building the URL with `URL` so special characters are encoded. The API rejects a missing, blank, repeated (`?q=a&q=b`) or over-100-character `q` with `400`, before ORS is called, so bad input can't use up the quota.
3. The API sends the search to ORS with the key in the `Authorization` header, asking for up to 5 results.
4. ORS returns GeoJSON, which stores coordinates as `[lng, lat]`. The API turns that into `[{name, lat, lng}]`, so the browser never has to deal with ORS's format.
5. If ORS fails, the API returns `502` with a friendly message and logs the real error. 502 means our server is fine, but something it depends on failed.
6. The page shows one of four states: nothing yet (`results` is `null`), a list of places, "No places found" (an empty list, which is different from `null`), or "Search failed" if the API is unreachable or returns an error.

**Build and save a trip (built)**
1. The user types a place and picks a result from `/places`.
2. Each result has Start, Add stop and End buttons. The trip lives in React state in `App.tsx`, the closest parent of the search box and the trip list, since both need it. Start and end are single values and stops are a list, so a trip can never have two starts. Picking Start or End again replaces it. New stops go at the end of the list, before the trip's end. The map shows a marker for each place (green start, blue stops, red end, each with a popup naming it) and zooms to fit them all. React doesn't control MapLibre directly: `TripMap.tsx` keeps the map object in a ref and, whenever the trip changes, removes every marker and adds them back. Nothing is saved yet, so a refresh clears the trip.
3. The browser sends the places in order to `POST /route` as `{ points: [{ lat, lng }, ...] }`. The API forwards them to ORS directions (`getDrivingRoute` in `ors.ts`) and returns:
   - `geometry`: a GeoJSON LineString, the road path as `[lng, lat]` pairs, which MapLibre can draw as is (Seattle → Portland → San Francisco is about 7,700 points)
   - `distance` in meters and `duration` in seconds for the whole trip
   - `legs`: a distance and duration for each pair of consecutive places, which become Leg rows when the trip is saved

   The API returns 422 if ORS won't route these places, either because no road connects them (Seattle to Honolulu) or because the trip is over the free plan's 6,000 km limit (Seattle to Uruguay). It returns 502 if ORS fails or rejects the key. 

   On the web side, `App.tsx` asks for a route in a `useEffect` whenever the trip changes and has both a start and an end. Each request is tagged with an `isCurrent` flag that the effect's cleanup turns off. If the user changes the trip before an answer arrives, the out-of-date answer is ignored instead of overwriting the newer route. Below the trip list, `RouteSummary.tsx` shows one of three things: "Finding the driving route…", the total distance and time ("1,319 km · 14 h 13 min of driving"), or an error. Errors from our API (`ApiError` in `api.ts`) show the API's own message. Network failures show "Couldn't reach the server…" instead of the browser's raw "Failed to fetch". "Loading" isn't separate state: it's worked out from the other state (a start and an end, but no route and no error yet), so it can't get out of sync. The old route and error are cleared in the click handler, so the map never shows a line for a trip that no longer matches. `TripMap.tsx` creates one GeoJSON source and one line layer when the map's style finishes loading, and after that only swaps the source's data.
4. Save sends `POST /trips` with `{ title, places: [{ name, lat, lng }, ...] }`. **The web side is built (task 26):** `SaveTrip.tsx` shows a title box that starts as "<start> to <end>" ("Seattle, WA, USA" becomes "Seattle") and follows the start and end until the user types their own. Save is disabled until a route has been found, so a trip that can't be driven can't be saved, and it's disabled while saving to prevent double saves. After saving, it shows the share link (`/trips/<id>`) with a Copy button. The link and any save error are tied to the exact places they came from: they're shown only while the trip still has those places, worked out on each render rather than cleared in an effect, so changing the trip hides them. **Validation is built (task 23):** the title must be 1–100 characters, there must be 2–25 places, and each needs a name of 1–200 characters and valid coordinates. Only those fields are kept, trimmed. **Saving is built (task 24):** the API asks ORS for the route again (`getDrivingRoute`), cuts the path into one piece per leg using ORS's `way_points` (`splitRouteIntoLegs`), then `saveTrip` in `trips.ts` writes the Trip, its Stops and its Legs in **one database transaction** and returns 201 with `{ id }`. If ORS finds no road, the answer is 422. If ORS fails, it's 502. If the database fails, it's 500. In each case nothing is saved. **Login is required (task 36):** before anything else, `requireLogin` in `app.ts` reads `Authorization: Bearer <token>` and checks it. No token or a bad one gets 401 ("Log in to save trips." or "Your login has expired. Please log in again."), and failing to get Supabase's keys gets 503. So requests without a login never reach validation or ORS. Inside the save transaction, `saveTrip` first makes the User row if it's the user's first save (`INSERT ... ON CONFLICT DO NOTHING`), then writes the trip with `ownerId`. A real Seattle → Portland → San Francisco save took about 2.7 s: roughly 1 s for ORS, and the rest is database round trips from the laptop to Virginia.
5. **Loading is built (task 25):** `GET /trips/:id` returns `{ id, title, createdAt, stops, legs }`, with stops in order and each leg's `fromPosition`, `toPosition`, distance, duration and road path. It's one database query and never calls ORS. Anything that isn't a UUID, and any UUID with no trip, gets the same `404 Trip not found.` A real 300 km trip loads in about 0.8 s, and the response is 42 KB, almost all of it the road path. **The page is built (task 27):** `main.tsx` reads the address once. `/trips/<id>` shows `TripPage.tsx`, and anything else shows the planner (`App.tsx`). `getTrip` in `api.ts` turns the response into the same start, stops, end and route the planner uses, joining the legs' paths into one line and adding up their distances and times, so both pages share `TripMap`, `TripPlan` and `RouteSummary`. The page is read-only and shows "Loading trip…", the trip, or an error such as "Trip not found." On Vercel, `web/vercel.json` serves `index.html` for `/trips/<id>`, because no file exists at that address. Vite's dev server does this by itself.

## Data model (built: MVP plus users)
The schema lives in `api/prisma/schema.prisma`. Each change becomes a migration in `api/prisma/migrations/`: plain SQL files that are committed, so the database's history can be reviewed and replayed.
- **User (built, task 35):** `id` is the Supabase Auth user ID (the login token's `sub`), not one we generate, so a logged-in request maps straight to its row. Only `createdAt` besides. Email and password stay in Supabase Auth.
- **Trip (built):** `id` (a UUID made by Postgres's `gen_random_uuid()`), `title`, `createdAt`, `ownerId` (points at User; empty only for the trips saved before login, and the API will require it for new saves from task 36). Indexed for finding a user's trips.
- **Stop (built):** `tripId`, `position` (0 is the start, then the stops, then the end), `name`, `lat`, `lng`. A unique rule on `(tripId, position)` means two stops can't share a place in the order.
- **Leg (built):** `tripId`, `fromStopId`, `toStopId`, `distance` (meters), `duration` (seconds), `geometry` (the road path as GeoJSON, stored as `jsonb`). A unique rule on `fromStopId` means a stop starts at most one leg.
- **Deleting:** deleting a trip deletes its stops and legs (`ON DELETE CASCADE`), so no rows are left pointing at a trip that's gone. Deleting a User sets their trips' `ownerId` to empty (`ON DELETE SET NULL`, Prisma's default for an optional link). The app never deletes users yet.
- **Indexes:** Postgres doesn't index foreign keys by itself. `Stop` lookups by trip use the `(tripId, position)` unique index, and `Leg` has its own index on `tripId`.
- **Row-level security:** on for every table (`User`, `Trip`, `Stop`, `Leg`, `_prisma_migrations`). `User` got it automatically from Supabase's `ensure_rls` trigger, checked in `pg_class.relrowsecurity` after the migrations. No policies are written, so only the table owner, our API, can read or write.
- **Checked against the real database:** a trip with 2 stops and 1 leg saved and loaded in order, a duplicate position and a second leg from the same stop were refused (Prisma error `P2002`), and deleting the trip left 0 stops and 0 legs.

- **Migrating users in (task 35):** the migration only adds (a nullable column, a table, an index, a foreign key), so the live API kept working before its code was updated. It was created against the local test database with `migrate dev`, then applied to Supabase with `migrate deploy`, which runs committed SQL and never resets anything. After it: 6 trips, 0 with an owner, 0 users.

The full design adds Photo, visibility and `recreatedFromId` later (see CLAUDE.md).

## Configuration
Code goes in git, and settings live outside it.
- **Locally:** `api/.env` (loaded with Node's `--env-file` flag) and `web/.env`. Git ignores both.
- **Live:** settings are entered in the Render and Vercel dashboards.
- **Prisma:** `api/prisma.config.ts` reads `api/.env` with Node's built-in `process.loadEnvFile()` when the file exists (no `dotenv` package). The Prisma client is generated into `api/src/generated/` by `npm install` (a `postinstall` script) and by `npm run build`. It isn't committed. Generating doesn't need the database, so Render can build without `DATABASE_URL`, which was checked with a clean copy.
- **One database for everything:** local development and the live site use the same Supabase project. Migrations run from the laptop (`npx prisma migrate dev`) change the live database, and test trips saved locally show up in the live data.
- **Documented:** each app's `.env.example` lists the settings without their real values.
- Anything named `VITE_...` is built into the browser code, so it's public. Secrets never get that prefix. `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are public on purpose: the publishable key only lets the browser use Supabase Auth, because the Data API is off and the browser never touches the database.
- **Secrets:** `ORS_API_KEY` and `DATABASE_URL` (which contains the database password) live only in `api/.env` and on Render. `DATABASE_URL` uses Supabase's **session pooler** (`...pooler.supabase.com:5432`), not the direct connection, because the direct host is IPv6-only and Render can't connect to IPv6 addresses.

## Testing
- **API:** run `npm test` in `api/`. It uses Node's built-in test runner. Tests start the real app on a random free port and send real HTTP requests, so they check exactly what a browser would receive.
- **Covered now:** `/health` returns ok, the CORS header allows only the web origin, `/places` rejects bad `q` values with 400 (missing, empty, spaces only, too long, repeated), and the API refuses to start without `WEB_ORIGIN`.
- **How the validation tests prove ORS wasn't called:** tests use a fake key, so any request that reached ORS would come back as 502. Getting 400 shows validation stopped it first. Removing the check makes 5 tests fail.
- **Web app:** no automated tests yet. Task 11 was checked by hand in a browser: results for "Springfield", "No places found" for nonsense, and "Search failed" with the API stopped. Adding Vitest and React Testing Library is a separate decision (a new dependency).
- **`POST /trips` (40 tests in total now):** 15 kinds of bad input get 400 with a message naming the problem (title missing, not text, only spaces or too long; places missing, not a list, too few or too many; a place that's null, has no name, an empty or too-long name, or bad coordinates). Skipping the name check made 3 tests fail, and allowing a spaces-only title made 2 fail.
- **`POST /route`:** a successful route, 422 when no road connects the places, 502 when ORS errors, rejects the key or can't be reached, and 400 for 9 kinds of bad input (no body, not a list, 1 point, over 25 points, a null point, a missing lng, a lat sent as text, and lat or lng out of range).
- **How ORS is faked:** `fakeOrs()` in `app.test.ts` uses `mock.method` from Node's test runner to replace `fetch` for one test. Calls to `api.heigit.org` get a canned answer and are recorded, and every other call (the test calling our own app) goes through the real `fetch`. The mock is undone automatically when the test ends. That lets tests check what we *send* ORS (the key, and `[lng, lat]` order) and assert that bad input never reached ORS at all. No library or network needed.
- **Checked that the tests catch bugs:** skipping the coordinate check made 5 tests fail. Sending `[lat, lng]` instead of `[lng, lat]` made 1 fail. Treating "no route" as an outage made 1 fail.
- **Saving trips (43 tests in total now):** a 3-place save checks the trimmed title, the stops' order and coordinates, and that each leg joins the right stops with the right piece of the path. Further tests check that a failure halfway rolls everything back, and that an ORS failure, no route, or any of the 15 kinds of bad input save nothing. Removing the transaction failed the rollback test, and cutting legs one point short failed the save test.
- **Loading trips (49 tests in total now):** a saved trip comes back with its stops and legs in order and without calling ORS. Legs stored out of order still come back in driving order. Unknown IDs and non-UUIDs (including a SQL-injection-style string) get 404. Removing the UUID check failed 3 tests, and removing the `ORDER BY` failed 1.
- **Request size and format (53 tests in total now):** the biggest valid trip gets through, a body over 10 KB gets 413 on `/route` and `/trips` without calling ORS, and invalid JSON gets a JSON 400. Going back to the default limit failed 2 tests, and removing the error handler failed 3.
- **Test database:** the save tests use a real local Postgres database (`roadtrip_share_test`), not a fake Prisma, so they exercise the real SQL, constraints and transaction. Each test starts by deleting every trip. The test file refuses to run if its database URL mentions Supabase.
- **Rate limits (56 tests in total now):** the 31st request a minute to an ORS route gets 429 with RateLimit headers, the ORS limit is shared across search, routing and saving, another IP isn't affected, and the 121st request a minute to any route gets 429. Tests give each request its own `X-Forwarded-For` address so they don't use up each other's limits. Removing the limit from `/route` failed 2 tests, and not trusting the proxy failed 14, because every request then looked like one user.
- **Login tokens (`auth.test.ts`, 69 tests in total now):** the tests make their own ES256 key pair and serve the public key from a small local server at the same path Supabase uses, so the real download-and-check code runs. A valid token gives the user ID and email. Expired, wrong issuer, wrong audience (`anon`), signed by another key, no user ID, unsigned (`alg: none`), junk and empty tokens are all rejected as invalid logins. A key download that returns 500 or can't connect is *not* reported as an invalid login. Removing the audience, issuer or user ID check each failed 1 test, treating every jose error as a bad login failed 1, and removing the error mapping failed 7.
- **Also covered:** the web app may send an `Authorization` header (the CORS preflight). Blocking it failed that test.
- **Saving with a login (79 tests in total now):** the app tests start the same fake Supabase and send a token it signed. A save stores `ownerId` and creates the User row. A second save reuses it. Another user's token saves under their ID. A failed save rolls back the new User row too. No header, an empty token, a `Basic` scheme, an expired token, the `anon` audience and junk all get 401 without calling ORS or saving anything. A missing login is reported before invalid input. The API refuses to start without `SUPABASE_URL`. Saving without `ownerId` failed 3 tests. Creating the User outside the transaction failed 1. Accepting any scheme failed 1. Checking the login after validation failed 1. Treating a bad token as an outage failed 3.
- **Not covered by an app test:** the 503 when Supabase's keys can't be downloaded. The checker's side is tested in `auth.test.ts`, but once the app has fetched the keys, jose caches them, so making the download fail mid-run isn't possible without restarting the app. The `app.ts` branch that turns it into 503 is three lines.
- **Planned:** a faked ORS for `/places` success.

## Interview deep-dive points

**Why put an API between the browser and the database?**
Anything sent to the browser can be read by users, so the ORS key has to stay on a server. Having one API also puts validation, size limits and rate limits in one place. The cost is a second app to deploy, an extra network hop, and slow first responses on Render's free plan.

**CORS is not security.**
CORS only controls which web pages a browser lets read our responses. Tools like curl or scripts ignore it completely. Real protection has to live in the API: validation, rate limits and, later, authentication.

**Why unguessable trip IDs? (planned)**
With no login, a trip's link is the only thing standing between it and everyone else. That's a "capability URL", like an unlisted YouTube link. Sequential IDs (`/trips/1`, `/trips/2`) would let anyone list every trip. The tradeoff: anyone who has the link can see the trip, and there's no way to revoke a link without changing the ID.

**How the unguessable ID works (built)**
`Trip.id` defaults to Postgres's `gen_random_uuid()`, a version 4 UUID with 122 random bits from a cryptographically secure generator. Guessing a valid one is hopeless: even a billion guesses a second for years wouldn't find one. The database makes the ID, so any way of inserting a trip gets a random one. Rejected: auto-increment numbers (`/trips/1`, `/trips/2`, which anyone can list) and the older `cuid()` (designed to be unique, not to be secret).

**Why the same 404 for a malformed ID and an unknown one**
`GET /trips/not-a-uuid` and `GET /trips/<random-uuid>` both answer `404 Trip not found.` The format check runs first, so junk never reaches Postgres. Postgres would reject it with an error, which would otherwise surface as a misleading 500. Giving one answer for both also means the API never hints at which IDs exist. Prisma sends the ID as a query parameter, not pasted into the SQL, so an ID like `' OR 1=1 --` couldn't inject SQL anyway. The format check is a second layer, and a test covers it.

**Why the leg query has an ORDER BY**
SQL returns rows in no guaranteed order unless you ask for one. In testing, Postgres happened to return legs in the order they were saved, so a version without ordering passed every test. We added an explicit `ORDER BY` on the from-stop's position, plus a test that stores legs last-first, which fails without it.

**Why store legs instead of recalculating routes?**
A Leg stores the road path, distance and time between two stops. Opening a trip, or later copying it with Recreate, reads these rows instead of calling OpenRouteService again. That's faster, uses none of the routing quota, and the trip still shows its route even if ORS is down or its roads data changes. The tradeoff is size: a long leg can be thousands of points of JSON. We store it as `jsonb` because we only ever read it back whole. If we needed queries like "trips that pass through Oregon", we'd use PostGIS geometry columns instead.

**Why the API recalculates the route when saving, instead of trusting the browser's**
The browser already has the route from `/route`, so it could send it with the save. We don't, for two reasons. First, trust: anything from the browser can be faked, so the API would have to check thousands of coordinates and that each leg really connects its stops. Recalculating is simpler and always correct. Second, size: a long route is about 200 KB of JSON, over Express's default 100 KB body limit, and that limit is a protection we want to keep (task 28). The cost is one extra ORS call per save. Saves are rare compared with route previews, so that's cheap.

**Why save a trip in one transaction? (built)**
A trip is a Trip row plus many Stop and Leg rows, written in two steps: the trip with its stops, then the legs, which need the new stops' IDs. If the second step failed without a transaction, a trip with stops but no route would be left behind. Inside `prisma.$transaction`, a failure undoes everything. A test proves it: it makes creating the legs fail after the trip and stops were written, then checks the database has 0 trips and 0 stops. Removing the transaction makes that test fail.

The ORS call happens *before* the transaction starts. An open transaction holds a database connection (and possibly row locks) the whole time, so it shouldn't wait on a slow outside service. Interactive transactions in Prisma also time out after 5 seconds by default.

**How React and MapLibre work together**
React describes the page as a function of state. MapLibre is an outside object that you change by calling methods on it. `TripMap.tsx` connects the two: one `useEffect` creates the map once and removes it on unmount, and a second effect, which runs when the start, stops or end change, removes the old markers and adds new ones. Redrawing every marker is simpler than working out which ones changed, and a trip only has a handful of places. Popups use `setText`, not `setHTML`, because place names come from an outside service and must never be treated as HTML (that would allow cross-site scripting).

**Why validate when ORS would reject bad input anyway?**
Every request that reaches ORS uses our quota, even a failed one. Checking first means bad input costs nothing, gives the user a clear 400 instead of a confusing 502, and only `lat` and `lng` are passed on, so nothing unexpected in a request body reaches ORS. The 25-point limit is below ORS's own 50, so one request can't use a big share of the quota.

**How the API knows who's logged in (built in task 34, used from task 36)**
Supabase handles passwords. After login, the browser holds a signed token (a JWT) saying "this is user X, valid for an hour", and sends it as `Authorization: Bearer ...`. The API checks it in `auth.ts` without calling Supabase. Supabase signs tokens with a private key and publishes the public key, and `jose` downloads and caches that key list. The check covers the signature, the issuer (our project, not someone else's Supabase), the audience (`authenticated`, because Supabase's public key is itself a token with audience `anon`), the expiry, and the algorithm (ES256 only, so a token can't claim `alg: none` or switch to a weaker scheme). A bad token and "couldn't download the keys" are different errors, so a Supabase outage shows "try again" rather than "your login is invalid". The tradeoff of checking locally: a token stays valid until it expires even after logout. Asking Supabase on every request would fix that, at the cost of a network call on each save.

**Out-of-order responses (a race condition)**
Requests don't always finish in the order they were sent. If the user adds a stop and then quickly changes the end, the first route request might come back last and draw a route for a trip that no longer exists. The fix is the `isCurrent` flag in `App.tsx`'s effect: React runs the cleanup before the next effect, which marks the old request as stale, and stale answers are dropped. An alternative is `AbortController`, which cancels the old request outright. That saves bandwidth, but each route still costs ORS quota once the request reaches the API.

**Failure modes to know**
- **The provider moves or changes its API:** this already happened. ORS switched off `api.openrouteservice.org` on 2026-11-24 (it now returns 410 Gone) and moved to `api.heigit.org`. Because every ORS call lives in `ors.ts`, the fix was changing one base URL and one path.
- **ORS is down or slow:** routing fails, and the page says "Routing is unavailable right now." A straight-line fallback with retry is in the backlog.
- **ORS's free plan limits:** routes over 6,000 km are refused (ORS error code 2004). We found this by testing, not from the docs, after an ambiguous search ("Sacramento" listed Colonia del Sacramento, Uruguay, first) produced a Seattle → Uruguay trip that showed "routing is unavailable". It now gets its own 422 message and a test. The general lesson: map the provider's specific errors to messages users can act on, and keep everything else as a generic 502.
- **The browser caches `/health`:** the page could say "ok" while the API is down. We saw this happen locally (fix in the backlog).
- **A library's helper file is left out of the build:** MapLibre loads a separate worker file whose address it works out at runtime, so Vite didn't include it. The map drew only a faint background. The lesson: check the production build, not just the dev server. The fix is in DECISIONS.md.
- **OpenFreeMap is down:** the map is blank, but search and the trip list still work, since they don't depend on it.
- **A setting is missing:** the API refuses to start and the web build fails, each with a message naming the missing setting. That's deliberate: the failure shows up in the Render or Vercel deploy log instead of as a broken site.

**Why the browser never talks to the database directly**
Supabase can generate a REST API for every table (its "Data API"), which the browser could call with a public key. We turned it off when creating the project, so the only way to reach the data is through our Express API, where validation and rate limits live. Row-level security is still turned on for every table, as a second layer: if the Data API were ever switched back on, or a public key leaked, RLS would still block reads and writes. Prisma connects as the table owner, which Postgres lets bypass RLS, so RLS doesn't get in our API's way.

**Request size limit (built)**
`express.json({ limit: "10kb" })` refuses bodies over 10 KB with `413 Request is too large.` before reading them into memory or parsing them. The biggest valid request, a trip with 25 places with 200-character names, is about 7 KB, and a test checks it still gets through. Without a limit (Express's default is 100 KB), anyone could make the server read and parse large bodies over and over, using memory and CPU for nothing. A final error handler, Express's 4-argument middleware, turns the body parser's errors into the same `{ error }` JSON as everything else. Express's default would be an HTML page: 413 for too large, and 400 for a body that isn't valid JSON.

**Rate limiting (built)**
`express-rate-limit` counts requests per IP address per minute. Every route allows 120. The three routes that call OpenRouteService (`/places`, `/route`, `POST /trips`) share a stricter 30, because each of those spends our ORS quota, while planning a real trip takes only a handful. Over the limit, the answer is `429 Too many requests` with `RateLimit` headers saying when to retry. The limiter runs before validation, so even bad requests count.

The subtle part is **which IP**. On Render, every request reaches the API through a chain of proxies, so the connection's address is a proxy's, the same for everyone. Each proxy appends the address it saw to the `X-Forwarded-For` header, and `app.set("trust proxy", N)` tells Express how many of those entries to skip from the right. Trusting too few proxies lumps every user into one bucket, so one busy user would block everyone. Trusting too many lets clients fake their address by sending their own header, and dodge the limit.

**We got this wrong at first, and found it by measuring.** Task 29 assumed one proxy. On the live site, the limiter's partition key (the `pk` in its `RateLimit-Policy` header, a hash of the address it counts) didn't match a hash of our real public address. A temporary `/debug/ip` route showed Render's `X-Forwarded-For` has **3 entries**, with the visitor first. With `trust proxy 1`, the API had been limiting a Render proxy's address. It's now `3`, the debug route is gone, and a test copies Render's chain with a fake address in front, checking the limit can't be dodged. That test fails if the number is too high.

Limits stop one client from burning through the quota. They don't protect the *daily* ORS quota from many clients at once. That would need a global limit, or caching of repeated searches and routes.

**Checked on the live site (task 30)**
- The whole flow on Vercel took 6.6 s: search, pick Seattle → Portland → San Francisco, see the route (1,321 km · 14 h 19 min), save, and get the link. Opening the link in a new tab showed the trip, which proves the Vercel rewrite works.
- An impossible route answers `422 No driving route connects these places.`, a 20 KB body answers 413, and an unknown trip answers 404, which also shows Render reaches the database.
- The public web bundle (1.2 MB) contains the API's address but not the ORS key or the database password.
- The rate limiter counts each visitor's real address (`trust proxy 3`), and ignores faked ones.

**Login checked on the live site (task 37)**
- The first check after pushing found the API still accepting saves without a login: Render was still serving the previous deploy. The new deploy finished a few minutes later. The two test trips this created were deleted. Lesson: check the deployed behavior, not just the dashboard's "live".
- Then: a save with no login answers 401 "Log in to save trips.", and a fake token answers 401 "Your login has expired…". An old shared trip still opens without logging in.
- Logged in on Vercel, a save worked, and its link opened in a logged-out (incognito) window. In the database, that trip's `ownerId` matches a `User` row. Trips from before login still have no owner.

**What would change at scale**
- Split MapLibre into its own bundle that loads after the page appears (it's most of the 1.2 MB bundle), or host our own map tiles instead of relying on OpenFreeMap's free servers.
- Cache popular ORS results, since place search and routes for the same inputs rarely change.
- A separate Supabase project for development, so local testing and migrations can't touch live data, with migrations applied to production by `prisma migrate deploy` as a deploy step.
- Put the API and database in the same region. The Supabase project is in US East (Virginia) because the setup form only offered "Americas". Every query from the API crosses that distance.
- Move rate limiting from the API's memory to a shared store such as Redis, once there's more than one API server.
- Store route geometry more compactly, or in PostGIS if we ever need queries like "trips near me".
