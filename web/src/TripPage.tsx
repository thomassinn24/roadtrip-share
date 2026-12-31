import { useEffect, useState } from "react";
import { ApiError, getTrip, type SavedTrip } from "./api";
import RouteSummary from "./RouteSummary";
import TripMap from "./TripMap";
import TripPlan from "./TripPlan";

type Props = { tripId: string };

// A read-only view of a saved trip, opened from its share link.
export default function TripPage({ tripId }: Props) {
  const [trip, setTrip] = useState<SavedTrip | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    // Ignore the answer if the page is gone by the time it arrives.
    let isCurrent = true;
    getTrip(tripId)
      .then((loadedTrip) => {
        if (isCurrent) setTrip(loadedTrip);
      })
      .catch((error) => {
        console.error(error);
        if (!isCurrent) return;
        setError(
          error instanceof ApiError ? error.message : "Couldn't reach the server. Check your connection and try again.",
        );
      });
    return () => {
      isCurrent = false;
    };
  }, [tripId]);

  return (
    <main>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!trip && !error && <p>Loading trip…</p>}
      {trip && (
        <>
          <h1>{trip.title}</h1>
          <TripMap start={trip.start} stops={trip.stops} end={trip.end} route={trip.route} />
          <TripPlan start={trip.start} stops={trip.stops} end={trip.end} />
          <RouteSummary route={trip.route} error="" isLoading={false} />
        </>
      )}
      <p>
        <a href="/">Plan a new trip</a>
      </p>
    </main>
  );
}
