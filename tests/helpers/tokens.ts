import { randomBytes } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet, type JWTPayload } from "jose";

export const TEST_PROJECT_ID = "test-project";
export const TEST_ISSUER = `https://securetoken.google.com/${TEST_PROJECT_ID}`;

/** A Firebase-style uid: 28 url-safe characters, not a uuid. */
export const testUid = () => randomBytes(21).toString("base64url");

/** A throwaway RS256 key pair standing in for Google's Firebase signing keys. */
export async function testSigner() {
  const { privateKey, publicKey } = await generateKeyPair("RS256", { extractable: true });
  const kid = "test-key";
  const jwks: JSONWebKeySet = { keys: [{ ...(await exportJWK(publicKey)), kid, alg: "RS256", use: "sig" }] };
  const other = await generateKeyPair("RS256");

  /** Signs a token shaped like a Firebase ID token; override any claim, or sign with a foreign key. */
  async function sign(claims: JWTPayload = {}, opts: { foreignKey?: boolean; expiresIn?: string | number } = {}) {
    const { sub = testUid(), iss = TEST_ISSUER, aud = TEST_PROJECT_ID, ...rest } = claims;
    const jwt = new SignJWT({ email: "user@example.test", firebase: { sign_in_provider: "google.com" }, ...rest })
      .setProtectedHeader({ alg: "RS256", kid })
      .setIssuedAt()
      .setIssuer(iss)
      .setAudience(aud)
      .setExpirationTime(opts.expiresIn ?? "1h");
    if (sub !== "") jwt.setSubject(sub);
    return jwt.sign(opts.foreignKey ? other.privateKey : privateKey);
  }
  return { jwks, sign };
}
