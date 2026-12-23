// WHETHER THE READER IS STILL ON THE JOIN FORM'S TRIP, so what the form holds
// for its return goes once no return can use it (Join.md:27, :107, :109, :135;
// About.md:25, Terms.md:17, Privacy.md:17).
//
// THE WAY BACK IS BY ADDRESS AS WELL AS BY HISTORY. A page the form opened
// names the form and its arrow opens it anew, wherever that page stands in the
// window. A legal page opened from About or from another legal page may name no
// form; its way back is the page beneath it. So the trip is the pages that name
// the form, and the legal pages that stand on one of those with nothing else
// between.
//
// The browser says when the window moves and what lies beneath
// (https://developer.mozilla.org/en-US/docs/Web/API/Navigation/currententrychange_event).
// One without the Navigation API tells only a step through its history
// (`popstate`); there the root layout tells a move by a link (`onClientMove`),
// and the address it came to is all there is to judge. A legal page counts as on
// the trip there, since the return is promised and nothing shows that it is off
// it.

import { isLegalAddress, openerOf } from "@/lib/legal/pages";
import { extractInviteId } from "@/lib/onboarding/invite-input";
import { joinHref, joinLayerOf, joinOriginOf } from "@/lib/onboarding/join-origin";
import { onClientMove } from "@/lib/ui/client-moves";

/** Whether an address is the form at `form` (`joinHref`), or a page whose arrow leads there. */
function leadsTo(form: string, { origin, pathname, href, searchParams }: URL): boolean {
  if (pathname.startsWith("/join/")) {
    const id = extractInviteId(pathname);
    return id !== null && joinHref(id, joinOriginOf(searchParams.get("from"))) === form;
  }
  if (pathname !== "/about" && !isLegalAddress(href)) return false;
  const named = joinLayerOf({
    from: searchParams.get("from"),
    invite: searchParams.get("invite"),
    door: searchParams.get("door"),
  });
  if (named !== null) return named === form;
  const opener = isLegalAddress(href) ? openerOf(searchParams) : null;
  return opener !== null && leadsTo(form, new URL(opener.href, origin));
}

function onTrip(form: string): boolean {
  const navigation = window.navigation as Navigation | undefined;
  const current = navigation?.currentEntry;
  if (navigation === undefined || !current) {
    const here = new URL(window.location.href);
    return isLegalAddress(here.href) || leadsTo(form, here);
  }
  for (const { url } of navigation.entries().slice(0, current.index + 1).reverse()) {
    if (url === null) return false;
    if (leadsTo(form, new URL(url))) return true;
    if (!isLegalAddress(url)) return false;
  }
  return false;
}

/** Calls `end` once, when the window comes to a place the trip from `form` does not lead back from; answers the stop. */
export function watchTrip(form: string, end: () => void): () => void {
  const navigation = window.navigation as Navigation | undefined;
  const stop = () => {
    navigation?.removeEventListener("currententrychange", moved);
    window.removeEventListener("popstate", moved);
    stopHearingLinks?.();
  };
  function moved() {
    if (onTrip(form)) return;
    stop();
    end();
  }
  navigation?.addEventListener("currententrychange", moved);
  window.addEventListener("popstate", moved);
  const stopHearingLinks = navigation === undefined ? onClientMove(moved) : undefined;
  return stop;
}
