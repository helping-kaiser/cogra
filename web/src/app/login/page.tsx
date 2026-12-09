import type { Metadata } from "next";
import { Suspense } from "react";

import { LoginFromQuery } from "./login-from-query";

export const metadata: Metadata = { title: "Sign in — CoGra" };

/**
 * THE FRAME BEFORE THE QUERY IS READ IS EMPTY (jakob 2026-12-09, RULINGS.md "a
 * post's own page is a seeing…", point 2): a cold open of the join link never
 * paints the plain sign-in before the join layer. Nothing of the two is shared
 * whole — the back arrow's way differs, and the lead reads the device's own
 * sign-out mark — so the frame holds only the task page's own column, at the
 * page's ground, and nothing moves when the form stands in it.
 */
function EmptyFrame() {
  return <main aria-busy="true" className="mx-auto flex w-full max-w-2xl flex-1 flex-col" />;
}

// A STATIC ROUTE: nothing here reads the request, so the page is prerendered and
// a prefetch holds it whole (`login-from-query.tsx`). The query's reading — the
// join layer or the plain sign-in — is the client's; a client navigation reads
// it at once, so the empty frame shows only on a cold open.
export default function LoginPage() {
  return (
    <Suspense fallback={<EmptyFrame />}>
      <LoginFromQuery />
    </Suspense>
  );
}
