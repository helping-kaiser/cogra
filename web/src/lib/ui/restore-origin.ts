// WHERE A RESTORE BEGAN, carried on its URL (Restore.md:39, :43): the restored
// reader returns there, and the kept picks' review a restore opens leaves for
// there too (KeptPicksSeal.md:33, :55, :61 "where the review was opened from").
// The origin rides `from`, as the review's own does (`kept-picks-route.tsx`), so
// a reload keeps it. A plain module: the server page reads it while it renders.

/** The restore's route. */
export const RESTORE_PATH = "/restore";

/** Where a restore with no known origin returns: the reader's home. */
export const RESTORE_HOME = "/";

/**
 * The origin a restore returns to, kept to this app's own paths: a value that
 * is not a same-origin path (`//evil`, `https://…`) is never followed, and the
 * restore never returns to itself.
 */
export function restoreOrigin(raw: string | null | undefined): string {
  if (raw === null || raw === undefined) return RESTORE_HOME;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return RESTORE_HOME;
  if (raw === RESTORE_PATH || raw.startsWith(`${RESTORE_PATH}?`)) return RESTORE_HOME;
  return raw;
}

/** The restore's address, begun at `from`. */
export function restoreHref(from: string): string {
  return `${RESTORE_PATH}?from=${encodeURIComponent(restoreOrigin(from))}`;
}
