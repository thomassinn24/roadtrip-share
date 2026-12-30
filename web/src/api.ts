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

// The API answered with an error message meant for the user (e.g. "No driving route connects
// these places."). Anything else, like a network failure, is a plain Error.
export class ApiError extends Error {}

// Must match what POST /route returns in api/src/ors.ts.
// geometry is GeoJSON ([lng, lat] pairs), distance is in meters and duration in seconds.
export type Route = {
  geometry: { type: "LineString"; coordinates: [number, number][] };
  distance: number;
  duration: number;
  legs: { distance: number; duration: number }[];
};

export async function getRoute(places: Place[]): Promise<Route> {
  const response = await fetch(new URL("/route", API_URL), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // Only coordinates: the API doesn't need names to work out a route.
    body: JSON.stringify({ points: places.map(({ lat, lng }) => ({ lat, lng })) }),
  });
  if (!response.ok) {
    // Our API sends { error: "..." } on failure. If the body isn't that shape, fall back to the status.
    const body = await response.json().catch(() => null);
    throw new ApiError(body?.error ?? `Routing failed with status ${response.status}`);
  }
  return response.json();
}

// Saves a trip. The API works out the route again itself, so only the title and places are sent.
// Returns the new trip's ID, which is also its share link.
export async function saveTrip(title: string, places: Place[]): Promise<string> {
  const response = await fetch(new URL("/trips", API_URL), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, places: places.map(({ name, lat, lng }) => ({ name, lat, lng })) }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(body?.error ?? `Saving failed with status ${response.status}`);
  }
  const { id } = (await response.json()) as { id: string };
  return id;
}
