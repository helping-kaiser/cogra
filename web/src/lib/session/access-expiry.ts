// Whether an access token's own `exp` has passed (auth.md "Access token", a
// 15-minute JWT; Android's `expired` in `Auth.kt`).
//
// Read, never verified: the server owns the signature, and this only decides
// whether sending the token is worth it. A token whose claims will not parse
// counts as good: the server answers it, and the guard still refreshes and
// replays on the refusal.

/** Refresh this far before `exp` rather than sending a token about to die. */
const CLOCK_SKEW_SECONDS = 30;

export function accessExpired(accessToken: string, nowMs: number = Date.now()): boolean {
  const exp = expiryOf(accessToken);
  return exp !== null && exp - CLOCK_SKEW_SECONDS <= Math.floor(nowMs / 1000);
}

/** The `exp` claim in epoch seconds; null where the token does not say. */
function expiryOf(accessToken: string): number | null {
  const parts = accessToken.split(".");
  if (parts.length !== 3) return null;
  try {
    // JWS parts are base64url without padding (RFC 7515 §2). `atob` takes the
    // plain alphabet and does without the padding, and its byte string is
    // enough for JSON whose one field read here is a number.
    const claims: unknown = JSON.parse(atob(parts[1].replaceAll("-", "+").replaceAll("_", "/")));
    if (typeof claims !== "object" || claims === null || !("exp" in claims)) return null;
    return typeof claims.exp === "number" ? claims.exp : null;
  } catch {
    return null;
  }
}
