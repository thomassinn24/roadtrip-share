import { useState, type FormEvent } from "react";
import { searchPlaces, type Place } from "./api";

export type PlaceRole = "start" | "stop" | "end";

type Props = { onPick: (place: Place, role: PlaceRole) => void };

export default function PlaceSearch({ onPick }: Props) {
  const [query, setQuery] = useState("");
  // null means "no search yet", which is different from a search that found nothing.
  const [results, setResults] = useState<Place[] | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    // Without this, submitting a form reloads the whole page.
    event.preventDefault();
    if (query.trim() === "") return;

    setIsSearching(true);
    setError("");
    try {
      setResults(await searchPlaces(query));
    } catch (error) {
      console.error(error);
      setResults(null);
      setError("Search failed. Please try again.");
    } finally {
      setIsSearching(false);
    }
  }

  return (
    <section>
      <form className="search" onSubmit={handleSubmit}>
        <label htmlFor="place-search">Search for a place</label>
        <div className="search-row">
          <input
            id="place-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            maxLength={100}
            placeholder="e.g. Seattle"
          />
          {/* Disabled while searching, so double clicks don't send duplicate requests. */}
          <button type="submit" disabled={isSearching}>
            {isSearching ? "Searching…" : "Search"}
          </button>
        </div>
      </form>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {results?.length === 0 && <p>No places found.</p>}
      {results && results.length > 0 && (
        <ul className="results">
          {results.map((place) => (
            <li key={`${place.lat},${place.lng}`}>
              <span>{place.name}</span>
              <span className="pick">
                <button type="button" onClick={() => onPick(place, "start")}>Start</button>
                <button type="button" onClick={() => onPick(place, "stop")}>Add stop</button>
                <button type="button" onClick={() => onPick(place, "end")}>End</button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
