import { supabase } from "./supabase";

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
  // Asked for right before sending, not taken from React state: getSession() refreshes the token
  // if it has expired (say, the laptop slept), so the API doesn't reject a save from a stale token.
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new ApiError("Log in to save your trip.");

  const response = await fetch(new URL("/trips", API_URL), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` },
    body: JSON.stringify({ title, places: places.map(({ name, lat, lng }) => ({ name, lat, lng })) }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(body?.error ?? `Saving failed with status ${response.status}`);
  }
  const { id } = (await response.json()) as { id: string };
  return id;
}

// A saved trip, in the same pieces the planner uses, so both pages can share the map and lists.
export type SavedTrip = { title: string; start: Place; stops: Place[]; end: Place; route: Route };

export async function getTrip(id: string): Promise<SavedTrip> {
  const response = await fetch(new URL(`/trips/${id}`, API_URL));
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(body?.error ?? `Loading the trip failed with status ${response.status}`);
  }

  // Must match SavedTrip in api/src/trips.ts. Stops and legs arrive in driving order.
  const { title, stops: places, legs } = (await response.json()) as {
    title: string;
    stops: Place[];
    legs: { distance: number; duration: number; geometry: Route["geometry"] }[];
  };

  return {
    title,
    // The API only saves trips with at least 2 places, so there's always a start and an end.
    start: places[0],
    stops: places.slice(1, -1),
    end: places[places.length - 1],
    // The road path is saved per leg, so join the legs back into one line and add up the totals.
    route: {
      geometry: { type: "LineString", coordinates: legs.flatMap((leg) => leg.geometry.coordinates) },
      distance: legs.reduce((total, leg) => total + leg.distance, 0),
      duration: legs.reduce((total, leg) => total + leg.duration, 0),
      legs,
    },
  };
}
