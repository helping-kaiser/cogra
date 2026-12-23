import { Suspense } from "react";
import type { Metadata } from "next";

import { LegalView } from "../legal/legal-view";

export const metadata: Metadata = { title: "Impressum" };

export default function ImprintPage() {
  // The back arrow reads the door it came through (`?from=`).
  return (
    <Suspense>
      <LegalView page="imprint" />
    </Suspense>
  );
}
