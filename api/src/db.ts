import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.js";

// Prisma 7 talks to Postgres through a "driver adapter": here the standard pg driver.
// The client opens connections lazily, on the first query, and reuses them after that.
export function createPrisma(connectionString: string) {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}
