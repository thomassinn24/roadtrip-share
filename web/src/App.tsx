import { useEffect, useState } from "react";
import Account from "./Account";
import { ApiError, getRoute, type Place, type Route } from "./api";
import PlaceSearch, { type PlaceRole } from "./PlaceSearch";
import RouteSummary from "./RouteSummary";
import SaveTrip from "./SaveTrip";
import TripMap from "./TripMap";
import TripPlan from "./TripPlan";
import { useSession } from "./useSession";

export default function App() {
  // Kept here, not inside Account, because the Save button also depends on it.
  const session = useSession();
  // The trip lives here, above the search and the list, because both of them need it.
  // Start and end are separate from stops, so a trip always has exactly one of each.
  const [start, setStart] = useState<Place | null>(null);
  const [stops, setStops] = useState<Place[]>([]);
  const [end, setEnd] = useState<Place | null>(null);
  const [route, setRoute] = useState<Route | null>(null);
  const [routeError, setRouteError] = useState("");
  // Not separate state: we're loading exactly when the trip is complete but has no answer yet.
  const isRouteLoading = start !== null && end !== null && route === null && routeError === "";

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
      .catch((error) => {
        console.error(error);
        if (!isCurrent) return;
        // Show the API's own message (like "No driving route connects these places."), but not
        // raw browser errors like "Failed to fetch", which mean nothing to users.
        setRouteError(
          error instanceof ApiError ? error.message : "Couldn't reach the server. Check your connection and try again.",
        );
      });
    return () => {
      isCurrent = false;
    };
  }, [start, stops, end]);

  function handlePick(place: Place, role: PlaceRole) {
    // The old route no longer matches the trip, so clear it until the new one arrives.
    setRoute(null);
    setRouteError("");
    if (role === "start") setStart(place);
    else if (role === "end") setEnd(place);
    // A new array, not push(): React only re-renders when state is replaced.
    else setStops((current) => [...current, place]);
  }

  return (
    <main>
      <h1>Road Trip Share</h1>
      <Account session={session} />
      <TripMap start={start} stops={stops} end={end} route={route} />
      <PlaceSearch onPick={handlePick} />
      <TripPlan start={start} stops={stops} end={end} />
      <RouteSummary route={route} error={routeError} isLoading={isRouteLoading} />
      <SaveTrip places={start && end ? [start, ...stops, end] : []} canSave={route !== null} isLoggedIn={Boolean(session)} />
    </main>
  );
}
