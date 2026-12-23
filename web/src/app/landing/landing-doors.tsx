"use client";

// The landing's three doors, after `About CoGra` in the same foot
// (Landing.md:63-65): the one part of the foot that runs in the browser, for
// Back to find the page where the reader left it.

import { useLeftScreen } from "@/lib/legal/left-screen";
import type { DataNode } from "@/lib/ui/data-node";
import { LegalDoors } from "@/lib/ui2/legal-doors";

export function LandingDoors({ node }: { node: DataNode }) {
  const { leave } = useLeftScreen<null>("landing");
  return <LegalDoors node={node} place="landing" onLeave={() => leave(null)} />;
}
