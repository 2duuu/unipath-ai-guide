/**
 * Synthetic access tokens. They look like the server's (a JWT whose payload has `user_id`,
 * backend/app/core/security.py) but have no valid signature.
 */
const encode = (value: unknown) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value))))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const jwt = (payload: unknown) => `${encode({ alg: "HS256", typ: "JWT" })}.${encode(payload)}.synthetic`;

/** `version` makes a later token of the same account differ. The note needs both special characters of base64url. */
export const accessToken = (userId: number, version = 1) =>
  jwt({ user_id: userId, exp: 1_800_000_000 + version, type: "access", note: "~~~???>>>ÿÿÿ" });
