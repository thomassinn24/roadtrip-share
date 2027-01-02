import type { PrismaClient } from "./generated/prisma/client.js";
import { splitRouteIntoLegs, type Route } from "./ors.js";

export type TripInput = { title: string; places: { name: string; lat: number; lng: number }[] };

// Saves a trip, its stops and its legs in one transaction: either all of it is written, or none
// of it is. Without this, a failure halfway (a crash, a lost connection) could leave a trip with
// some of its stops and no route.
// The route is fetched before this is called, so the transaction never stays open while we wait
// on OpenRouteService: an open transaction holds a database connection the whole time.
export async function saveTrip(prisma: PrismaClient, ownerId: string, input: TripInput, route: Route): Promise<string> {
  const legGeometries = splitRouteIntoLegs(route);

  return prisma.$transaction(async (tx) => {
    // The User row is made the first time someone saves. This becomes one
    // INSERT ... ON CONFLICT DO NOTHING, so two first saves at once can't collide. (Prisma's
    // upsert was checked and sends a SELECT then an INSERT, which can.)
    await tx.user.createMany({ data: [{ id: ownerId }], skipDuplicates: true });

    // Stops are created with the trip. Their position is their order: 0 is the start.
    const trip = await tx.trip.create({
      data: {
        title: input.title,
        ownerId,
        stops: { create: input.places.map((place, position) => ({ position, ...place })) },
      },
      include: { stops: { orderBy: { position: "asc" } } },
    });

    // Legs need the new stops' IDs, so they're a second step inside the same transaction.
    await tx.leg.createMany({
      data: route.legs.map((leg, index) => ({
        tripId: trip.id,
        fromStopId: trip.stops[index].id,
        toStopId: trip.stops[index + 1].id,
        distance: leg.distance,
        duration: leg.duration,
        geometry: legGeometries[index],
      })),
    });

    return trip.id;
  });
}

// What GET /trips/:id returns. Stop and leg IDs stay internal: the browser only needs the order.
export type SavedTrip = {
  id: string;
  title: string;
  createdAt: Date;
  stops: { position: number; name: string; lat: number; lng: number }[];
  // In driving order. geometry is that leg's road path (GeoJSON LineString).
  legs: { fromPosition: number; toPosition: number; distance: number; duration: number; geometry: unknown }[];
};

// Returns null for an ID that doesn't exist. The route has already checked it's a UUID.
export async function loadTrip(prisma: PrismaClient, id: string): Promise<SavedTrip | null> {
  // One query: Prisma fetches the trip, its stops and its legs, and we never call ORS.
  const trip = await prisma.trip.findUnique({
    where: { id },
    include: {
      stops: { orderBy: { position: "asc" } },
      // ORDER BY is needed: without it, SQL returns rows in no guaranteed order.
      legs: { include: { fromStop: true, toStop: true }, orderBy: { fromStop: { position: "asc" } } },
    },
  });
  if (!trip) return null;

  return {
    id: trip.id,
    title: trip.title,
    createdAt: trip.createdAt,
    stops: trip.stops.map(({ position, name, lat, lng }) => ({ position, name, lat, lng })),
    legs: trip.legs.map((leg) => ({
      fromPosition: leg.fromStop.position,
      toPosition: leg.toStop.position,
      distance: leg.distance,
      duration: leg.duration,
      geometry: leg.geometry,
    })),
  };
}
