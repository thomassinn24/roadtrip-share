import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import type { AddressInfo } from "node:net";
import { after, before, test, type TestContext } from "node:test";
import { promisify } from "node:util";

const WEB_ORIGIN = "http://localhost:5173";

// app.ts checks its settings as soon as it's imported, so set them first and import afterwards.
process.env.WEB_ORIGIN = WEB_ORIGIN;
process.env.ORS_API_KEY = "test-key";
const { app } = await import("./app.js");

let server: ReturnType<typeof app.listen>;
let baseUrl: string;

before(async () => {
  // Port 0 lets the OS pick a free port, so tests never clash with a running dev server.
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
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

function postRoute(body?: unknown) {
  return fetch(`${baseUrl}/route`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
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

function postTrip(body?: unknown) {
  return fetch(`${baseUrl}/trips`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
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

test("POST /trips accepts a valid trip (saving comes in task 24)", async () => {
  const response = await postTrip(VALID_TRIP);

  // 501 rather than 400 shows the input passed validation.
  assert.equal(response.status, 501);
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
  test(`POST /trips answers 400 when ${description}`, async () => {
    const response = await postTrip(body);

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error });
  });
}

test("the API refuses to start without WEB_ORIGIN", async () => {
  const env = { ...process.env };
  delete env.WEB_ORIGIN;

  // A separate process, because this one has already loaded app.ts with WEB_ORIGIN set.
  const run = promisify(execFile)(process.execPath, ["--import", "tsx", "src/index.ts"], { env });

  await assert.rejects(run, (error: Error & { stderr: string }) => {
    assert.match(error.stderr, /WEB_ORIGIN is not set/);
    return true;
  });
});
