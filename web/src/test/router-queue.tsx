// NEXT'S ROUTER QUEUE IN SMALL, for what a plain spy cannot show: a navigation
// asked for while another is on its way discards that one, whose page never
// comes, and a page moves only when the last one asked for commits. Next
// 16.5.3 does it in `app-router-instance.ts` (`dispatchAction`: a navigate or a
// restore marks the pending action discarded, and its result is dropped) and
// draws the move as a transition over the promise of the next state
// (`sequential-router-queue.ts`, `use-action-queue.ts`). An arrival at the
// address already shown changes neither pathname nor query, so nothing that
// reads them hears of it.
//
// A test file mocks `next/navigation` with this module and wraps its tree in
// `RouterQueue`.

import { act } from "@testing-library/react";
import {
  createContext,
  startTransition,
  use,
  useContext,
  useLayoutEffect,
  useMemo,
  useReducer,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";

type Place = { readonly path: string; readonly search: string };

const placeOf = (href: string): Place => {
  const [path = "", search = ""] = href.split("?");
  return { path, search };
};

const queue: {
  place: Place;
  pending: { readonly href: string; readonly commit: (place: Place) => void } | null;
  asked: string[];
  show: (next: Place | Promise<Place>) => void;
  drawAgain: () => void;
} = { place: placeOf("/"), pending: null, asked: [], show: () => {}, drawAgain: () => {} };

function go(href: string): void {
  queue.asked.push(href);
  let commit: (place: Place) => void = () => {};
  const arriving = new Promise<Place>((resolve) => {
    commit = resolve;
  });
  queue.pending = { href, commit };
  startTransition(() => queue.show(arriving));
}

const router = { push: go, replace: go, prefetch: () => {}, back: () => {} };

/** What a page asks for of its own, whenever its answer comes. */
export const asksFor = go;

/** The tab as a load of `href` leaves it. */
export function loadsAt(href: string): void {
  queue.place = placeOf(href);
  queue.pending = null;
  queue.asked = [];
}

/** Every address asked for since the load, in order. */
export const askedFor = (): readonly string[] => queue.asked;

/** The address still on its way, or null. */
export const onItsWay = (): string | null => queue.pending?.href ?? null;

/**
 * Runs `move` and draws it. A transition begun inside a synchronous `act`, as
 * every `fireEvent` is one, and waiting on a promise as that `act` ends is not
 * taken up again when the promise answers (React warns: "the `act` call was not
 * awaited"). A drawing of its own has React look at what still waits; outside
 * of tests there is no `act` and nothing to wake.
 */
const drawn = (move: () => void) =>
  act(async () => {
    move();
    await null;
    flushSync(queue.drawAgain);
  });

/** The last navigation asked for arrives. */
export async function arrives(): Promise<void> {
  const next = queue.pending;
  if (next === null) throw new Error("no navigation is on its way");
  queue.pending = null;
  queue.place = placeOf(next.href);
  await drawn(() => next.commit(queue.place));
}

/** Next's own answer to a `pageshow` out of the back/forward cache: the address shown, restored at once. */
export async function restores(): Promise<void> {
  queue.pending = null;
  await drawn(() => startTransition(() => queue.show({ ...queue.place })));
}

const PathContext = createContext("/");
const SearchContext = createContext("");

export function RouterQueue({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Place | Promise<Place>>(() => queue.place);
  const [, drawAgain] = useReducer((times: number) => times + 1, 0);
  // Ahead of every page's own effect, which may navigate as it mounts.
  useLayoutEffect(() => {
    queue.show = setState;
    queue.drawAgain = drawAgain;
  }, []);
  const place = state instanceof Promise ? use(state) : state;
  return (
    <PathContext value={place.path}>
      <SearchContext value={place.search}>{children}</SearchContext>
    </PathContext>
  );
}

/** What `next/navigation` answers under `RouterQueue`. */
export const useRouter = () => router;
export const usePathname = () => useContext(PathContext);
export function useSearchParams(): URLSearchParams {
  const search = useContext(SearchContext);
  return useMemo(() => new URLSearchParams(search), [search]);
}
