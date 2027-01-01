import type { Session } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { supabase } from "./supabase";

// undefined while we're still reading the saved session, so the page doesn't flash
// "Log in" for someone who is already logged in. null means logged out.
export function useSession(): Session | null | undefined {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    // Fires once straight away with the saved session (or null), and again on every log in,
    // log out and token refresh, so this is the only place that needs to track it.
    const { data } = supabase.auth.onAuthStateChange((_event, newSession) => setSession(newSession));
    return () => data.subscription.unsubscribe();
  }, []);

  return session;
}
