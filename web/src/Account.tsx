import type { Session } from "@supabase/supabase-js";
import { useState, type FormEvent } from "react";
import { supabase } from "./supabase";

type Props = {
  session: Session | null | undefined;
};

export default function Account({ session }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState("");

  // Still reading the saved session: show nothing rather than a form that's about to vanish.
  if (session === undefined) return null;

  if (session) {
    return (
      <section className="account">
        Logged in as <strong>{session.user.email}</strong>{" "}
        <button type="button" onClick={() => supabase.auth.signOut()}>
          Log out
        </button>
      </section>
    );
  }

  // Both buttons submit the same form; the one clicked decides whether we sign up or log in.
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const isSignUp = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "sign-up";
    setIsBusy(true);
    setMessage("");
    const { data, error } = isSignUp
      ? await supabase.auth.signUp({ email, password })
      : await supabase.auth.signInWithPassword({ email, password });
    setIsBusy(false);
    // Supabase's messages are written for users ("Invalid login credentials"), so show them as is.
    if (error) setMessage(error.message);
    // Only happens if "Confirm email" is turned back on in Supabase: the account exists but
    // has no session until the email link is clicked.
    else if (!data.session) setMessage("Check your email to confirm your account, then log in.");
    // On success there's nothing to do here: useSession hears about the new session.
  }

  return (
    <section className="account">
      <form onSubmit={handleSubmit}>
        <input
          type="email"
          placeholder="Email"
          aria-label="Email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <input
          type="password"
          placeholder="Password"
          aria-label="Password"
          autoComplete="current-password"
          required
          minLength={6}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <button type="submit" value="log-in" disabled={isBusy}>
          Log in
        </button>
        <button type="submit" value="sign-up" disabled={isBusy}>
          Sign up
        </button>
      </form>
      {message && (
        <p className="error" role="alert">
          {message}
        </p>
      )}
    </section>
  );
}
