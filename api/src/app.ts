import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { createLoginVerifier, InvalidLoginError, type LoginUser } from "./auth.js";
import { createPrisma } from "./db.js";
import { getDrivingRoute, NoRouteError, searchPlaces, type Point, type Route } from "./ors.js";
import { loadTrip, saveTrip, type TripInput } from "./trips.js";

// Fail at startup instead of running with a missing setting in production.
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set. Copy api/.env.example to api/.env, or set it on Render.`);
  }
  return value;
}

const webOrigin = requireEnv("WEB_ORIGIN");
const orsApiKey = requireEnv("ORS_API_KEY");
// Public (it's also in the web app), but required: it's where the keys for checking logins come from.
const verifyLoginToken = createLoginVerifier(requireEnv("SUPABASE_URL"));

// Exported so tests can check what was saved, and clear the test database between tests.
export const prisma = createPrisma(requireEnv("DATABASE_URL"));

export const app = express();

// On Render, every request reaches us through 3 proxies, each adding the address it saw to the
// X-Forwarded-For header, so the connection's own address is a proxy's, shared by all users.
// "Trust 3 proxies" makes req.ip the address the first of them saw: the real visitor.
// Measured on the live site (task 30): with 1, the limiter saw a Render proxy instead of the visitor.
// Too few lumps users together; too many would let visitors fake their address and dodge limits.
app.set("trust proxy", 3);

// Browsers block other origins from reading our responses unless we allow them.
app.use(cors({ origin: webOrigin }));

// Limits are per IP address, per minute. Counts live in this server's memory (see DECISIONS.md).
const RATE_LIMIT_WINDOW_MS = 60_000;
const rateLimitOptions = {
  windowMs: RATE_LIMIT_WINDOW_MS,
  // Tells clients their limit and when it resets (RateLimit headers), so they can back off.
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many requests. Please wait a minute and try again." },
} as const;

// Every request, so even cheap ones can't be used to flood the server.
app.use(rateLimit({ ...rateLimitOptions, limit: 120 }));

// Routes that call OpenRouteService share a stricter limit, because each request spends our
// ORS quota. Planning a trip takes a handful of searches and routes, far below this.
const orsRateLimit = rateLimit({ ...rateLimitOptions, limit: 30 });

// Turns JSON request bodies into req.body. Without it, req.body is undefined.
// The biggest valid request (a trip with 25 places, each with a 200-character name) is about 7 KB,
// so 10 KB leaves room while stopping anyone from making the server read and parse megabytes.
// Express's default is 100 KB.
app.use(express.json({ limit: "10kb" }));

// Lets us (and Render) check that the server is running.
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

const MAX_PLACE_QUERY_LENGTH = 100;

app.get("/places", orsRateLimit, async (req, res) => {
  const query = req.query.q;

  // Reject bad input before calling ORS, so it can't use up our quota.
  // typeof also rejects ?q=a&q=b, which Express turns into an array.
  if (typeof query !== "string" || query.trim() === "" || query.length > MAX_PLACE_QUERY_LENGTH) {
    res.status(400).json({ error: `q must be between 1 and ${MAX_PLACE_QUERY_LENGTH} characters.` });
    return;
  }

  try {
    res.json(await searchPlaces(orsApiKey, query.trim()));
  } catch (error) {
    console.error(error);
    // 502 means our server is fine, but the service it depends on failed.
    res.status(502).json({ error: "Place search is unavailable right now." });
  }
});

// ORS's free plan allows up to 50 points per route. 25 is plenty for a road trip and
// keeps one request from using a big share of our quota.
const MAX_ROUTE_POINTS = 25;

function isValidPoint(value: unknown): value is Point {
  if (typeof value !== "object" || value === null) return false;
  const { lat, lng } = value as Record<string, unknown>;
  // typeof rules out strings like "47.6", which ORS might quietly accept or misread.
  return (
    typeof lat === "number" && lat >= -90 && lat <= 90 &&
    typeof lng === "number" && lng >= -180 && lng <= 180
  );
}

app.post("/route", orsRateLimit, async (req, res) => {
  // req.body is undefined when the request has no JSON body.
  const points: unknown = req.body?.points;

  // Reject bad input before calling ORS, so it can't use up our quota.
  if (
    !Array.isArray(points) ||
    points.length < 2 ||
    points.length > MAX_ROUTE_POINTS ||
    !points.every(isValidPoint)
  ) {
    res.status(400).json({
      error: `points must be 2 to ${MAX_ROUTE_POINTS} places, each with a lat from -90 to 90 and a lng from -180 to 180.`,
    });
    return;
  }

  try {
    // Pass on only lat and lng, so extra fields in the request never reach ORS.
    res.json(await getDrivingRoute(orsApiKey, points.map(({ lat, lng }) => ({ lat, lng }))));
  } catch (error) {
    if (error instanceof NoRouteError) {
      // 422: the request was well formed, but these places can't be driven between.
      res.status(422).json({ error: error.message });
      return;
    }
    console.error(error);
    res.status(502).json({ error: "Routing is unavailable right now." });
  }
});

const MAX_TITLE_LENGTH = 100;
const MAX_PLACE_NAME_LENGTH = 200;

function isNonEmptyString(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= maxLength;
}

// Returns the cleaned-up trip, or a message saying what's wrong with it.
// No route in the body: the API works it out again when saving, so it never has to trust
// (or receive) thousands of coordinates from the browser.
function parseTripInput(body: unknown): TripInput | string {
  const { title, places } = (body ?? {}) as Record<string, unknown>;

  if (!isNonEmptyString(title, MAX_TITLE_LENGTH)) {
    return `title must be between 1 and ${MAX_TITLE_LENGTH} characters.`;
  }
  if (!Array.isArray(places) || places.length < 2 || places.length > MAX_ROUTE_POINTS) {
    return `places must be a list of 2 to ${MAX_ROUTE_POINTS} places.`;
  }
  for (const place of places) {
    if (!isValidPoint(place) || !isNonEmptyString((place as { name?: unknown }).name, MAX_PLACE_NAME_LENGTH)) {
      return `Each place needs a name of 1 to ${MAX_PLACE_NAME_LENGTH} characters, a lat from -90 to 90 and a lng from -180 to 180.`;
    }
  }

  // Keep only the fields we store, trimmed, so nothing unexpected reaches the database.
  return {
    title: title.trim(),
    places: places.map(({ name, lat, lng }) => ({ name: name.trim(), lat, lng })),
  };
}

// The user behind a request, from its "Authorization: Bearer <token>" header. Answers the request
// itself (401 or 503) and returns null if there's no usable login.
async function requireLogin(req: express.Request, res: express.Response): Promise<LoginUser | null> {
  const token = req.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) {
    res.status(401).json({ error: "Log in to save trips." });
    return null;
  }
  try {
    return await verifyLoginToken(token);
  } catch (error) {
    if (error instanceof InvalidLoginError) {
      res.status(401).json({ error: "Your login has expired. Please log in again." });
      return null;
    }
    // We couldn't get Supabase's keys, so we don't know either way. Not the user's fault.
    console.error(error);
    res.status(503).json({ error: "Couldn't check your login right now. Please try again." });
    return null;
  }
}

app.post("/trips", orsRateLimit, async (req, res) => {
  // Checked first, so requests without a login never use our OpenRouteService quota.
  const user = await requireLogin(req, res);
  if (!user) return;

  const trip = parseTripInput(req.body);
  if (typeof trip === "string") {
    res.status(400).json({ error: trip });
    return;
  }

  // Work out the route again rather than trusting one sent by the browser (see DECISIONS.md).
  let route: Route;
  try {
    route = await getDrivingRoute(orsApiKey, trip.places);
  } catch (error) {
    if (error instanceof NoRouteError) {
      res.status(422).json({ error: error.message });
      return;
    }
    console.error(error);
    res.status(502).json({ error: "Routing is unavailable right now, so the trip wasn't saved. Please try again." });
    return;
  }

  try {
    // 201 Created, with the new trip's ID. The ID is its share link, so it's all the browser needs.
    res.status(201).json({ id: await saveTrip(prisma, user.id, trip, route) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Couldn't save the trip. Please try again." });
  }
});

// Any UUID, in the 8-4-4-4-12 hex format Postgres uses.
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

app.get("/trips/:id", async (req, res) => {
  const { id } = req.params;

  // Something that isn't a UUID can't be a trip, so answer 404 without asking the database
  // (Postgres would reject it with an error, which would otherwise become a confusing 500).
  // The same 404 as an unknown ID, so the response never hints at which IDs exist.
  if (!UUID_PATTERN.test(id)) {
    res.status(404).json({ error: "Trip not found." });
    return;
  }

  try {
    const trip = await loadTrip(prisma, id);
    if (!trip) {
      res.status(404).json({ error: "Trip not found." });
      return;
    }
    res.json(trip);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Couldn't load the trip. Please try again." });
  }
});

// Express calls this when something throws before or inside a route. express.json() throws for a
// body that's too big or isn't valid JSON, and by default Express answers those with an HTML page.
// This keeps every answer in the same { error } JSON shape the web app expects.
// Express knows this is an error handler because it takes 4 arguments, so it must come last.
const handleErrors: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error?.type === "entity.too.large") {
    res.status(413).json({ error: "Request is too large." });
    return;
  }
  if (error?.type === "entity.parse.failed") {
    res.status(400).json({ error: "Request body must be valid JSON." });
    return;
  }
  console.error(error);
  res.status(500).json({ error: "Something went wrong. Please try again." });
};
app.use(handleErrors);
