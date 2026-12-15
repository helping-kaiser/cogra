// WHERE A RESTORE BEGAN, carried on its URL (Restore.md:39, :43): the restored
// reader returns there, and the kept picks' review a restore opens leaves for
// there too (KeptPicksSeal.md:33, :63 "where the review was opened from").
// The origin rides `from`, as the review's own does (`kept-picks-route.tsx`), so
// a reload keeps it.
//
// The restore's ROUTE is written by each door itself, never here: the
// key-custody guard's census (`key-custody-gate.guard.test.ts`) holds every
// file that names a ceremony route, so this module carries only the query.

import { usePathname } from "next/navigation";

/** Where a restore with no known origin returns: the reader's home. */
export const RESTORE_HOME = "/";

/**
 * The origin a restore returns to, kept to this app's own paths: a value that
 * is not a same-origin path (`//evil`, `https://…`) is never followed.
 */
export function restoreOrigin(raw: string | null | undefined): string {
  if (raw === null || raw === undefined) return RESTORE_HOME;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return RESTORE_HOME;
  return raw;
}

/** The query a door appends to the restore's route: the restore began at `from`. */
export function restoreQuery(from: string): string {
  return `?from=${encodeURIComponent(restoreOrigin(from))}`;
}

/**
 * For a door on a surface that stands on many routes (the pad's key-absent
 * notice): the restore begins on the page the reader stands on. Outside the app
 * router (`usePathname` is null) the restore keeps no origin and returns home.
 */
export function useRestoreQuery(): string {
  const here = usePathname();
  return here === null ? "" : restoreQuery(here);
}
