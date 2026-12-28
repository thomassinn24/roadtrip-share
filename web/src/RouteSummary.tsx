import type { Route } from "./api";

type Props = { route: Route | null; error: string; isLoading: boolean };

// 1319715 meters -> "1,320 km"
function formatDistance(meters: number): string {
  return `${Math.round(meters / 1000).toLocaleString()} km`;
}

// 51308 seconds -> "14 h 15 min"
function formatDuration(seconds: number): string {
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`;
}

export default function RouteSummary({ route, error, isLoading }: Props) {
  if (error) {
    return (
      <p className="error" role="alert">
        {error}
      </p>
    );
  }
  if (isLoading) return <p className="route-summary">Finding the driving route…</p>;
  if (!route) return null;

  return (
    <p className="route-summary">
      <strong>{formatDistance(route.distance)}</strong> · <strong>{formatDuration(route.duration)}</strong> of driving
    </p>
  );
}
