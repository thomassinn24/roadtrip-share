import { createClient } from "@supabase/supabase-js";

// The browser only uses Supabase for login. Trips go through our API, which is the only thing
// that talks to the database. Both values are public by design (see .env.example).
const url = import.meta.env.VITE_SUPABASE_URL;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!url || !publishableKey) {
  throw new Error("VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY must be set in web/.env");
}

// Keeps the session in localStorage and refreshes it before it expires, so users stay logged in
// after a reload.
export const supabase = createClient(url, publishableKey);
