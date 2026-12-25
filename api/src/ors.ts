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
