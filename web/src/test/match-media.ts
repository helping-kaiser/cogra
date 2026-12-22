// `matchMedia` as a device answers it: jsdom has none. A test names the
// queries that match; `flip` changes one while the page is up, and the list
// says so through `change`, as the platform does (MDN, MediaQueryList).

import { vi } from "vitest";

class QueryList extends EventTarget {
  constructor(
    readonly media: string,
    private readonly matching: ReadonlySet<string>,
  ) {
    super();
  }
  get matches(): boolean {
    return this.matching.has(this.media);
  }
}

/** Installs the stand-in; undo it with `vi.unstubAllGlobals()`. */
export function stubMatchMedia(...queries: string[]): { flip: (query: string, matches: boolean) => void } {
  const matching = new Set(queries);
  const lists: QueryList[] = [];
  vi.stubGlobal("matchMedia", (media: string) => {
    const list = new QueryList(media, matching);
    lists.push(list);
    return list;
  });
  return {
    flip(query, matches) {
      if (matches) matching.add(query);
      else matching.delete(query);
      for (const list of lists) if (list.media === query) list.dispatchEvent(new Event("change"));
    },
  };
}
