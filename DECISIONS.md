# Decisions

## Saving requires a login: checked first, owner written in the save transaction
- **How this was decided:** Claude picked the details (2027-01-01, task 36), following the decision that saving needs an account.
- **Chose:**
  - `POST /trips` checks the login before validation and before calling ORS. No token or a bad one gets 401. Failing to get Supabase's keys gets 503.
  - The User row is created inside the save transaction, with `createMany({ skipDuplicates: true })`, which Prisma sends as `INSERT ... ON CONFLICT DO NOTHING`.
  - `SUPABASE_URL` is a required setting: the API won't start without it.
- **Rejected:**
  - **Prisma's `upsert`:** logging its SQL showed a SELECT followed by an INSERT, so two first saves at the same moment could both try to insert and one would fail. `ON CONFLICT DO NOTHING` is one statement. Three parallel inserts made exactly one row with no errors.
  - **Creating the User on login (a separate endpoint):** an extra request and route for no benefit now. Users who never save don't need a row.
  - **Validating before checking the login:** would spend effort on, and give feedback to, anonymous callers. Checking first keeps ORS quota for logged-in users.
  - **One error message for every bad token:** kept to two (no login vs. expired or invalid) so the web app can say something useful.
- **Why:** every new trip gets an owner, enforced where it can't be skipped, and a failed save leaves no stray User row.
- **Downside:**
  - "Your login has expired" is also shown for forged or junk tokens. That's fine for real users, who only ever send a token from Supabase.
  - The 503 path isn't covered by an app test (see ARCHITECTURE.md, Testing).

## User table keyed by the Supabase user ID, and an optional trip owner
- **How this was decided:** Claude picked the design (2027-01-01, task 35), following the login decision that every new trip has an owner.
- **Chose:**
  - A `User` table whose `id` is the Supabase Auth user ID. It holds only `createdAt` for now.
  - `Trip.ownerId`, nullable, with a foreign key to `User` and an index.
  - Created on the test database with `migrate dev`, applied to Supabase with `migrate deploy`.
- **Rejected:**
  - **Our own generated user ID plus a `supabaseId` column:** one more lookup on every request, for no benefit while Supabase is the only login.
  - **A foreign key straight to Supabase's `auth.users` table:** ties our schema to Supabase's internal schema, which Prisma doesn't manage and the test database doesn't have.
  - **Making `ownerId` required:** the 6 trips saved before login would need a fake owner or deleting.
  - **Copying the email into `User`:** a second copy that can go stale. Supabase already has it.
- **Why:** the simplest link from a verified token to our data. The nullable column keeps old shared links working.
- **Downside:**
  - The database can't stop a new trip from having no owner. The API has to enforce it, and a test must cover it (task 36).
  - A `User` row appears only when someone first saves, so users who never save aren't in our table.

## Checking login tokens in the API with jose and Supabase's public keys
- **How this was decided:** I approved adding `jose`. Claude picked the approach (2026-12-31, task 34).
- **Chose:**
  - `jose` 6.3.1 (no dependencies of its own) checks each token in `api/src/auth.ts`.
  - The check uses the public keys Supabase publishes at `/auth/v1/.well-known/jwks.json`. Our project signs with ES256 key pairs (checked 2026-12-31: one ES256 key listed).
  - It checks the signature, the issuer (our project), the audience (`authenticated`, so the public key can't pass as a login), the expiry, and that the algorithm is ES256.
  - Bad tokens become `InvalidLoginError` (to become 401). Failing to download the keys is a different error (to become a 5xx), so a Supabase outage doesn't tell users their login is wrong.
- **Rejected:**
  - **Asking Supabase about every token** (`supabase.auth.getUser(token)`): simplest and catches logged-out sessions immediately, but adds a network round trip to Supabase on every save and fails whenever Supabase is slow.
  - **The shared JWT secret** (the older HS256 setup): one more secret to store on Render, and anyone holding it could forge logins.
  - **Writing the check by hand with Node's crypto:** easy to get subtly wrong (algorithm confusion, key rotation, claim checks).
- **Why:** checking locally is fast and needs no secret. jose caches the keys and refetches when it sees an unknown key ID, so a key rotation in Supabase needs no change here.
- **Downside:**
  - A token stays valid until it expires (an hour by default), even after the user logs out. Supabase can't revoke it early from our side.
  - "Which jose errors mean a bad token" is a list we maintain. jose uses its generic error for a failed key download, so "any jose error means 401" would have been wrong. A test covers it.

## Login: email and password, and an account is needed only to save
- **How this was decided:** I chose both (2026-12-31), from options Claude laid out.
- **Chose:**
  - Supabase Auth with email and password, with "Confirm email" turned off.
  - Anyone can search and see routes, but saving needs an account, so every new trip has an owner.
  - Shared links still open without logging in.
  - Trips saved before login stay viewable, with no owner.
- **Rejected:**
  - **GitHub sign-in:** one click, but it needs a GitHub OAuth app and shuts out people without GitHub.
  - **Magic links:** Supabase's free plan sends only a few emails an hour, which could block a live demo.
  - **Keeping guest saving:** trips with no owner can't be edited or recreated later, and it's more cases to handle.
  - **Requiring login for everything:** interviewers would have to sign up before seeing anything.
- **Why:** the fastest way for anyone to try the app while still giving every saved trip an owner, which editing, publishing and Recreate all need.
- **Downside:**
  - With confirmation off, nobody checks that an email address is real, and there's no password reset without email.
  - We store no passwords ourselves (Supabase does), but we depend on Supabase Auth's availability.

## Rate limiting with express-rate-limit, per IP, in memory
- **How this was decided:** I approved adding `express-rate-limit`. Claude picked the limits and setup (2026-12-31, task 29).
- **Chose:**
  - `express-rate-limit` 8.7.6.
  - 120 requests a minute per IP on every route, plus a shared 30 a minute for the routes that call OpenRouteService.
  - Counts kept in the server's memory.
  - `app.set("trust proxy", 3)` for Render's proxies. It started as 1 and was corrected to 3 after measuring on the live site in task 30.
- **Rejected:**
  - **Writing a limiter by hand.** Short, but easy to get wrong: windows, headers, IPv6 addresses.
  - **A Redis-backed store.** A new service to run, and only needed with more than one API server.
  - **Per-route limits for each ORS route.** One shared ORS limit matches what we're protecting: one quota.
- **Why:** it's the standard, maintained library, with only 2 small dependencies. In-memory counting is correct while there's one server. Trusting exactly Render's 3 proxies means each visitor gets their own limit, and nobody can fake an address to dodge it.
- **Downside:**
  - Counts reset whenever the server restarts (Render's free plan sleeps and wakes often), and wouldn't be shared if we ran several servers.
  - Users behind one shared address (a school or office network) share a limit.
  - The `trust proxy` number is tied to Render's current proxy chain. If Render changes it, limits silently go wrong. The way to check is in ARCHITECTURE.md (compare the `pk` in the `RateLimit-Policy` header with a hash of your own address).
  - Per-IP limits don't protect the daily ORS quota from many clients at once.

## 10 KB request body limit, with JSON error answers
- **How this was decided:** Claude picked the number (2026-12-31, task 28).
- **Chose:**
  - `express.json({ limit: "10kb" })`.
  - A final Express error handler that answers 413 for too large, 400 for invalid JSON, and 500 for anything else, all in `{ error }` JSON.
- **Rejected:**
  - **Express's default of 100 KB,** about 14 times the largest valid request.
  - **A separate limit per route.** One limit covers both routes, since both bodies are small.
- **Why:** the limit is a cheap first defense against requests built to waste memory and CPU, and the API refuses them before parsing. Keeping every error in one JSON shape means the web app's `ApiError` handling works for these too.
- **Downside:**
  - The limit has to grow if bodies grow, for example notes per stop after the MVP. A test with the biggest valid trip will fail first and flag it.
  - It doesn't limit how *many* requests arrive. That's rate limiting (task 29).

## Read the trip ID from the address, with no routing library
- **How this was decided:** Claude proposed this and I approved it (2026-12-30, task 27).
- **Chose:** `main.tsx` checks the address once and shows either the saved trip page or the planner. A rewrite in `web/vercel.json` serves the app at `/trips/<id>`.
- **Rejected:** a routing library such as React Router.
- **Why:** the app has only two pages, so a library would be a dependency we don't need yet.
- **Downside:** moving between pages reloads the whole app, and an unknown address shows the planner instead of a "not found" page. If login, Explore and editing add more pages, a routing library will probably be worth it.

## A separate Express API between the browser and Supabase
- **How this was decided:** I inherited this choice from the project brief rather than choosing it myself. I learned the reasons afterward (2026-12-23).
- **Chose:** the browser talks only to our Express API, and only the API talks to OpenRouteService and the database.
- **Rejected:** having the browser call Supabase directly with the Supabase client, protected only by row-level security.
- **Why:** anything sent to the browser can be read by users. The OpenRouteService key has to stay secret, so ORS calls must come from a server. With one API in the middle, validation, size limits and rate limits also live in one place.
- **Downside:** there's a second app to write, deploy and keep running, and every request takes an extra hop. On Render's free plan, the API can be slow to respond after it has been idle.

## Validate /places input with a plain check, not a validation library
- **How this was decided:** Claude picked this (2026-12-25).
- **Chose:** an `if` in the route. `q` must be a single string that isn't blank and is at most 100 characters, otherwise the API returns 400 with `{ error }`. The text is trimmed before it goes to ORS.
- **Rejected:** a schema library such as Zod. It's useful for bigger inputs, but too much for one field.
- **Why:** it's the simplest check that works, and it runs before ORS, so junk requests don't use up the free quota. The 100-character limit is our choice: generous for any place name, and it blocks oversized input.
- **Downside:** hand-written checks get repetitive as inputs grow. We'll decide again for `POST /trips` (task 23), which has a nested body with many stops.

## OpenRouteService for place search and routing, called through api.heigit.org
- **How this was decided:** I asked whether we could skip ORS. Claude compared it with free public servers and recommended ORS for the final app, and I agreed (2026-12-25).
- **Chose:** OpenRouteService for both place search (its Pelias geocoder) and driving routes, with one free key. All ORS calls live in `api/src/ors.ts`, and the key is sent in the `Authorization` header.
- **Rejected:** Photon (place search) plus the OSRM demo server (routing). Both work with no key, but they're public servers run as a courtesy, with fair-use limits and no guarantees, so they don't fit a deployed app. Starting with them would have meant redoing the work when moving to ORS.
- **Why:** one provider with a personal key and quota, meant for apps like this, covering both jobs. Sending the key in a header rather than the URL keeps it out of logs.
- **Downside:** a secret to manage (in `api/.env` and on Render) and a limited free quota, which the rate limiting in task 29 protects. We also depend on ORS staying available. It already moved once: `api.openrouteservice.org` has returned 410 Gone since 2026-11-24, and the service now lives at `api.heigit.org` (`/pelias/v1/search` for search, `/openrouteservice/v2/directions` for routes). Keeping every ORS call in one file made that a one-line change.
- **Checked:** real searches through our API return correct results, for example "Springfield" gives 5 cities with names and coordinates.

## Host the API on Render, not AWS
- **How this was decided:** I asked about AWS, Claude compared the options, and I chose to stay with Render (2026-12-25).
- **Chose:** a Render web service on the free plan, built from the `api/` folder of the GitHub repo.
- **Rejected:** AWS. App Runner, the AWS service closest to Render, stopped taking new customers on 2026-04-30. Lambda with a Function URL would need an adapter library and a deploy script. ECS Express Mode and EC2 need more setup and cost money every month. New AWS accounts get credits, but a Free plan account closes after 6 months.
- **Why:** Render takes minutes to set up, includes HTTPS (required because the Vercel site uses HTTPS), and its free plan has no end date. That keeps the two weeks for the actual trip features.
- **Downside:** the free plan sleeps after about 15 minutes without traffic, so the first request after that can take up to a minute. There's also no AWS experience to point to on my resume.

## Fake ORS in tests by mocking fetch, with no library
- **How this was decided:** Claude picked this (2026-12-27, task 16).
- **Chose:** `mock.method(globalThis, "fetch", ...)` from Node's built-in test runner. It answers calls to `api.heigit.org` with a canned response and passes every other call through.
- **Rejected:** a mocking library like `nock` or `msw` (a new dependency), and passing a fake ORS client into the app (more code just to make testing possible).
- **Why:** no new dependency and no change to the app's code, while tests can still check what ORS was sent, and that bad input never reached it.
- **Downside:** it only works because `ors.ts` uses the global `fetch`. The canned responses are copied by hand from real ORS responses, so if ORS changes its format, the tests keep passing while the live app breaks. The manual checks against real ORS cover that gap for now.

## Node's built-in test runner, calling the real app over HTTP
- **How this was decided:** Claude picked this (2026-12-24).
- **Chose:** `node:test` with `node:assert`, run through `tsx --test` (`npm test` in api/). Each test file starts the real Express app on port 0 (the OS picks a free port) and calls it with the built-in `fetch`.
- **Rejected:** Vitest or Jest with Supertest. They're popular and have nicer output and mocking, but they add dependencies we don't need yet.
- **Why:** no new dependencies, and the tests send real HTTP requests, so they check what a browser would actually get (status, JSON, CORS header). This works because `app.ts` and `index.ts` are separate files.
- **Downside:** fewer conveniences than Vitest (less helpful diffs, more manual mocking). Once tests call OpenRouteService or the database, we'll have to decide how to fake those, and that may be the moment to switch.
- **Checked:** changing `/health` to return `"broken"` made the first test fail, so the tests do catch regressions.

## Missing settings stop the app instead of falling back to localhost
- **How this was decided:** Claude picked this (2026-12-24) after the audit found silent fallbacks.
- **Chose:** the API throws at startup if `WEB_ORIGIN` is missing, and the web build fails if `VITE_API_URL` is missing (checked in `vite.config.ts`). Both apps now need their `.env` file locally.
- **Rejected:** keeping the localhost fallbacks, or falling back only in development.
- **Why:** with fallbacks, forgetting a setting on Render or Vercel deploys "successfully", but the site can't reach the API, and the only clue is a CORS error in the browser console. Failing at startup or build time puts a clear message in the deploy log, before any user sees it. Treating development and production the same way also means one rule to remember.
- **Downside:** someone who clones the repo must create both `.env` files before anything runs. `VITE_API_URL` is fixed when the site is built, so changing it on Vercel needs a rebuild.

## Load api/.env with Node's built-in --env-file flag
- **How this was decided:** I asked Claude to pick the most straightforward option (2026-12-24).
- **Chose:** `tsx watch --env-file=.env` in the `dev` script only. In production, Render supplies the settings directly, so the `start` script doesn't load a file.
- **Rejected:** the `dotenv` library, which would mean adding a package to do something Node now does by itself.
- **Why:** it's one line with no new dependency.
- **Downside:** the API won't start locally without an `api/.env` file, so anyone who clones the repo has to copy `.env.example` first. The README (task 8) has to say this. It also needs Node 20.6 or newer, which our `"node": ">=22"` setting already requires.

## Test saving against a real local Postgres, not a mocked Prisma
- **How this was decided:** Claude picked this (2026-12-30, task 24). Postgres.app was already installed.
- **Chose:**
  - A local database `roadtrip_share_test`, migrated with `prisma migrate deploy`.
  - The test file sets `DATABASE_URL` to it and refuses to run if the URL mentions Supabase.
  - Every trip is deleted before each test.
  - The app exports its `prisma` client so tests can inspect what was saved.
- **Rejected:**
  - **Testing against Supabase,** our only database, the live one. The tests delete every trip.
  - **A second Supabase project for tests,** which is slower and needs the network.
  - **Mocking Prisma,** which wouldn't test the real SQL, the unique rules or the transaction.
- **Why:** the riskiest part of saving is the database behavior itself: the transaction rolling back and the constraints holding. Only a real Postgres tests that. A local one is fast (the whole suite runs in under a second) and can't touch live data.
- **Downside:**
  - Anyone running the tests needs Postgres installed, plus a one-time setup (in the README).
  - The test database must be migrated again after each new migration.
  - Local Postgres is version 18 while Supabase runs 17. Fine for what we use, but not identical.
- **Also:** two existing local databases (`roadtrip`, `roadtrip_test`) belong to an earlier project and were left alone.

## Saving a trip: the browser sends title and places, and the API recalculates the route
- **How this was decided:** I chose the title behavior (option 1: filled in automatically, editable). Claude chose not to accept a route from the browser (2026-12-27, task 23).
- **Chose:**
  - `POST /trips` takes `{ title, places: [{ name, lat, lng }] }`. The title box starts as "<start> to <end>".
  - Saving (task 24) asks ORS for the route again, so the stored legs always match the stored stops.
  - Validation is a plain function (`parseTripInput`) that returns either the cleaned trip or a message naming the problem.
- **Rejected:**
  - **A required title** (an extra step before every save), or **no title.**
  - **Having the browser send the route it already has.** It can be faked, it's slow to check, and a long route is about 200 KB, which is over Express's 100 KB default body limit.
  - **Zod.** Still not needed: two fields and a list are easy to check by hand, and the tests cover it.
- **Built in task 26:** the suggested title follows the start and end until the user edits it (`customTitle` is `null` until then). Save is disabled until a route has been found.
- **Why:** a trip always has a sensible name with no extra click. The database only ever holds routes the API worked out itself. Requests stay small.
- **Downside:**
  - One extra ORS call per save, and saving fails if ORS is down at that moment. The straight-line fallback is in the backlog.
  - The route saved could, in rare cases, differ from the preview the user saw if ORS's road data changed in between.

## Stop and Leg tables: database-enforced order, cascade deletes, route stored as JSON
- **How this was decided:** Claude picked this (2026-12-27, task 21).
- **Chose:**
  - `Stop.position`, with a unique rule on `(tripId, position)`, for the order.
  - `Leg` points to its from and to stops, with a unique rule on `fromStopId`.
  - `ON DELETE CASCADE` from Trip to Stop and Leg.
  - The leg's road path stored as `jsonb` (a GeoJSON LineString).
  - UUID IDs on every table.
- **Rejected:**
  - **Keeping the order as a list inside Trip,** which would make stops impossible to query or reference.
  - **Recalculating routes on every load.**
  - **PostGIS geometry columns,** which bring more setup for queries we don't need.
- **Why:** the database itself refuses an ambiguous order or a stop with two outgoing legs, so a bug in the API can't save a broken trip. Cascades mean deleting a trip can't leave orphans. Stored legs make loading and Recreate fast and independent of ORS. We checked all of this against the real database.
- **Downside:**
  - Reordering stops (backlog) will need care: swapping two positions breaks the unique rule partway through unless it's done in a transaction with a temporary position.
  - `jsonb` paths are large and can't be searched by location.
  - ORS returns one path for the whole route, so saving (task 24) has to cut it into legs using ORS's `way_points` (where each stop falls in the path).
- **Also found:** in Prisma 7, `prisma migrate dev` no longer regenerates the client, so `npx prisma generate` must follow it. The first check failed because the client didn't yet know about Stop. The comment in `schema.prisma` now says so.

## Prisma 7.10.1, set up by hand, with Postgres-generated UUIDs
- **How this was decided:** I approved adding Prisma (named in the brief). Claude picked the version and setup (2026-12-27, task 20).
- **Chose:**
  - Prisma **7.10.1**, pinned to the exact version. It needs three packages: `prisma` (the command-line tool, dev only), `@prisma/client`, and `@prisma/adapter-pg`, which brings in the `pg` driver.
  - `schema.prisma` and `prisma.config.ts` written by hand. The config loads `.env` with Node's built-in `process.loadEnvFile()`.
  - Trip IDs from Postgres's `gen_random_uuid()`.
  - The generated client lives in `src/generated/`, isn't committed, and is rebuilt by `postinstall` and `build`.
- **Rejected:**
  - **Prisma 8.0.1**, released 2026-12-22, five days before. It's a major rewrite, and its client package was still at 7.x, so the parts didn't match yet.
  - **Running `prisma init` in the repo.** It also writes its own `.env` and about 80 AI-assistant files. We saw that by running it in a scratch folder first.
  - **The `dotenv` package,** which Prisma's template expects.
  - **`cuid()` or auto-increment IDs.**
  - **Committing generated code.**
- **Why:** a stable release with matching parts and documentation. No extra packages. Every file in the setup is small enough to explain. Postgres's UUIDs come from a secure random generator, so trip links can't be guessed or listed.
- **Downside:**
  - `npm audit` reports 4 "high" issues, all inside the `prisma` command-line tool: a slow-regex bug in its config parser (`effect`) and a MySQL injection issue (`mysql2`, which we don't use). The running API doesn't load either library. The fix npm offers is Prisma 8, so we'll revisit once Prisma 8 settles.
  - Pinning means we get no automatic updates.
  - UUIDs are long in URLs (36 characters).
  - Local development and the live site share one database.

## Supabase project settings: session pooler, Data API off, automatic RLS
- **How this was decided:** Claude recommended these while I created the project (2026-12-27, task 19).
- **Chose:**
  - Connect through the **session pooler** (`pooler.supabase.com:5432`).
  - Turn **off** the Data API and automatic API access for new tables.
  - Turn **on** "Enable RLS on new tables automatically". It adds an `ensure_rls` trigger to the database, which we checked is active.
- **Rejected:**
  - The direct connection (`db.<project>.supabase.co`), which is IPv6-only, and Render can't connect to IPv6.
  - The transaction pooler (port 6543), which is built for serverless functions that open a new connection per request. Our API is a long-running server, and Prisma needs extra settings to work with it.
  - Leaving the Data API on.
- **Why:** the session pooler works from both my laptop and Render with one connection string. With the Data API off, the only way into the data is our API, where validation and rate limits live. Automatic RLS means no table can be accidentally left open, and the brief requires RLS on every table.
- **Downside:** the pooler adds a small hop compared with a direct connection. If we ever want Supabase's generated API or client-side queries, we'd have to turn the Data API back on and write RLS policies. The database ended up in US East (Virginia) because the form only offered "Americas", so the API and database may be in different regions (a little extra time per query). Free projects pause after 7 days with no activity, so the database has to be woken up before a demo.

## POST /route: separate errors for "no road connects these places" and "routing is down"
- **How this was decided:** Claude picked this (2026-12-27, task 15) after testing ORS directly. A route with no road path (Seattle to Honolulu) returns 404 "Route could not be found", while a bad key or an outage returns other errors.
- **Chose:** `ors.ts` throws a `NoRouteError` for that 404, and the route answers 422 with "No driving route connects these places." Any other ORS failure answers 502 with "Routing is unavailable right now." The real error is logged on the server only.
- **Rejected:** one 502 for every failure. The user couldn't tell "pick different places" apart from "try again later".
- **Why:** the user needs to know whether to change their trip or wait.
- **Added in task 18:** ORS's free plan refuses routes over 6,000 km with a 400 and error code 2004. We found this when a Seattle → Uruguay trip showed "Routing is unavailable right now", which was wrong. It's now also a `NoRouteError` (422) with the message "This trip is too long to route. The limit is 6,000 km of driving." Any other 400 is still a 502, since it would mean our API sent something ORS didn't accept.
- **Downside:** this relies on ORS keeping its 404 meaning and its 2004 code. If ORS starts returning 404 for something else, we'd show the wrong message. A test with a faked ORS (added in task 16) pins down what we expect.
- **Also chose:** to return the route as GeoJSON with distance and duration for each leg, not just the totals, since MapLibre draws GeoJSON directly and the data model stores one Leg row per pair of places. A long route is large (about 7,700 points for Seattle to San Francisco). If that becomes a problem, ORS can return a compressed encoded line instead.

## MapLibre GL JS with OpenFreeMap tiles for the map
- **How this was decided:** the project brief named MapLibre and OpenFreeMap. Claude recommended keeping them, and I approved adding the dependency (2026-12-26, task 13).
- **Chose:** `maplibre-gl` in web/, drawing OpenFreeMap's free hosted "liberty" style. One component, `TripMap.tsx`, creates the map in a `useEffect` and removes it on unmount.
- **Rejected:** Leaflet (smaller, but built for image tiles, and OpenFreeMap serves vector tiles), and Google Maps or Mapbox (both need an account and an API key, and charge past a free quota).
- **Why:** free, no key, no account, and vector tiles stay sharp at every zoom level. No key also means nothing secret ends up in the browser bundle.
- **Downside:** MapLibre is large. The web bundle went from about 220 kB to 1.2 MB (330 kB gzipped), plus a 500 kB worker file, and Vite now warns about the bundle size. It also needs WebGL, so very old devices can't show the map. We rely on OpenFreeMap's free public servers, which come with no uptime guarantee.
- **Problem found:** MapLibre works out its worker file's address at runtime, so Vite didn't copy that file into the build. The map showed only a faint background, with "Worker failed to load" in the console. This happened in both the dev server and the production build. The fix imports the worker with Vite's `?url` suffix and passes the address to MapLibre's `setWorkerUrl`. Checked in both the dev server and a production build.

## Separate app.ts and index.ts in the API
- **Chose:** `app.ts` defines the routes and `index.ts` starts the server.
- **Rejected:** one file that does both.
- **Why:** tests can import the app without opening a port.

## CORS on the API instead of a Vite proxy
- **Chose:** the `cors` package, allowing only our web app's address.
- **Rejected:** forwarding API calls through Vite's dev server.
- **Why:** the web app and API will have different addresses in production, and the proxy only works in development.
- **Note:** CORS controls which websites can read responses in a browser. It is not a login or ownership check.
