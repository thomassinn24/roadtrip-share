import { useEffect, useRef } from "react";
import { LngLatBounds, MapLibreMap, Marker, NavigationControl, Popup, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { Place } from "./api";

// MapLibre draws tiles in a separate worker file, and works out that file's address at runtime,
// so Vite can't see it and leaves it out of the build. "?url" makes Vite copy the file and
// give us its address, which we hand to MapLibre.
setWorkerUrl(workerUrl);

// OpenFreeMap's free hosted style: no key or account needed.
const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

const MARKER_COLORS = { start: "#2f6f4f", stop: "#3b6fb6", end: "#b42318" };

type Props = { start: Place | null; stops: Place[]; end: Place | null };

export default function TripMap({ start, stops, end }: Props) {
  // MapLibre draws into a real DOM element, so we hand it this div once React has created it.
  const containerRef = useRef<HTMLDivElement>(null);
  // A ref, not state: the map is an outside object we call methods on, and React
  // doesn't need to re-render when it's created.
  const mapRef = useRef<MapLibreMap | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    const map = new MapLibreMap({
      container: containerRef.current,
      style: MAP_STYLE_URL,
      // Starts over the continental US, zoomed out far enough to see all of it.
      center: [-98, 39],
      zoom: 3,
    });
    map.addControl(new NavigationControl(), "top-right");
    mapRef.current = map;

    // Removing the map frees its WebGL context. Without this, React's dev mode
    // (which mounts components twice) would leave a second, invisible map behind.
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Redraws every marker whenever the trip changes. A trip has a handful of places,
  // so removing and re-adding them all is simpler than working out what changed.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const places = [
      ...(start ? [{ place: start, label: "Start", color: MARKER_COLORS.start }] : []),
      ...stops.map((place, index) => ({ place, label: `Stop ${index + 1}`, color: MARKER_COLORS.stop })),
      ...(end ? [{ place: end, label: "End", color: MARKER_COLORS.end }] : []),
    ];

    const markers = places.map(({ place, label, color }) =>
      new Marker({ color })
        // MapLibre takes [longitude, latitude], the same order as GeoJSON.
        .setLngLat([place.lng, place.lat])
        // setText, not setHTML: place names come from an outside service, so never treat them as HTML.
        .setPopup(new Popup().setText(`${label}: ${place.name}`))
        .addTo(map),
    );

    // Move the map so every marker is in view.
    if (places.length === 1) {
      map.easeTo({ center: [places[0].place.lng, places[0].place.lat], zoom: 8 });
    } else if (places.length > 1) {
      const bounds = new LngLatBounds();
      for (const { place } of places) bounds.extend([place.lng, place.lat]);
      map.fitBounds(bounds, { padding: 60, maxZoom: 10 });
    }

    return () => markers.forEach((marker) => marker.remove());
  }, [start, stops, end]);

  return <div ref={containerRef} className="map" />;
}
