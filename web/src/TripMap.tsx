import { useEffect, useRef, useState } from "react";
import { type GeoJSONSource, LngLatBounds, MapLibreMap, Marker, NavigationControl, Popup, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { Place, Route } from "./api";

// MapLibre draws tiles in a separate worker file, and works out that file's address at runtime,
// so Vite can't see it and leaves it out of the build. "?url" makes Vite copy the file and
// give us its address, which we hand to MapLibre.
setWorkerUrl(workerUrl);

// OpenFreeMap's free hosted style: no key or account needed.
const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

const MARKER_COLORS = { start: "#2f6f4f", stop: "#3b6fb6", end: "#b42318" };

type Props = { start: Place | null; stops: Place[]; end: Place | null; route: Route | null };

const NO_ROUTE = { type: "FeatureCollection", features: [] } as const;

export default function TripMap({ start, stops, end, route }: Props) {
  // MapLibre draws into a real DOM element, so we hand it this div once React has created it.
  const containerRef = useRef<HTMLDivElement>(null);
  // A ref, not state: the map is an outside object we call methods on, and React
  // doesn't need to re-render when it's created.
  const mapRef = useRef<MapLibreMap | null>(null);
  // The route line can only be added once the map's style has loaded.
  const [isStyleLoaded, setIsStyleLoaded] = useState(false);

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

    // One source holds the route's coordinates and one layer draws it as a line. Both are created
    // once, empty, and later route changes only swap the source's data.
    map.on("load", () => {
      map.addSource("route", { type: "geojson", data: NO_ROUTE });
      map.addLayer({
        id: "route",
        type: "line",
        source: "route",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": "#3b6fb6", "line-width": 5, "line-opacity": 0.8 },
      });
      setIsStyleLoaded(true);
    });

    // Removing the map frees its WebGL context. Without this, React's dev mode
    // (which mounts components twice) would leave a second, invisible map behind.
    return () => {
      map.remove();
      mapRef.current = null;
      setIsStyleLoaded(false);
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

  // Draws the route line, or clears it when there's no route.
  useEffect(() => {
    if (!isStyleLoaded) return;
    const source = mapRef.current?.getSource<GeoJSONSource>("route");
    source?.setData(route ? route.geometry : NO_ROUTE);
  }, [route, isStyleLoaded]);

  return <div ref={containerRef} className="map" />;
}
