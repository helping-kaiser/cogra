// An access token the browser can read the claims of, made here and signed by
// nobody: the client reads them and leaves the signature to the server.

import { vi } from "vitest";

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** `acct-1`'s token, minted now and good for `seconds`; `claims` joins or replaces its own. */
export function accessTokenLasting(seconds: number, claims: Record<string, unknown> = {}): string {
  const iat = Math.floor(Date.now() / 1000);
  const own = { sub: "acct-1", iat, exp: iat + seconds, ...claims };
  return [part({ alg: "EdDSA", typ: "JWT" }), part(own), "unsigned"].join(".");
}

/** Runs `act` as it ran `seconds` ago, by this tab's clock. */
export function longAgo<T>(seconds: number, act: () => T): T {
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() - seconds * 1000);
  try {
    return act();
  } finally {
    now.mockRestore();
  }
}
