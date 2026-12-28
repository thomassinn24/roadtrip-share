import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Prisma's command-line tool doesn't read .env by itself. Locally, Node's built-in loader reads it
// (no dotenv package needed). On Render there is no .env file: Render sets the variables directly.
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Only migrations need this. "prisma generate" works without it, so the build doesn't need the database.
  datasource: { url: process.env.DATABASE_URL },
});
