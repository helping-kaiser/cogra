// WHERE THE READER STOOD IN A LEGAL TEXT when another page opened over it, so
// Back stands them there again: the language they read, the Contents row as
// they left it, and how far down they were (Terms.md, Privacy.md).
//
// A place belongs to one entry of this window's history, by the key the
// Navigation API gives it: going back finds it, and the same page opened anew
// is another entry, which starts at its top. It belongs to one version too, so
// a changed text is never entered halfway down. A browser without the API
// keeps no place. Module scope, so it lives as long as the loaded app.

import type { LegalLanguage } from "./language";

export type ReadingPlace = {
  readonly version: number;
  readonly language: LegalLanguage;
  readonly contentsOpen: boolean;
  readonly offset: number;
};

const places = new Map<string, ReadingPlace>();

/**
 * The history entry on screen. While a page opened by a press first renders this
 * is still the entry beneath it; on the way back the browser is there already.
 */
export function entryOnScreen(): string | null {
  return (window.navigation as Navigation | undefined)?.currentEntry?.key ?? null;
}

export function keepReadingPlace(entry: string | null, place: ReadingPlace): void {
  if (entry !== null) places.set(entry, place);
}

export function readingPlaceAt(entry: string | null, version: number): ReadingPlace | null {
  const place = entry === null ? undefined : places.get(entry);
  return place?.version === version ? place : null;
}
