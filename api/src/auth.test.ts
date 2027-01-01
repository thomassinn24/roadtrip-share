import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWTPayload } from "jose";
import { createLoginVerifier, InvalidLoginError } from "./auth.js";

// A stand-in for Supabase: our own key pair, with the public half served at the same path
// Supabase uses. Tokens are signed here with the private half, like Supabase signs real ones.
const KEY_ID = "test-key";
let privateKey: CryptoKey;
let jwksServer: Server;
let supabaseUrl: string;
let jwksStatus = 200;
let verifyLoginToken: (token: string) => Promise<unknown>;

before(async () => {
  const keyPair = await generateKeyPair("ES256");
  privateKey = keyPair.privateKey;
  const jwks = { keys: [{ ...(await exportJWK(keyPair.publicKey)), kid: KEY_ID, alg: "ES256" }] };

  jwksServer = createServer((request, response) => {
    if (request.url !== "/auth/v1/.well-known/jwks.json") return void response.writeHead(404).end();
    response.writeHead(jwksStatus, { "Content-Type": "application/json" }).end(JSON.stringify(jwks));
  });
  jwksServer.listen(0);
  await new Promise((resolve) => jwksServer.once("listening", resolve));
  supabaseUrl = `http://localhost:${(jwksServer.address() as AddressInfo).port}`;
  verifyLoginToken = createLoginVerifier(supabaseUrl);
});

after(() => {
  jwksServer.close();
});

const USER_ID = "8f14e45f-ceea-467a-9575-6c5f8b3c2d11";

// A token like the ones Supabase gives a logged-in user, with any part swapped out.
function makeToken(
  options: { payload?: JWTPayload; issuer?: string; audience?: string; expiresIn?: string | number; key?: CryptoKey } = {},
): Promise<string> {
  return new SignJWT({ sub: USER_ID, email: "driver@example.com", ...options.payload })
    .setProtectedHeader({ alg: "ES256", kid: KEY_ID })
    .setIssuer(options.issuer ?? `${supabaseUrl}/auth/v1`)
    .setAudience(options.audience ?? "authenticated")
    .setIssuedAt()
    .setExpirationTime(options.expiresIn ?? "1h")
    .sign(options.key ?? privateKey);
}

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
  jwksStatus = 500;
  try {
    // A fresh verifier, so it hasn't already cached the keys.
    const verify = createLoginVerifier(supabaseUrl);
    const error = await verify(await makeToken()).catch((error: unknown) => error);
    assert.ok(error instanceof Error);
    assert.ok(!(error instanceof InvalidLoginError), `got InvalidLoginError: ${error.message}`);
  } finally {
    jwksStatus = 200;
  }
});

test("an unreachable key address is not reported as an invalid login", async () => {
  // Port 1 on this machine refuses connections.
  const verify = createLoginVerifier("http://localhost:1");
  const error = await verify(await makeToken()).catch((error: unknown) => error);
  assert.ok(error instanceof Error);
  assert.ok(!(error instanceof InvalidLoginError), `got InvalidLoginError: ${error.message}`);
});
