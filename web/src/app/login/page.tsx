import type { Metadata } from "next";
import { Suspense } from "react";

import { LoginForm } from "./login-form";
import { LoginFromQuery } from "./login-from-query";

export const metadata: Metadata = { title: "Sign in — CoGra" };

// A STATIC ROUTE: nothing here reads the request, so the page is prerendered and
// a prefetch holds it whole (`login-from-query.tsx`). The prerendered frame is
// the plain sign-in; the query's reading — the join layer — is the client's.
export default function LoginPage() {
  return (
    <Suspense fallback={<LoginForm joinLayer={null} />}>
      <LoginFromQuery />
    </Suspense>
  );
}
