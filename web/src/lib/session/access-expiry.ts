// What this tab reads off its access token (auth.md "Access token", a
// 15-minute JWT): how long it lasts, and whose it is.
//
// Read, never verified: the server owns the signature, and this only decides
// whether sending the token is worth it. A token whose claims do not say
// counts as good: the server answers it, and the guard still refreshes and
// replays on the refusal.
//
// THE TOKEN'S AGE IS THIS TAB'S, its lifetime the claims' own. The device's
// clock can be hours from the server's; compared with `exp` it would call every
// fresh token dead and rotate the session on every request. Measured from the
// moment the token was received, that offset cancels out. A clock set forward
// meanwhile costs the one refresh its jump looks like; one set back leaves the
// refusal to the replay.

/** Refresh this far before the end rather than sending a token about to die. */
const EARLY_SECONDS = 30;

export function accessExpired(
  accessToken: string,
  receivedAt: number | null,
  nowMs: number = Date.now(),
): boolean {
  const { iat, exp } = claimsOf(accessToken);
  if (receivedAt === null || typeof iat !== "number" || typeof exp !== "number") return false;
  const good = exp - iat - EARLY_SECONDS;
  // One that would be over as it arrives says nothing: it would be refreshed
  // for every request.
  return good > 0 && nowMs - receivedAt >= good * 1000;
}

/** The account the token speaks for; null where it does not say. */
export function accountOf(accessToken: string): string | null {
  const { sub } = claimsOf(accessToken);
  return typeof sub === "string" ? sub : null;
}

type Claims = { readonly iat?: unknown; readonly exp?: unknown; readonly sub?: unknown };

function claimsOf(accessToken: string): Claims {
  const parts = accessToken.split(".");
  if (parts.length !== 3) return {};
  try {
    // JWS parts are base64url without padding (RFC 7515 §2). `atob` takes the
    // plain alphabet and does without the padding, and its byte string is
    // enough for JSON whose fields read here are numbers and a UUID.
    const claims: unknown = JSON.parse(atob(parts[1].replaceAll("-", "+").replaceAll("_", "/")));
    return typeof claims === "object" && claims !== null ? claims : {};
  } catch {
    return {};
  }
}
