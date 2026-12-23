// A SIGNED-OUT SCREEN COMES BACK AS THE READER LEFT IT from a legal page one of
// its doors opened (SignIn.md, InviteEntry.md, Reset.md, About.md and the other
// boards of the foot line): its fields, what its link answered, how far down the
// reader was.
//
// IN MEMORY ALONE, never in an address or in the browser's storage: a field can
// be a password. One screen is held at a time, for one trip. The next of these
// screens to open takes it or drops it, and an account that begins, ends or
// changes in this browser drops it too.
//
// IT IS THE HISTORY ENTRY'S, by the key the Navigation API gives it: going back
// finds it, and the same screen opened anew starts afresh. A browser without
// the API holds nothing.
//
// THE TRIP LEADS THROUGH LEGAL PAGES ALONE, however many, each above the screen
// in the window's history. The API says when the window moves to another entry
// (https://developer.mozilla.org/en-US/docs/Web/API/Navigation/currententrychange_event),
// and a move to any other place ends the trip and drops what was held.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { onAccountChange } from "@/lib/session/account-change";
import { scrollHostTo, scrollOffsetOf, useScrollHost } from "@/lib/ui/scroll-host";

import { isLegalAddress } from "./pages";
import { entryOnScreen } from "./reading-place";

type Left = {
  readonly screen: string;
  readonly entry: string;
  /** Where the entry stood: another page can take its place. */
  readonly address: string;
  readonly held: unknown;
  readonly offset: number;
};

let left: Left | null = null;

const navigation = () => window.navigation as Navigation | undefined;

function forget() {
  if (left === null) return;
  left = null;
  navigation()?.removeEventListener("currententrychange", forgetOffTrip);
}

/** Drops what is held where the window has come to neither the screen nor a legal page above it. */
function forgetOffTrip() {
  const current = navigation()?.currentEntry;
  if (left === null || !current?.url) return forget();
  const { entry, address } = left;
  if (current.key === entry) {
    if (current.url !== address) forget();
    return;
  }
  // Asked anew each time: a full history lets its oldest entries go.
  const beneath = navigation()?.entries().find(({ key }) => key === entry);
  if (beneath === undefined || beneath.index > current.index || !isLegalAddress(current.url)) forget();
}

onAccountChange(forget);

function recall(screen: string): Left | null {
  if (left === null || typeof window === "undefined") return null;
  return left.screen === screen && left.entry === entryOnScreen() ? left : null;
}

/** Whether this arrival returns to `screen`, for a page that has to know before it draws it. */
export function returnsTo(screen: string): boolean {
  return recall(screen) !== null;
}

/**
 * What the reader left on this screen, or null on any other arrival, and the
 * hold to call as a door is pressed. `ready` says that what the screen shows
 * stands, so the place can be reached.
 */
export function useLeftScreen<Held>(
  screen: string,
  ready = true,
): { readonly returned: Held | null; readonly leave: (held: Held) => void } {
  const host = useScrollHost();
  // Read while rendering: on the way back the browser is at the entry already.
  const [back] = useState(() => recall(screen));
  useEffect(forget, []);

  const landed = useRef(back === null);
  useLayoutEffect(() => {
    if (landed.current || back === null || !ready) return;
    landed.current = true;
    scrollHostTo(host, back.offset);
  }, [back, host, ready]);

  const leave = useCallback(
    (held: Held) => {
      const current = navigation()?.currentEntry;
      if (!current?.url) return forget();
      left = { screen, entry: current.key, address: current.url, held, offset: scrollOffsetOf(host) };
      navigation()?.addEventListener("currententrychange", forgetOffTrip);
    },
    [host, screen],
  );
  return { returned: back === null ? null : (back.held as Held), leave };
}
