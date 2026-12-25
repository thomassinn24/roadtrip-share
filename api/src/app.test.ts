import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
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
