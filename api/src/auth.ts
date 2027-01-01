import { createRemoteJWKSet, errors, jwtVerify } from "jose";

export type LoginUser = { id: string; email: string | undefined };

// The token is missing, forged, expired or meant for something else: the API answers 401.
// Anything else (like Supabase's key list being unreachable) is thrown as is, so it can become
// a 5xx instead of telling a logged-in user their login is wrong.
export class InvalidLoginError extends Error {}

// jose errors that mean the token itself is bad. Listed one by one, rather than "any jose error",
// because jose uses its generic error for a failed key download too (say, Supabase returns 500),
// and that must not tell a logged-in user their login is wrong.
const TOKEN_ERROR_CODES = new Set([
  errors.JWTInvalid.code, // not a well-formed token
  errors.JWSInvalid.code,
  errors.JWTExpired.code,
  errors.JWTClaimValidationFailed.code, // wrong issuer or audience
  errors.JWSSignatureVerificationFailed.code, // forged, or signed by another key
  errors.JWKSNoMatchingKey.code, // signed with a key Supabase doesn't publish
  errors.JWKSMultipleMatchingKeys.code,
  errors.JOSEAlgNotAllowed.code, // an algorithm other than ES256
  errors.JOSENotSupported.code,
]);

// Supabase signs each login token with its private key and publishes the public keys at a fixed
// address, so the API can check tokens itself instead of asking Supabase about every request.
export function createLoginVerifier(supabaseUrl: string) {
  // Supabase puts this exact issuer in its tokens, e.g. https://<project>.supabase.co/auth/v1
  const issuer = new URL("/auth/v1", supabaseUrl).href;
  // Fetches the keys on first use and caches them. An unknown key ID triggers a refetch, so a key
  // rotation in Supabase doesn't need a redeploy here.
  const keys = createRemoteJWKSet(new URL("/auth/v1/.well-known/jwks.json", supabaseUrl));

  return async function verifyLoginToken(token: string): Promise<LoginUser> {
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer,
        // Supabase gives logged-in users this audience. Anonymous tokens (the publishable key
        // used as a token) are rejected here.
        audience: "authenticated",
        // Only the algorithm Supabase's keys use, so a token can't pick a weaker one.
        algorithms: ["ES256"],
      });
      // sub is the Supabase user ID, which becomes our User ID.
      if (typeof payload.sub !== "string" || payload.sub === "") {
        throw new InvalidLoginError("Login token has no user ID.");
      }
      return { id: payload.sub, email: typeof payload.email === "string" ? payload.email : undefined };
    } catch (error) {
      if (error instanceof errors.JOSEError && TOKEN_ERROR_CODES.has(error.code)) {
        throw new InvalidLoginError(error.message);
      }
      throw error;
    }
  };
}
