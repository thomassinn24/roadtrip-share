import cors from "cors";
import express from "express";
import { getDrivingRoute, NoRouteError, searchPlaces, type Point } from "./ors.js";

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

export const app = express();

// Browsers block other origins from reading our responses unless we allow them.
app.use(cors({ origin: webOrigin }));

// Turns JSON request bodies into req.body. Without it, req.body is undefined.
app.use(express.json());

// Lets us (and Render) check that the server is running.
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

const MAX_PLACE_QUERY_LENGTH = 100;

app.get("/places", async (req, res) => {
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

app.post("/route", async (req, res) => {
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
