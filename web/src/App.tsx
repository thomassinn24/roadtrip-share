import { useState } from "react";
import type { Place } from "./api";
import PlaceSearch, { type PlaceRole } from "./PlaceSearch";
import TripMap from "./TripMap";
import TripPlan from "./TripPlan";

export default function App() {
  // The trip lives here, above the search and the list, because both of them need it.
  // Start and end are separate from stops, so a trip always has exactly one of each.
  const [start, setStart] = useState<Place | null>(null);
  const [stops, setStops] = useState<Place[]>([]);
  const [end, setEnd] = useState<Place | null>(null);

  function handlePick(place: Place, role: PlaceRole) {
    if (role === "start") setStart(place);
    else if (role === "end") setEnd(place);
    // A new array, not push(): React only re-renders when state is replaced.
    else setStops((current) => [...current, place]);
  }

  return (
    <main>
      <h1>Road Trip Share</h1>
      <TripMap start={start} stops={stops} end={end} />
      <PlaceSearch onPick={handlePick} />
      <TripPlan start={start} stops={stops} end={end} />
    </main>
  );
}
