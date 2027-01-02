import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWTPayload } from "jose";

// A stand-in for Supabase Auth in tests: our own key pair, with the public half served at the
// same path Supabase uses. Tokens are signed with the private half, like Supabase signs real ones,
// so the API's real download-and-check code runs.
export async function startFakeSupabase() {
  const KEY_ID = "test-key";
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwks = { keys: [{ ...(await exportJWK(publicKey)), kid: KEY_ID, alg: "ES256" }] };
  let jwksStatus = 200;

  const server = createServer((request, response) => {
    if (request.url !== "/auth/v1/.well-known/jwks.json") return void response.writeHead(404).end();
    response.writeHead(jwksStatus, { "Content-Type": "application/json" }).end(JSON.stringify(jwks));
  });
  server.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://localhost:${(server.address() as AddressInfo).port}`;

  return {
    url,
    // Makes the key list download fail with this status, to test Supabase being down.
    setJwksStatus(status: number) {
      jwksStatus = status;
    },
    // A token like the ones Supabase gives a logged-in user, with any part swapped out.
    makeToken(
      options: { payload?: JWTPayload; issuer?: string; audience?: string; expiresIn?: string | number; key?: CryptoKey } = {},
    ): Promise<string> {
      return new SignJWT({ sub: "8f14e45f-ceea-467a-9575-6c5f8b3c2d11", email: "driver@example.com", ...options.payload })
        .setProtectedHeader({ alg: "ES256", kid: KEY_ID })
        .setIssuer(options.issuer ?? `${url}/auth/v1`)
        .setAudience(options.audience ?? "authenticated")
        .setIssuedAt()
        .setExpirationTime(options.expiresIn ?? "1h")
        .sign(options.key ?? privateKey);
    },
    close() {
      server.close();
    },
  };
}
