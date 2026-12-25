// Every call to our API goes through this file, so its address is set in one place.
const API_URL = import.meta.env.VITE_API_URL;

// Must match what GET /places returns in api/src/app.ts.
export type Place = { name: string; lat: number; lng: number };

export async function searchPlaces(query: string): Promise<Place[]> {
  // URL handles encoding, so a search like "St. John's" arrives intact.
  const url = new URL("/places", API_URL);
  url.searchParams.set("q", query);

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Place search failed with status ${response.status}`);
  }
  return response.json();
}
