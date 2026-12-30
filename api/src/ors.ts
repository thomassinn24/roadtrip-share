// Calls to OpenRouteService live here, so routes stay short and the key never leaves the API.
// ORS moved from api.openrouteservice.org to api.heigit.org (the old host returns 410 since 2026-11-24).
const ORS_BASE_URL = "https://api.heigit.org";

export type Place = { name: string; lat: number; lng: number };

type GeocodeResponse = {
  features: {
    geometry: { coordinates: [number, number] };
    properties: { label: string };
  }[];
};

export async function searchPlaces(apiKey: string, text: string): Promise<Place[]> {
  // Place search is served by Pelias, under its own path on the HeiGIT API.
  const url = new URL("/pelias/v1/search", ORS_BASE_URL);
  url.searchParams.set("text", text);
  url.searchParams.set("size", "5");

  // The key goes in a header rather than the URL, because URLs often end up in logs.
  const response = await fetch(url, { headers: { Authorization: apiKey } });
  if (!response.ok) {
    throw new Error(`ORS place search failed with status ${response.status}`);
  }

  const data = (await response.json()) as GeocodeResponse;
  // GeoJSON stores coordinates as [longitude, latitude], the reverse of how people usually say them.
  return data.features.map((feature) => ({
    name: feature.properties.label,
    lng: feature.geometry.coordinates[0],
    lat: feature.geometry.coordinates[1],
  }));
}

export type Point = { lat: number; lng: number };

// A GeoJSON LineString: the road path as [longitude, latitude] pairs. MapLibre can draw it as is.
export type LineString = { type: "LineString"; coordinates: [number, number][] };

// distance is in meters and duration in seconds, as ORS returns them.
// legs has one entry per pair of consecutive points (start to stop 1, stop 1 to stop 2, ...).
// wayPoints gives, for each point sent, its index in geometry.coordinates: [0, 1750, 7720] means
// the second place is at coordinate 1750. Saving uses it to cut the path into one piece per leg.
export type Route = {
  geometry: LineString;
  distance: number;
  duration: number;
  legs: { distance: number; duration: number }[];
  wayPoints: number[];
};

// ORS answered, but won't give a route for these points: no roads connect them (Seattle to
// Honolulu), or the trip is over the free plan's distance limit. The message is shown to users.
// A separate class lets the route handler tell this apart from ORS being down.
export class NoRouteError extends Error {}

type DirectionsResponse = {
  features: {
    geometry: LineString;
    properties: {
      summary: { distance: number; duration: number };
      segments: { distance: number; duration: number }[];
      way_points: number[];
    };
  }[];
};

export async function getDrivingRoute(apiKey: string, points: Point[]): Promise<Route> {
  // The /geojson variant returns the path as plain coordinates instead of an encoded string.
  const url = new URL("/openrouteservice/v2/directions/driving-car/geojson", ORS_BASE_URL);
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ coordinates: points.map((point) => [point.lng, point.lat]) }),
  });

  if (response.status === 404) {
    throw new NoRouteError("No driving route connects these places.");
  }
  // Found by testing: ORS's free plan refuses routes over 6,000 km with error code 2004.
  if (response.status === 400) {
    const body = (await response.json().catch(() => null)) as { error?: { code?: number } } | null;
    if (body?.error?.code === 2004) {
      throw new NoRouteError("This trip is too long to route. The limit is 6,000 km of driving.");
    }
  }
  if (!response.ok) {
    throw new Error(`ORS directions failed with status ${response.status}`);
  }

  const data = (await response.json()) as DirectionsResponse;
  const [feature] = data.features;
  return {
    geometry: feature.geometry,
    distance: feature.properties.summary.distance,
    duration: feature.properties.summary.duration,
    legs: feature.properties.segments.map(({ distance, duration }) => ({ distance, duration })),
    wayPoints: feature.properties.way_points,
  };
}

// Cuts the whole route's path into one path per leg. Neighboring legs share their joining point
// (the stop), so each leg's line starts exactly where the previous one ended.
export function splitRouteIntoLegs(route: Route): LineString[] {
  return route.legs.map((_, index) => ({
    type: "LineString",
    coordinates: route.geometry.coordinates.slice(route.wayPoints[index], route.wayPoints[index + 1] + 1),
  }));
}
