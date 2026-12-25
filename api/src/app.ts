import cors from "cors";
import express from "express";
import { searchPlaces } from "./ors.js";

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
