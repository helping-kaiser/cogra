import type { Metadata } from "next";

import { YourTopicsGate } from "./your-topics-gate";

export const metadata: Metadata = { title: "Your tags — CoGra" };

// Your tags, a subpage of Explore (design readme, the topic round: "a
// subpage off Explore, not a section in it"), so it lives under its route.
// Explore's door is the one way in, so the page reads no origin (YourTopics.md).
export default function YourTopicsPage() {
  return <YourTopicsGate />;
}
