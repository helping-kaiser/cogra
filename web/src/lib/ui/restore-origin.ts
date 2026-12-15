// WHERE A RESTORE BEGAN, carried on its URL (Restore.md:39, :43): the restored
// reader returns there, and the kept picks' review a restore opens leaves for
// there too (KeptPicksSeal.md:33, :55, :61 "where the review was opened from").
// The origin rides `from`, as the review's own does (`kept-picks-route.tsx`), so
// a reload keeps it.

import { usePathname } from "next/navigation";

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

/**
 * A door on a surface that stands on many routes (the pad's key-absent notice):
 * the restore begins on the page the reader stands on. Outside the app router
 * (`usePathname` is null) the restore keeps no origin and returns home.
 */
export function useRestoreHref(): string {
  const here = usePathname();
  return here === null ? RESTORE_PATH : restoreHref(here);
}
