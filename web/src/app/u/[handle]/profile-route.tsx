"use client";

// A profile as its route opens it: the screen, with the thread its address names.

import { useNamedThread } from "@/app/comments/thread-over-list";

import { ProfileScreen } from "./profile-view";

export function ProfileRoute({ handle, from = null }: { handle: string | null; from?: string | null }) {
  return <ProfileScreen handle={handle} from={from} thread={useNamedThread()} />;
}
