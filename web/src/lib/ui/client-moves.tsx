"use client";

// A MOVE FROM PAGE TO PAGE, HEARD IN EVERY BROWSER. Next.js names the pathname
// hook in a client component under the root layout as the way to listen for one
// (https://nextjs.org/docs/app/api-reference/functions/use-router#router-events).
// The address stands before a listener is called. A move that changes the query
// alone is not told.

import { usePathname } from "next/navigation";
import { useEffect } from "react";

const listeners = new Set<() => void>();

/** Calls `moved` after each move to another path; answers the stop. */
export function onClientMove(moved: () => void): () => void {
  listeners.add(moved);
  return () => {
    listeners.delete(moved);
  };
}

/** Mounted once, in the root layout beside the syncs. */
export function ClientMoves() {
  const pathname = usePathname();
  useEffect(() => {
    listeners.forEach((moved) => moved());
  }, [pathname]);
  return null;
}
