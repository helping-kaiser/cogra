// THE LEGAL PAGES AS PLACES: which address is one of them, and how one finds its
// way back, to the legal page it was opened from ("its back arrow returns to the
// text where the reader left it") or to the signed-out screen whose foot line
// opened it (Terms.md, Privacy.md, Imprint.md).
//
// The page beneath is asked of the Navigation API, as every link's return is
// (`lib/ui/link-return.ts` says why). Over nothing, or in a browser without the
// API, the arrow opens the page its address names, with that page's own origin,
// or the root where it names none.

import { joinLayerOf } from "@/lib/onboarding/join-origin";

export type LegalPage = "terms" | "privacy" | "imprint";

const PAGES: readonly LegalPage[] = ["terms", "privacy", "imprint"];

const pageNamed = (name: string | null): LegalPage | null => PAGES.find((page) => page === name) ?? null;

const pageAt = (pathname: string) => pageNamed(pathname.replace(/^\//, "").replace(/\/$/, ""));

/** Whether a full address of this app is a legal page's. */
export const isLegalAddress = (address: string): boolean => pageAt(new URL(address).pathname) !== null;

/** The address people reach CoGra at, which a text may name in full whatever host serves the page. */
const PUBLIC_ORIGIN = "https://cogra.me";

/** The legal page a link in a text leads to, and the section it names; null for any other target. */
export function legalTargetOf(href: string): { readonly page: LegalPage; readonly section: string | null } | null {
  const here = window.location.origin;
  let url: URL;
  try {
    url = new URL(href, here);
  } catch {
    return null;
  }
  if (url.origin !== here && url.origin !== PUBLIC_ORIGIN) return null;
  const page = pageAt(url.pathname);
  return page === null ? null : { page, section: url.hash === "" ? null : url.hash.slice(1) };
}

/** The join form an address names as the page's own opener; null for any other door. */
const joinFormOf = (params: { get(name: string): string | null }): string | null =>
  joinLayerOf({ from: params.get("from"), invite: params.get("invite"), door: params.get("door") });

/**
 * The join form the trip through the legal pages began at, opened from it or by
 * way of other legal pages (Join.md:145); null for a trip that began elsewhere.
 */
export function joinTripOf(params: { get(name: string): string | null }): string | null {
  if (pageNamed(params.get("from")) === null) return joinFormOf(params);
  return joinFormOf(new URLSearchParams(params.get("opener") ?? ""));
}

/**
 * The address of a legal page opened from another. It names its opener, and the
 * opener's own origin for a return by address. An opener that was itself opened
 * from a legal page hands on the join form its trip began at and nothing else,
 * so an address never grows.
 */
export function legalHref(page: LegalPage, opener: LegalPage, search: string): string {
  const own = new URLSearchParams(search);
  const params = new URLSearchParams({ from: opener });
  const origin =
    pageNamed(own.get("from")) === null ? own.toString() : joinTripOf(own) === null ? "" : (own.get("opener") ?? "");
  if (origin !== "") params.set("opener", origin);
  return `/${page}?${params}`;
}

/** The legal page an address says it was opened from, with where that page is; null for any other door. */
export function openerOf(params: { get(name: string): string | null }): { readonly page: LegalPage; readonly href: string } | null {
  const page = pageNamed(params.get("from"));
  if (page === null) return null;
  const own = params.get("opener");
  return { page, href: own === null || own === "" ? `/${page}` : `/${page}?${new URLSearchParams(own)}` };
}

/** The address directly beneath this one in the window, where the browser says it. */
function addressBeneath(): URL | null {
  const navigation = window.navigation as Navigation | undefined;
  const index = navigation?.currentEntry?.index ?? 0;
  const url = index > 0 ? navigation?.entries()[index - 1]?.url : null;
  return url ? new URL(url) : null;
}

/** Goes back to `opener` where it is the page directly beneath and answers true; else answers false. */
export function returnToOpener(opener: LegalPage): boolean {
  if (addressBeneath()?.pathname !== `/${opener}`) return false;
  window.history.back();
  return true;
}

/**
 * Goes back to the page directly beneath `page`, whatever it is, and answers
 * true; else answers false. A legal page opened from `page` is no place to
 * return to: its own arrow leads here, and the reader would walk in a circle.
 */
export function returnToPlace(page: LegalPage): boolean {
  const beneath = addressBeneath();
  if (beneath === null) return false;
  if (pageNamed(beneath.pathname.slice(1)) !== null && beneath.searchParams.get("from") === page) return false;
  window.history.back();
  return true;
}
