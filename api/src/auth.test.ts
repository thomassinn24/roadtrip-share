import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { generateKeyPair } from "jose";
import { createLoginVerifier, InvalidLoginError } from "./auth.js";
import { startFakeSupabase } from "./fakeSupabase.test-helper.js";

const USER_ID = "8f14e45f-ceea-467a-9575-6c5f8b3c2d11"; // The fake Supabase's default user.
const KEY_ID = "test-key";
let supabase: Awaited<ReturnType<typeof startFakeSupabase>>;
let verifyLoginToken: (token: string) => Promise<unknown>;

before(async () => {
  supabase = await startFakeSupabase();
  verifyLoginToken = createLoginVerifier(supabase.url);
});

after(() => {
  supabase.close();
});

const makeToken = (options?: Parameters<typeof supabase.makeToken>[0]) => supabase.makeToken(options);

test("a valid login token gives the user's ID and email", async () => {
  assert.deepEqual(await verifyLoginToken(await makeToken()), { id: USER_ID, email: "driver@example.com" });
});

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

for (const [description, tokenFor] of [
  ["expired", () => makeToken({ expiresIn: Math.floor(Date.now() / 1000) - 60 })],
  ["from another issuer", () => makeToken({ issuer: "https://someone-else.supabase.co/auth/v1" })],
  // Supabase's anonymous role: someone using the public key as if it were a login.
  ["not for a logged-in user", () => makeToken({ audience: "anon" })],
  ["signed by a different key", async () => makeToken({ key: (await generateKeyPair("ES256")).privateKey })],
  ["without a user ID", () => makeToken({ payload: { sub: undefined } })],
  // The classic attack: a token that says it needs no signature at all.
  [
    "unsigned",
    async () => {
      const [, payload] = (await makeToken()).split(".");
      return `${base64url({ alg: "none", kid: KEY_ID })}.${payload}.`;
    },
  ],
  ["not a token at all", async () => "not-a-token"],
  ["empty", async () => ""],
] as const) {
  test(`a login token that is ${description} is rejected as an invalid login`, async () => {
    const token = await tokenFor();
    await assert.rejects(verifyLoginToken(token), InvalidLoginError);
  });
}

// If Supabase is down, a logged-in user should see "try again", not "your login is invalid".
test("a failed key download is not reported as an invalid login", async () => {
  supabase.setJwksStatus(500);
  try {
    // A fresh verifier, so it hasn't already cached the keys.
    const verify = createLoginVerifier(supabase.url);
    const error = await verify(await makeToken()).catch((error: unknown) => error);
    assert.ok(error instanceof Error);
    assert.ok(!(error instanceof InvalidLoginError), `got InvalidLoginError: ${error.message}`);
  } finally {
    supabase.setJwksStatus(200);
  }
});

test("an unreachable key address is not reported as an invalid login", async () => {
  // Port 1 on this machine refuses connections.
  const verify = createLoginVerifier("http://localhost:1");
  const error = await verify(await makeToken()).catch((error: unknown) => error);
  assert.ok(error instanceof Error);
  assert.ok(!(error instanceof InvalidLoginError), `got InvalidLoginError: ${error.message}`);
});
