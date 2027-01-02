import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test, type TestContext } from "node:test";
import { userInfo } from "node:os";
import { promisify } from "node:util";
import { startFakeSupabase } from "./fakeSupabase.test-helper.js";

const WEB_ORIGIN = "http://localhost:5173";

// app.ts checks its settings as soon as it's imported, so set them first and import afterwards.
process.env.WEB_ORIGIN = WEB_ORIGIN;
process.env.ORS_API_KEY = "test-key";
// Tests save real trips, so they use a separate local database, never the live one on Supabase.
// Setup steps are in the README. TEST_DATABASE_URL can point somewhere else if needed.
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? `postgresql://${userInfo().username}@localhost:5432/roadtrip_share_test`;
if (process.env.DATABASE_URL.includes("supabase")) {
  throw new Error("Tests must not run against Supabase: they delete every trip.");
}
// Logins are checked against this stand-in's keys instead of the real Supabase's.
const supabase = await startFakeSupabase();
process.env.SUPABASE_URL = supabase.url;
// The fake Supabase's default user, and a valid login for them.
const USER_ID = "8f14e45f-ceea-467a-9575-6c5f8b3c2d11";
const LOGIN_TOKEN = await supabase.makeToken();
const { app, prisma } = await import("./app.js");

let server: ReturnType<typeof app.listen>;
let baseUrl: string;

before(async () => {
  // Port 0 lets the OS pick a free port, so tests never clash with a running dev server.
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
});

// Every test starts with an empty database, so one test's trips can't affect another's.
beforeEach(async () => {
  await prisma.trip.deleteMany(); // Stops and legs go with them (ON DELETE CASCADE).
  await prisma.user.deleteMany();
});

after(async () => {
  server.close();
  supabase.close();
  await prisma.$disconnect();
});

test("GET /health returns ok", async () => {
  const response = await fetch(`${baseUrl}/health`);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("responses allow only the web app's origin", async () => {
  const response = await fetch(`${baseUrl}/health`);

  assert.equal(response.headers.get("access-control-allow-origin"), WEB_ORIGIN);
});

// The browser sends the login token in an Authorization header, which makes it ask permission
// first (a CORS preflight). If the API refused, every save from the live site would fail.
test("the web app may send an Authorization header", async () => {
  const response = await fetch(`${baseUrl}/trips`, {
    method: "OPTIONS",
    headers: {
      Origin: WEB_ORIGIN,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization,content-type",
    },
  });

  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), WEB_ORIGIN);
  assert.match(response.headers.get("access-control-allow-headers") ?? "", /authorization/i);
});

// If validation let any of these through, the request would reach ORS with the fake
// test key and come back as 502, so expecting 400 proves ORS was never called.
for (const [description, search] of [
  ["missing", ""],
  ["empty", "?q="],
  ["only spaces", "?q=%20%20%20"],
  ["longer than 100 characters", `?q=${"a".repeat(101)}`],
  ["given twice", "?q=Seattle&q=Portland"],
]) {
  test(`GET /places rejects a q that is ${description}`, async () => {
    const response = await fetch(`${baseUrl}/places${search}`);

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "q must be between 1 and 100 characters." });
  });
}

// --- POST /route ---

const realFetch = globalThis.fetch;

// Swaps ORS for a fake during one test, so tests don't need the network or a real key.
// Requests to our own app still go through the real fetch. Returns the calls ORS received.
function fakeOrs(t: TestContext, reply: () => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  t.mock.method(globalThis, "fetch", (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith("https://api.heigit.org/")) return realFetch(input, init);
    calls.push({ url, init });
    return reply();
  });
  return calls;
}

// The API rate-limits by IP address, and trusts the X-Forwarded-For header (Render's proxy sets it).
// Giving each request its own address keeps tests from using up each other's limits.
let ipCounter = 0;
function freshIp() {
  ipCounter += 1;
  return `10.0.${Math.floor(ipCounter / 256)}.${ipCounter % 256}`;
}

function postRoute(body?: unknown) {
  return fetch(`${baseUrl}/route`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": freshIp() },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const SEATTLE = { lat: 47.67, lng: -122.33 };
const PORTLAND = { lat: 45.52, lng: -122.68 };

// The parts of a real ORS directions response that we read, with made-up numbers.
const ORS_ROUTE = {
  features: [
    {
      geometry: { type: "LineString", coordinates: [[-122.33, 47.67], [-122.5, 46.5], [-122.68, 45.52]] },
      properties: {
        summary: { distance: 280000, duration: 10800 },
        segments: [{ distance: 280000, duration: 10800, steps: [] }],
        way_points: [0, 2],
      },
    },
  ],
};

test("POST /route returns the route from ORS", async (t) => {
  const calls = fakeOrs(t, () => Response.json(ORS_ROUTE));

  // name is an extra field: the API should drop it instead of passing it to ORS.
  const response = await postRoute({ points: [{ ...SEATTLE, name: "Seattle" }, PORTLAND] });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    geometry: ORS_ROUTE.features[0].geometry,
    distance: 280000,
    duration: 10800,
    legs: [{ distance: 280000, duration: 10800 }],
    wayPoints: [0, 2],
  });

  // ORS was called once, with the key, and with [lng, lat] pairs (GeoJSON order).
  assert.equal(calls.length, 1);
  assert.equal(new Headers(calls[0].init?.headers).get("Authorization"), "test-key");
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), {
    coordinates: [
      [SEATTLE.lng, SEATTLE.lat],
      [PORTLAND.lng, PORTLAND.lat],
    ],
  });
});

test("POST /route answers 422 when no road connects the places", async (t) => {
  // This is how ORS answers Seattle to Honolulu.
  fakeOrs(t, () => Response.json({ error: { code: 2009, message: "Route could not be found" } }, { status: 404 }));

  const response = await postRoute({ points: [SEATTLE, { lat: 21.3, lng: -157.85 }] });

  assert.equal(response.status, 422);
  assert.deepEqual(await response.json(), { error: "No driving route connects these places." });
});

test("POST /route answers 422 when the trip is over ORS's distance limit", async (t) => {
  // This is how ORS answers Seattle to Uruguay (about 13,000 km).
  fakeOrs(t, () =>
    Response.json(
      { error: { code: 2004, message: "The approximated route distance must not be greater than 6000000.0 meters." } },
      { status: 400 },
    ),
  );

  const response = await postRoute({ points: [SEATTLE, { lat: -34.47, lng: -57.84 }] });

  assert.equal(response.status, 422);
  assert.deepEqual(await response.json(), {
    error: "This trip is too long to route. The limit is 6,000 km of driving.",
  });
});

for (const [description, reply] of [
  ["sends any other 400", () => Response.json({ error: { code: 2003, message: "Bad parameter" } }, { status: 400 })],
  ["returns an error", () => Response.json({ error: "Internal error" }, { status: 500 })],
  ["rejects the key", () => Response.json({ error: "Access disallowed" }, { status: 403 })],
  [
    "can't be reached",
    () => {
      throw new TypeError("fetch failed");
    },
  ],
] as const) {
  test(`POST /route answers 502 when ORS ${description}`, async (t) => {
    fakeOrs(t, reply);
    t.mock.method(console, "error", () => {}); // The handler logs the real error; keep test output clean.

    const response = await postRoute({ points: [SEATTLE, PORTLAND] });

    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "Routing is unavailable right now." });
  });
}

for (const [description, body] of [
  ["there is no body", undefined],
  ["points is not a list", { points: "Seattle" }],
  ["there is only one point", { points: [SEATTLE] }],
  ["there are more than 25 points", { points: Array(26).fill(SEATTLE) }],
  ["a point is null", { points: [SEATTLE, null] }],
  ["a lng is missing", { points: [SEATTLE, { lat: 45.52 }] }],
  ["a lat is a string", { points: [SEATTLE, { lat: "45.52", lng: -122.68 }] }],
  ["a lat is above 90", { points: [SEATTLE, { lat: 91, lng: -122.68 }] }],
  ["a lng is below -180", { points: [SEATTLE, { lat: 45.52, lng: -181 }] }],
]) {
  test(`POST /route answers 400 when ${description}`, async (t) => {
    const calls = fakeOrs(t, () => Response.json(ORS_ROUTE));

    const response = await postRoute(body);

    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /^points must be 2 to 25 places/);
    assert.equal(calls.length, 0, "bad input must never reach ORS");
  });
}

// --- POST /trips ---

// Logged in as USER_ID unless told otherwise. null sends no Authorization header at all.
function postTrip(body?: unknown, token: string | null = LOGIN_TOKEN) {
  return fetch(`${baseUrl}/trips`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": freshIp(),
      ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const VALID_TRIP = {
  title: "Seattle to Portland",
  places: [
    { name: "Seattle, WA, USA", ...SEATTLE },
    { name: "Portland, OR, USA", ...PORTLAND },
  ],
};

// A 3-place route as ORS would return it: Seattle, then Portland at coordinate 2, then Eugene at 4.
const SEATTLE_PORTLAND_EUGENE = {
  title: "  Seattle to Eugene  ",
  places: [
    { name: " Seattle, WA, USA ", ...SEATTLE },
    { name: "Portland, OR, USA", ...PORTLAND },
    { name: "Eugene, OR, USA", lat: 44.05, lng: -123.09 },
  ],
};
const ORS_THREE_PLACES = {
  features: [
    {
      geometry: {
        type: "LineString",
        coordinates: [[-122.33, 47.67], [-122.5, 46.5], [-122.68, 45.52], [-122.9, 44.8], [-123.09, 44.05]],
      },
      properties: {
        summary: { distance: 460000, duration: 17000 },
        segments: [
          { distance: 280000, duration: 10800 },
          { distance: 180000, duration: 6200 },
        ],
        way_points: [0, 2, 4],
      },
    },
  ],
};

test("POST /trips saves the trip, its stops in order and one leg per pair of stops", async (t) => {
  fakeOrs(t, () => Response.json(ORS_THREE_PLACES));

  const response = await postTrip(SEATTLE_PORTLAND_EUGENE);

  assert.equal(response.status, 201);
  const { id } = await response.json();
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, "a random (version 4) UUID");

  const saved = await prisma.trip.findUniqueOrThrow({
    where: { id },
    include: { stops: { orderBy: { position: "asc" } }, legs: { include: { fromStop: true, toStop: true } } },
  });
  assert.equal(saved.title, "Seattle to Eugene"); // trimmed
  assert.equal(saved.ownerId, USER_ID, "the trip belongs to the logged-in user");
  assert.equal(await prisma.user.count({ where: { id: USER_ID } }), 1, "their User row was created");
  assert.deepEqual(
    saved.stops.map(({ position, name, lat, lng }) => ({ position, name, lat, lng })),
    [
      { position: 0, name: "Seattle, WA, USA", ...SEATTLE },
      { position: 1, name: "Portland, OR, USA", ...PORTLAND },
      { position: 2, name: "Eugene, OR, USA", lat: 44.05, lng: -123.09 },
    ],
  );

  // Each leg joins consecutive stops and gets its own piece of the path, split at way_points.
  const legs = saved.legs.sort((a, b) => a.fromStop.position - b.fromStop.position);
  assert.deepEqual(
    legs.map((leg) => ({
      from: leg.fromStop.name,
      to: leg.toStop.name,
      distance: leg.distance,
      duration: leg.duration,
      geometry: leg.geometry,
    })),
    [
      {
        from: "Seattle, WA, USA",
        to: "Portland, OR, USA",
        distance: 280000,
        duration: 10800,
        geometry: { type: "LineString", coordinates: [[-122.33, 47.67], [-122.5, 46.5], [-122.68, 45.52]] },
      },
      {
        from: "Portland, OR, USA",
        to: "Eugene, OR, USA",
        distance: 180000,
        duration: 6200,
        geometry: { type: "LineString", coordinates: [[-122.68, 45.52], [-122.9, 44.8], [-123.09, 44.05]] },
      },
    ],
  );
});

test("POST /trips saves nothing if the database fails halfway (one transaction)", async (t) => {
  // A distance that isn't a number makes the second step (creating legs) fail after the trip
  // and its stops have already been written. The transaction must undo those too.
  const broken = structuredClone(ORS_THREE_PLACES);
  (broken.features[0].properties.segments[1] as { distance: unknown }).distance = "not a number";
  fakeOrs(t, () => Response.json(broken));
  t.mock.method(console, "error", () => {});

  const response = await postTrip(SEATTLE_PORTLAND_EUGENE);

  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "Couldn't save the trip. Please try again." });
  assert.equal(await prisma.trip.count(), 0);
  assert.equal(await prisma.stop.count(), 0, "the stops written before the failure were rolled back");
  assert.equal(await prisma.user.count(), 0, "the new User row was rolled back too");
});

test("POST /trips reuses the User row on a user's second save", async (t) => {
  fakeOrs(t, () => Response.json(ORS_ROUTE));

  assert.equal((await postTrip(VALID_TRIP)).status, 201);
  assert.equal((await postTrip(VALID_TRIP)).status, 201);

  assert.equal(await prisma.user.count(), 1);
  assert.equal(await prisma.trip.count({ where: { ownerId: USER_ID } }), 2);
});

test("POST /trips saves a different user's trip under their own ID", async (t) => {
  fakeOrs(t, () => Response.json(ORS_ROUTE));
  const otherUser = "0c9d8e7f-1a2b-4c3d-8e4f-5a6b7c8d9e0f";

  const response = await postTrip(VALID_TRIP, await supabase.makeToken({ payload: { sub: otherUser } }));

  assert.equal(response.status, 201);
  const { id } = await response.json();
  assert.equal((await prisma.trip.findUniqueOrThrow({ where: { id } })).ownerId, otherUser);
});

// Without a usable login: 401, before ORS is called (no quota used) and before anything is saved.
for (const [description, headers] of [
  ["no Authorization header", async () => ({})],
  ["an empty Bearer token", async () => ({ Authorization: "Bearer " })],
  ["a scheme other than Bearer", async () => ({ Authorization: `Basic ${LOGIN_TOKEN}` })],
  ["an expired token", async () => ({ Authorization: `Bearer ${await supabase.makeToken({ expiresIn: 0 })}` })],
  ["a token for the wrong audience", async () => ({ Authorization: `Bearer ${await supabase.makeToken({ audience: "anon" })}` })],
  ["junk", async () => ({ Authorization: "Bearer not-a-token" })],
] as const) {
  test(`POST /trips answers 401 for ${description}, without calling ORS or saving`, async (t) => {
    const orsCalls = fakeOrs(t, () => Response.json(ORS_ROUTE));

    const response = await fetch(`${baseUrl}/trips`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": freshIp(), ...(await headers()) },
      body: JSON.stringify(VALID_TRIP),
    });

    assert.equal(response.status, 401);
    assert.match((await response.json()).error, /log in/i);
    assert.equal(orsCalls.length, 0);
    assert.equal(await prisma.trip.count(), 0);
    assert.equal(await prisma.user.count(), 0);
  });
}

test("a missing login is reported before invalid input", async () => {
  assert.equal((await postTrip({}, null)).status, 401);
});

test("POST /trips saves nothing and answers 502 when ORS fails", async (t) => {
  fakeOrs(t, () => Response.json({ error: "Internal error" }, { status: 500 }));
  t.mock.method(console, "error", () => {});

  const response = await postTrip(VALID_TRIP);

  assert.equal(response.status, 502);
  assert.equal(await prisma.trip.count(), 0);
});

test("POST /trips saves nothing and answers 422 when no road connects the places", async (t) => {
  fakeOrs(t, () => Response.json({ error: { code: 2009 } }, { status: 404 }));

  const response = await postTrip(VALID_TRIP);

  assert.equal(response.status, 422);
  assert.deepEqual(await response.json(), { error: "No driving route connects these places." });
  assert.equal(await prisma.trip.count(), 0);
});

const TITLE_ERROR = "title must be between 1 and 100 characters.";
const PLACES_ERROR = "places must be a list of 2 to 25 places.";
const PLACE_ERROR = "Each place needs a name of 1 to 200 characters, a lat from -90 to 90 and a lng from -180 to 180.";
const [first, second] = VALID_TRIP.places;

for (const [description, body, error] of [
  ["there is no body", undefined, TITLE_ERROR],
  ["the title is missing", { places: VALID_TRIP.places }, TITLE_ERROR],
  ["the title is not text", { ...VALID_TRIP, title: 42 }, TITLE_ERROR],
  ["the title is only spaces", { ...VALID_TRIP, title: "   " }, TITLE_ERROR],
  ["the title is over 100 characters", { ...VALID_TRIP, title: "a".repeat(101) }, TITLE_ERROR],
  ["places is missing", { title: "Trip" }, PLACES_ERROR],
  ["places is not a list", { title: "Trip", places: "Seattle" }, PLACES_ERROR],
  ["there is only one place", { title: "Trip", places: [first] }, PLACES_ERROR],
  ["there are more than 25 places", { title: "Trip", places: Array(26).fill(first) }, PLACES_ERROR],
  ["a place is null", { title: "Trip", places: [first, null] }, PLACE_ERROR],
  ["a place has no name", { title: "Trip", places: [first, { ...PORTLAND }] }, PLACE_ERROR],
  ["a place name is empty", { title: "Trip", places: [first, { ...second, name: " " }] }, PLACE_ERROR],
  ["a place name is over 200 characters", { title: "Trip", places: [first, { ...second, name: "a".repeat(201) }] }, PLACE_ERROR],
  ["a lat is out of range", { title: "Trip", places: [first, { ...second, lat: 91 }] }, PLACE_ERROR],
  ["a lng is text", { title: "Trip", places: [first, { ...second, lng: "-122.68" }] }, PLACE_ERROR],
] as const) {
  test(`POST /trips answers 400 when ${description}`, async (t) => {
    const calls = fakeOrs(t, () => Response.json(ORS_THREE_PLACES));

    const response = await postTrip(body);

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error });
    assert.equal(calls.length, 0, "bad input must never reach ORS");
    assert.equal(await prisma.trip.count(), 0);
  });
}

// --- GET /trips/:id ---

test("GET /trips/:id returns a saved trip with its stops and legs in order", async (t) => {
  fakeOrs(t, () => Response.json(ORS_THREE_PLACES));
  const { id } = await (await postTrip(SEATTLE_PORTLAND_EUGENE)).json();

  // Loading must not call ORS: the route was stored when the trip was saved.
  const calls = fakeOrs(t, () => Response.json(ORS_THREE_PLACES));
  const response = await fetch(`${baseUrl}/trips/${id}`);

  assert.equal(response.status, 200);
  const trip = await response.json();
  assert.equal(trip.id, id);
  assert.equal(trip.title, "Seattle to Eugene");
  assert.ok(!Number.isNaN(Date.parse(trip.createdAt)), "createdAt is a date");
  assert.deepEqual(trip.stops, [
    { position: 0, name: "Seattle, WA, USA", ...SEATTLE },
    { position: 1, name: "Portland, OR, USA", ...PORTLAND },
    { position: 2, name: "Eugene, OR, USA", lat: 44.05, lng: -123.09 },
  ]);
  assert.deepEqual(trip.legs, [
    {
      fromPosition: 0,
      toPosition: 1,
      distance: 280000,
      duration: 10800,
      geometry: { type: "LineString", coordinates: [[-122.33, 47.67], [-122.5, 46.5], [-122.68, 45.52]] },
    },
    {
      fromPosition: 1,
      toPosition: 2,
      distance: 180000,
      duration: 6200,
      geometry: { type: "LineString", coordinates: [[-122.68, 45.52], [-122.9, 44.8], [-123.09, 44.05]] },
    },
  ]);
  assert.equal(calls.length, 0, "loading a trip never calls ORS");
});

test("GET /trips/:id returns legs in driving order even if they were stored in another order", async () => {
  // Written straight to the database, last leg first, so the API can't rely on insertion order.
  const line = { type: "LineString", coordinates: [] };
  const trip = await prisma.trip.create({
    data: {
      title: "Out of order",
      stops: { create: [0, 1, 2].map((position) => ({ position, name: `Stop ${position}`, lat: 0, lng: 0 })) },
    },
    include: { stops: { orderBy: { position: "asc" } } },
  });
  const [a, b, c] = trip.stops;
  await prisma.leg.create({ data: { tripId: trip.id, fromStopId: b.id, toStopId: c.id, distance: 2, duration: 2, geometry: line } });
  await prisma.leg.create({ data: { tripId: trip.id, fromStopId: a.id, toStopId: b.id, distance: 1, duration: 1, geometry: line } });

  const { legs } = await (await fetch(`${baseUrl}/trips/${trip.id}`)).json();

  assert.deepEqual(
    legs.map((leg: { fromPosition: number; toPosition: number }) => [leg.fromPosition, leg.toPosition]),
    [
      [0, 1],
      [1, 2],
    ],
  );
});

test("GET /trips/:id answers 404 for an ID that doesn't exist", async () => {
  const response = await fetch(`${baseUrl}/trips/${crypto.randomUUID()}`);

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "Trip not found." });
});

// Postgres would reject these with an error (a 500), so a 404 proves they're caught first.
for (const id of ["not-a-uuid", "1", "' OR 1=1 --"]) {
  test(`GET /trips/:id answers 404 for an ID that isn't a UUID: ${id}`, async () => {
    const response = await fetch(`${baseUrl}/trips/${encodeURIComponent(id)}`);

    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "Trip not found." });
  });
}

// --- Request size and format ---

test("a trip of the biggest valid size gets through the body size limit", async (t) => {
  // 25 places with 200-character names and a 100-character title: the largest input validation allows.
  // ORS is faked to fail, so a 502 shows the body was read and validated without saving anything.
  const calls = fakeOrs(t, () => Response.json({ error: "Internal error" }, { status: 500 }));
  t.mock.method(console, "error", () => {});
  const biggest = {
    title: "t".repeat(100),
    places: Array.from({ length: 25 }, (_, index) => ({ name: "n".repeat(200), lat: 45 + index / 100, lng: -122 })),
  };
  assert.ok(JSON.stringify(biggest).length > 5000, "the test body should be realistically large");

  const response = await postTrip(biggest);

  assert.equal(response.status, 502);
  assert.equal(calls.length, 1);
});

for (const path of ["/route", "/trips"]) {
  test(`POST ${path} answers 413 for a body over 10 KB, without calling ORS`, async (t) => {
    const calls = fakeOrs(t, () => Response.json(ORS_ROUTE));

    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Trip", padding: "x".repeat(11 * 1024) }),
    });

    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: "Request is too large." });
    assert.equal(calls.length, 0);
  });
}

test("POST /trips answers 400 in JSON for a body that isn't valid JSON", async () => {
  const response = await fetch(`${baseUrl}/trips`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: '{"title": "Trip",',
  });

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "Request body must be valid JSON." });
});

// --- Rate limits ---

function requestFrom(ip: string, path: string) {
  // An empty body fails validation, so these requests never reach ORS but still count.
  const init = path === "/places" ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" };
  return fetch(`${baseUrl}${path}`, { ...init, headers: { ...init.headers, "X-Forwarded-For": ip } });
}

test("routes that call ORS allow 30 requests a minute per IP, then answer 429", async () => {
  const ip = freshIp();
  for (let i = 0; i < 30; i++) {
    assert.equal((await requestFrom(ip, "/route")).status, 400, `request ${i + 1} is within the limit`);
  }

  const response = await requestFrom(ip, "/route");

  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), { error: "Too many requests. Please wait a minute and try again." });
  assert.ok(response.headers.get("ratelimit"), "tells the client when the limit resets");
});

test("the ORS limit is shared by search, routing and saving, and doesn't affect other IPs", async () => {
  const ip = freshIp();
  for (let i = 0; i < 10; i++) await requestFrom(ip, "/places");
  for (let i = 0; i < 10; i++) await requestFrom(ip, "/route");
  for (let i = 0; i < 10; i++) await requestFrom(ip, "/trips");

  assert.equal((await requestFrom(ip, "/places")).status, 429);
  assert.equal((await requestFrom(ip, "/trips")).status, 429);
  assert.equal((await requestFrom(freshIp(), "/places")).status, 400, "another IP still gets through");
});

test("a visitor can't dodge the limit by sending a fake address in front of Render's chain", async () => {
  // Render's proxies add 3 entries: "<visitor>, <proxy>, <proxy>". A visitor can send their own
  // X-Forwarded-For first, which puts extra (fake) entries in front. The API must still use <visitor>.
  const visitor = freshIp();
  const fromVisitor = (fake: string) =>
    fetch(`${baseUrl}/places`, { headers: { "X-Forwarded-For": `${fake}, ${visitor}, 10.200.0.1, 10.200.0.2` } });

  for (let i = 0; i < 30; i++) await fromVisitor(`203.0.113.${i}`);

  assert.equal((await fromVisitor("198.51.100.99")).status, 429, "a new fake address doesn't reset the limit");
});

test("every route allows 120 requests a minute per IP", async () => {
  const ip = freshIp();
  for (let i = 0; i < 120; i++) {
    await fetch(`${baseUrl}/health`, { headers: { "X-Forwarded-For": ip } });
  }

  const response = await fetch(`${baseUrl}/health`, { headers: { "X-Forwarded-For": ip } });

  assert.equal(response.status, 429);
});

for (const setting of ["WEB_ORIGIN", "SUPABASE_URL"]) {
  test(`the API refuses to start without ${setting}`, async () => {
    const env = { ...process.env };
    delete env[setting];

    // A separate process, because this one has already loaded app.ts with every setting in place.
    const run = promisify(execFile)(process.execPath, ["--import", "tsx", "src/index.ts"], { env });

    await assert.rejects(run, (error: Error & { stderr: string }) => {
      assert.match(error.stderr, new RegExp(`${setting} is not set`));
      return true;
    });
  });
}
