import express from "express";

export const app = express();

// Lets us (and Render) check that the server is running.
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});
