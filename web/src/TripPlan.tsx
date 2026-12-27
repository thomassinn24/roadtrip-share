import type { Place } from "./api";

type Props = { start: Place | null; stops: Place[]; end: Place | null };

// Shows the trip in driving order: start, then stops, then end.
export default function TripPlan({ start, stops, end }: Props) {
  return (
    <section className="trip">
      <h2>Your trip</h2>
      <ol>
        <li>
          <strong>Start:</strong> {start?.name ?? "not set"}
        </li>
        {stops.map((stop, index) => (
          // Index is part of the key because the same place can be a stop twice.
          <li key={`${index}-${stop.lat},${stop.lng}`}>
            <strong>Stop {index + 1}:</strong> {stop.name}
          </li>
        ))}
        <li>
          <strong>End:</strong> {end?.name ?? "not set"}
        </li>
      </ol>
    </section>
  );
}
