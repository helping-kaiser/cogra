// An access token the browser can read the expiry of, made here and signed by
// nobody: the client reads the claim and leaves the signature to the server.

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** A token whose `exp` lies `seconds` from now; `claims` joins or replaces its own. */
export function accessTokenExpiringIn(seconds: number, claims: Record<string, unknown> = {}): string {
  const exp = Math.floor(Date.now() / 1000) + seconds;
  return [part({ alg: "HS256", typ: "JWT" }), part({ sub: "acct-1", exp, ...claims }), "unsigned"].join(".");
}
