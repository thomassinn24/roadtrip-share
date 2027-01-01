import { useState, type FormEvent } from "react";
import { ApiError, saveTrip, type Place } from "./api";

type Props = {
  // The trip in driving order: start, stops, end.
  places: Place[];
  // True once a route has been found, so we never save a trip that can't be driven.
  canSave: boolean;
  // Saving needs an account, so every saved trip has an owner.
  isLoggedIn: boolean;
};

const MAX_TITLE_LENGTH = 100; // Must match the API's limit in api/src/app.ts.

// "Seattle, WA, USA" -> "Seattle"
function shortName(place: Place): string {
  return place.name.split(",")[0];
}

// Identifies the trip's places, so a saved link is only shown for the trip it was saved from.
function tripKey(places: Place[]): string {
  return places.map((place) => `${place.lat},${place.lng}`).join("|");
}

export default function SaveTrip({ places, canSave, isLoggedIn }: Props) {
  // null means "not edited", so the suggested title keeps following the start and end.
  const [customTitle, setCustomTitle] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<{ message: string; key: string } | null>(null);
  const [saved, setSaved] = useState<{ id: string; key: string } | null>(null);
  const [isCopied, setIsCopied] = useState(false);

  if (places.length < 2) return null;

  const suggestedTitle = `${shortName(places[0])} to ${shortName(places[places.length - 1])}`.slice(0, MAX_TITLE_LENGTH);
  const title = customTitle ?? suggestedTitle;
  // Worked out, not stored: once the trip changes, the old link (or error) no longer matches and disappears.
  const currentKey = tripKey(places);
  const savedLink =
    saved && saved.key === currentKey ? new URL(`/trips/${saved.id}`, window.location.origin).href : null;
  const errorMessage = error && error.key === currentKey ? error.message : "";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    setIsCopied(false);
    try {
      const id = await saveTrip(title.trim(), places);
      setSaved({ id, key: currentKey });
    } catch (error) {
      console.error(error);
      setError({
        message: error instanceof ApiError ? error.message : "Couldn't reach the server. Check your connection and try again.",
        key: currentKey,
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleCopy(link: string) {
    await navigator.clipboard.writeText(link);
    setIsCopied(true);
  }

  return (
    <section className="save">
      <form onSubmit={handleSubmit}>
        <label htmlFor="trip-title">Trip name</label>
        <div className="search-row">
          <input
            id="trip-title"
            value={title}
            onChange={(event) => setCustomTitle(event.target.value)}
            maxLength={MAX_TITLE_LENGTH}
          />
          <button type="submit" disabled={!isLoggedIn || !canSave || isSaving || title.trim() === ""}>
            {!isLoggedIn ? "Log in to save" : isSaving ? "Saving…" : "Save trip"}
          </button>
        </div>
      </form>

      {errorMessage && (
        <p className="error" role="alert">
          {errorMessage}
        </p>
      )}
      {savedLink && (
        <p className="saved">
          Saved! Share this link: <a href={savedLink}>{savedLink}</a>{" "}
          <button type="button" onClick={() => handleCopy(savedLink)}>
            {isCopied ? "Copied" : "Copy link"}
          </button>
        </p>
      )}
    </section>
  );
}
