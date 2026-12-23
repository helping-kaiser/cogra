// WHERE THE READER WAS ON THE LIST THE STREAM WAS OPENED FROM — Saved, History
// and a tag page — so Back from the stream lands there exactly.
//
// "WHEN press reel.backDisc GIVEN the stream was opened from anywhere else ->
// the stream closes onto where it was opened, the state the reader left
// exactly" (Reel.md:247). The feed and the profile keep their place in an
// external store (`app/feed/feed-memory.ts` says why it is module scope rather
// than Cache Components; `profile-memory.ts` is its profile twin): the pages
// left, and the place held by `usePinnedPlace` (`scroll-pin.ts`). These three
// lists take the same store and the same pin, so "place" means what it means
// on the feed: the pages that were loaded and the scroll position, anchored to
// the card the reader had in view.
//
// WHAT IS HELD, AND WHEN. The list as it stood the moment its clip opened the
// stream, with the place the pin last recorded. A list is held ONE return
// long: the surface that finds it lets it go once it stands again
// (`forgetOrigin`), so any later arrival — from the profile, a chip, a shared
// link — lands as it always has. One stream is open at a time, so one list is
// held at a time.
//
// A LIST LEFT THROUGH THE COMMENTS SHEET OVER IT is held here too, by the door
// followed in the sheet, and comes back only to that thread's own way back
// (`app/comments/thread-over-list.ts`): any other arrival lands as it always has.
//
// THE MEMORY IS ONE READER'S AND ONE LIST'S. Each surface names its list with
// a key (`saved`, `history`, `tag:<name>:<from>`); a different reader or a
// different key is a list that has not been left yet.

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

import { usePinnedPlace, type ScrollPlace } from "@/lib/ui/scroll-pin";

const TOP: ScrollPlace = { offset: 0, anchorId: null, anchorTop: 0 };

export type OriginMemory<Held> = {
  readonly key: string;
  readonly reader: string | null;
  /** The surface's own pages and what they answer, as it left them. */
  readonly held: Held;
  /** The reader's place, as the pin last recorded it. */
  readonly place: ScrollPlace;
  /** Held by a door in the comments sheet over the list, for that thread's way back alone. */
  readonly byThread?: boolean;
};

let memory: OriginMemory<unknown> | null = null;

/** Keep the list as it stands, at the moment its clip opens the stream. */
export function holdOrigin<Held>(left: OriginMemory<Held>): void {
  memory = left;
}

/**
 * The list `reader` left under `key`, or null. A READ, NOT A TAKE: a lazy
 * state initializer may run twice (React StrictMode), so the surface lets it
 * go with {@link forgetOrigin} once it stands again.
 */
export function recallOrigin<Held>(
  key: string,
  reader: string | null,
  threadBack = false,
): OriginMemory<Held> | null {
  if (memory === null || memory.key !== key || memory.reader !== reader) return null;
  return memory.byThread === true && !threadBack ? null : (memory as OriginMemory<Held>);
}

/** The list stands again — or the reader left it for good: it comes back once. */
export function forgetOrigin(key: string, reader: string | null): void {
  if (memory !== null && memory.key === key && memory.reader === reader) memory = null;
}

/** Drop it — a cold start, for a test. */
export function forgetAllOrigins(): void {
  memory = null;
}

/**
 * A stream origin's place, for the surface that lists it: what it left the
 * last time its clip opened the stream (null on any other arrival), the hold
 * to call as a clip opens the stream, and the pin's release for a move of the
 * reader's own — a pull, Back to top.
 *
 * The held list is read ONCE, at mount, through a lazy state initializer, so
 * the surface seeds its state from it and its pages are back on the FIRST
 * render, before any paint — the scroller as tall as it was when the reader
 * left, which is what lets the pin land on the place.
 */
export function useOriginPlace<Held>(
  key: string,
  reader: string | null,
  host: RefObject<HTMLElement | null> | null,
  /** Whether this arrival is the way back of a thread over the list. */
  threadBack = false,
): {
  readonly returned: Held | null;
  readonly hold: (held: Held, byThread?: boolean) => void;
  readonly release: () => void;
} {
  const [returned] = useState(() => recallOrigin<Held>(key, reader, threadBack));
  const place = useRef<ScrollPlace>(returned?.place ?? TOP);
  const record = useCallback((at: ScrollPlace) => {
    place.current = at;
  }, []);
  const { release } = usePinnedPlace({ host, place: returned?.place ?? null, record });
  useEffect(() => {
    if (returned !== null) forgetOrigin(key, reader);
  }, [returned, key, reader]);
  const hold = useCallback(
    (held: Held, byThread = false) => holdOrigin({ key, reader, held, place: place.current, byThread }),
    [key, reader],
  );
  return { returned: returned?.held ?? null, hold, release };
}
