import { useEffect, useRef } from "react";
import { MapLibreMap, NavigationControl, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

// MapLibre draws tiles in a separate worker file, and works out that file's address at runtime,
// so Vite can't see it and leaves it out of the build. "?url" makes Vite copy the file and
// give us its address, which we hand to MapLibre.
setWorkerUrl(workerUrl);

// OpenFreeMap's free hosted style: no key or account needed.
const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

export default function TripMap() {
  // MapLibre draws into a real DOM element, so we hand it this div once React has created it.
  const containerRef = useRef<HTMLDivElement>(null);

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

    // Removing the map frees its WebGL context. Without this, React's dev mode
    // (which mounts components twice) would leave a second, invisible map behind.
    return () => map.remove();
  }, []);

  return <div ref={containerRef} className="map" />;
}
