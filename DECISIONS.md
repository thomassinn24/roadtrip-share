# Decisions

## A separate Express API between the browser and Supabase
- **How this was decided:** I inherited this choice from the project brief rather than choosing it myself. I learned the reasons afterward (2026-12-23).
- **Chose:** the browser talks only to our Express API, and only the API talks to OpenRouteService and the database.
- **Rejected:** having the browser call Supabase directly with the Supabase client, protected only by row-level security.
- **Why:** anything sent to the browser can be read by users. The OpenRouteService key has to stay secret, so ORS calls must come from a server. With one API in the middle, validation, size limits and rate limits also live in one place.
- **Downside:** there's a second app to write, deploy and keep running, and every request takes an extra hop. On Render's free plan, the API can be slow to respond after it has been idle.

## Separate app.ts and index.ts in the API
- **Chose:** `app.ts` defines the routes and `index.ts` starts the server.
- **Rejected:** one file that does both.
- **Why:** tests can import the app without opening a port.

## CORS on the API instead of a Vite proxy
- **Chose:** the `cors` package, allowing only our web app's address.
- **Rejected:** forwarding API calls through Vite's dev server.
- **Why:** the web app and API will have different addresses in production, and the proxy only works in development.
- **Note:** CORS controls which websites can read responses in a browser. It is not a login or ownership check.
