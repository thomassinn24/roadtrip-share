import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  // Fail the build instead of shipping a site that calls a missing API address.
  const env = loadEnv(mode, process.cwd());
  if (!env.VITE_API_URL) {
    throw new Error("VITE_API_URL is not set. Copy web/.env.example to web/.env, or set it on Vercel.");
  }

  return {
    plugins: [react()],
    // The API only allows port 5173, so fail instead of switching ports.
    server: { port: 5173, strictPort: true },
  };
});
