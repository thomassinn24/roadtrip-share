import { useEffect, useState } from "react";
import { getRoute, type Place, type Route } from "./api";
import PlaceSearch, { type PlaceRole } from "./PlaceSearch";
import TripMap from "./TripMap";
import TripPlan from "./TripPlan";

export default function App() {
  // The trip lives here, above the search and the list, because both of them need it.
  // Start and end are separate from stops, so a trip always has exactly one of each.
  const [start, setStart] = useState<Place | null>(null);
  const [stops, setStops] = useState<Place[]>([]);
  const [end, setEnd] = useState<Place | null>(null);
  const [route, setRoute] = useState<Route | null>(null);

  // Ask for a new route whenever the trip changes and has both a start and an end.
  useEffect(() => {
    if (!start || !end) return;

    // If the trip changes again before this answer arrives, ignore the answer. Otherwise
    // a slow, out-of-date response could overwrite the route for the newer trip.
    let isCurrent = true;
    getRoute([start, ...stops, end])
      .then((newRoute) => {
        if (isCurrent) setRoute(newRoute);
      })
      .catch((error) => console.error(error)); // Task 18 shows this to the user.
    return () => {
      isCurrent = false;
    };
  }, [start, stops, end]);

  function handlePick(place: Place, role: PlaceRole) {
    // The old route no longer matches the trip, so clear it until the new one arrives.
    setRoute(null);
    if (role === "start") setStart(place);
    else if (role === "end") setEnd(place);
    // A new array, not push(): React only re-renders when state is replaced.
    else setStops((current) => [...current, place]);
  }

  return (
    <main>
      <h1>Road Trip Share</h1>
      <TripMap start={start} stops={stops} end={end} route={route} />
      <PlaceSearch onPick={handlePick} />
      <TripPlan start={start} stops={stops} end={end} />
    </main>
  );
}
