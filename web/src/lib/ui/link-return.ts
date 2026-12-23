// WHERE BACK RETURNS FROM A SCREEN A LINK OPENED: "a direct link opens as a
// layer over the app", and Back returns to exactly the state it opened over;
// with nothing beneath, to the screen's own root (design/readme.md,
// Navigation; Join.md:19, :21; VouchAsk.md:41-47).
//
// THE BROWSER SAYS WHAT IS BENEATH. A tapped link is a full page load, so
// nothing this app keeps in memory survives it, and `history.length` counts
// other sites' pages too. The Navigation API lists this window's entries of
// this origin next to the current one, across page loads, and nothing of any
// other site
// (https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API; HTML,
// "get session history entries for the navigation API"). A browser without it
// answers as if nothing were beneath.

import { extractInviteId } from "@/lib/onboarding/invite-input";
import { useAuthPhase, type AuthPhase } from "@/lib/session/provider";

/**
 * The screen a link opened, by the id its link carries, or the invite door or
 * sign-in, which carry none. Sign-in never returns to the place: it only asks
 * whether there is one (`app/login/system-back.ts`).
 */
export type LinkLanding =
  | { readonly kind: "invite" | "ask"; readonly id: string }
  | { readonly kind: "door" }
  | { readonly kind: "signIn" };

/**
 * Whether an entry is the landing's own and not the place it opened over: the
 * landing itself (a link tapped twice, an ask brought back by its sign-in), or
 * a page opened from it whose arrow leads back to it (About and SignIn, which
 * name the join form in their address). Returning to one of these would walk
 * the reader in a circle.
 */
function ownedBy(landing: LinkLanding, url: URL): boolean {
  // Every form the door opened, and each page a form opened, comes back to it.
  if (landing.kind === "door") {
    return url.pathname === "/join" || url.pathname.startsWith("/join/") || url.searchParams.get("from") === "join";
  }
  // The reset page's arrow leads back to sign-in.
  if (landing.kind === "signIn") return url.pathname === "/login" || url.pathname === "/reset";
  if (landing.kind === "ask") return url.pathname.toLowerCase() === `/vouch/${landing.id}`.toLowerCase();
  const named = url.pathname.startsWith("/join/")
    ? url.pathname
    : url.searchParams.get("from") === "join"
      ? (url.searchParams.get("invite") ?? "")
      : "";
  return extractInviteId(named) === landing.id.toLowerCase();
}

/**
 * The nearest entry beneath the landing that is a place the reader was, or
 * null where this window holds none. Sign-in is a place only to a reader who
 * is signed out.
 */
export function placeBeneath(landing: LinkLanding, phase: AuthPhase): NavigationHistoryEntry | null {
  const navigation = window.navigation as Navigation | undefined;
  const current = navigation?.currentEntry;
  if (navigation === undefined || current === null || current === undefined) return null;
  for (const entry of navigation.entries().slice(0, Math.max(current.index, 0)).reverse()) {
    // An address the browser withholds cannot be told from the landing's own.
    if (!entry.url) return null;
    const url = new URL(entry.url);
    if (ownedBy(landing, url)) continue;
    if (phase !== "signedOut" && url.pathname === "/login") continue;
    return entry;
  }
  return null;
}

/**
 * The one decision every link's landing takes on Back: returns to the place
 * beneath and answers true, or answers false and leaves the caller to its own
 * target.
 * `leaving` hears the place just before the reader goes there.
 */
export function useReturnBeneath(
  landing: LinkLanding,
): (leaving?: (place: NavigationHistoryEntry) => void) => boolean {
  const phase = useAuthPhase();
  return (leaving) => {
    const place = placeBeneath(landing, phase);
    if (place === null) return false;
    leaving?.(place);
    // Both promises reject when another navigation overtakes this one, which
    // is that navigation's business.
    const { committed, finished } = window.navigation.traverseTo(place.key);
    committed?.catch(() => {});
    finished?.catch(() => {});
    return true;
  };
}
