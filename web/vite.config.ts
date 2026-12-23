import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // The API only allows port 5173, so fail instead of switching ports.
  server: { port: 5173, strictPort: true },
});
