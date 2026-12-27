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

app.post("/route", async (req, res) => {
  // Only a basic shape check for now. Task 16 checks each coordinate and adds tests.
  const points: unknown = req.body?.points;
  if (!Array.isArray(points) || points.length < 2) {
    res.status(400).json({ error: "points must be a list of at least 2 places." });
    return;
  }

  try {
    res.json(await getDrivingRoute(orsApiKey, points as Point[]));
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
