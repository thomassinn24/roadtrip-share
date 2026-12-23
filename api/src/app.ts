import cors from "cors";
import express from "express";

export const app = express();

// Browsers block other origins from reading our responses unless we allow them.
app.use(cors({ origin: process.env.WEB_ORIGIN || "http://localhost:5173" }));

// Lets us (and Render) check that the server is running.
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});
