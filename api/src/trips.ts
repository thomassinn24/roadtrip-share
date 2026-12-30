import type { PrismaClient } from "./generated/prisma/client.js";
import { splitRouteIntoLegs, type Route } from "./ors.js";

export type TripInput = { title: string; places: { name: string; lat: number; lng: number }[] };

// Saves a trip, its stops and its legs in one transaction: either all of it is written, or none
// of it is. Without this, a failure halfway (a crash, a lost connection) could leave a trip with
// some of its stops and no route.
// The route is fetched before this is called, so the transaction never stays open while we wait
// on OpenRouteService: an open transaction holds a database connection the whole time.
export async function saveTrip(prisma: PrismaClient, input: TripInput, route: Route): Promise<string> {
  const legGeometries = splitRouteIntoLegs(route);

  return prisma.$transaction(async (tx) => {
    // Stops are created with the trip. Their position is their order: 0 is the start.
    const trip = await tx.trip.create({
      data: {
        title: input.title,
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
