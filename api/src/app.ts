import cors from "cors";
import express from "express";

// Fail at startup instead of silently allowing the wrong origin in production.
const webOrigin = process.env.WEB_ORIGIN;
if (!webOrigin) {
  throw new Error("WEB_ORIGIN is not set. Copy api/.env.example to api/.env, or set it on Render.");
}

export const app = express();

// Browsers block other origins from reading our responses unless we allow them.
app.use(cors({ origin: webOrigin }));

// Lets us (and Render) check that the server is running.
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});
