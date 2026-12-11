import type { Metadata } from "next";

import { DidntSignView } from "./didnt-sign-view";

export const metadata: Metadata = { title: "Didn't sign — CoGra" };

export default function DidntSignPage() {
  return <DidntSignView />;
}
