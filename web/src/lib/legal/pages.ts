// THE LEGAL PAGES AS PLACES: which address is one of them, and how one opened
// from the other finds its way back (Terms.md, Privacy.md: "its back arrow
// returns to the text where the reader left it").
//
// The page beneath is asked of the Navigation API, as every link's return is
// (`lib/ui/link-return.ts` says why). Over nothing, or in a browser without the
// API, the arrow opens the page its address names, with that page's own origin.

export type LegalPage = "terms" | "privacy";

const PAGES: readonly LegalPage[] = ["terms", "privacy"];

const pageNamed = (name: string | null): LegalPage | null => PAGES.find((page) => page === name) ?? null;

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
  const page = pageNamed(url.pathname.replace(/^\//, "").replace(/\/$/, ""));
  return page === null ? null : { page, section: url.hash === "" ? null : url.hash.slice(1) };
}

/**
 * The address of a legal page opened from another. It names its opener, and the
 * opener's own origin for a return by address; an opener that was itself opened
 * from a legal page carries none, so an address never grows.
 */
export function legalHref(page: LegalPage, opener: LegalPage, search: string): string {
  const own = new URLSearchParams(search);
  const params = new URLSearchParams({ from: opener });
  if (pageNamed(own.get("from")) === null && own.size > 0) params.set("opener", own.toString());
  return `/${page}?${params}`;
}

/** The legal page an address says it was opened from, with where that page is; null for any other door. */
export function openerOf(params: { get(name: string): string | null }): { readonly page: LegalPage; readonly href: string } | null {
  const page = pageNamed(params.get("from"));
  if (page === null) return null;
  const own = params.get("opener");
  return { page, href: own === null || own === "" ? `/${page}` : `/${page}?${new URLSearchParams(own)}` };
}

/** Goes back to `opener` where it is the page directly beneath and answers true; else answers false. */
export function returnToOpener(opener: LegalPage): boolean {
  const navigation = window.navigation as Navigation | undefined;
  const index = navigation?.currentEntry?.index ?? 0;
  const url = index > 0 ? navigation?.entries()[index - 1]?.url : null;
  if (!url || new URL(url).pathname !== `/${opener}`) return false;
  window.history.back();
  return true;
}
