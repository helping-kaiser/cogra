"use client";

// The tag's page with the thread its address names, on the way back to it over
// this list (`thread-over-list.ts`), read from the live address: the list cleans
// it once the thread stands.

import { useNamedThread } from "@/app/comments/thread-over-list";

import { TopicView } from "./topic-view";

export function TopicRoute({ name, from }: { name: string; from: string | null }) {
  return <TopicView name={name} from={from} thread={useNamedThread()} />;
}
