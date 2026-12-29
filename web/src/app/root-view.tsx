"use client";

// WHO SEES WHAT AT THE WEB'S ROOT (Landing.md): signed in, the app, which
// opens on the feed; signed out in a browser, the landing; signed out in the
// web app opened from the home screen, the sign-in screen. Until the session
// has been read an empty frame stands, so a reader who turns out signed in
// never sees the landing first.
//
// THE EMPTY FRAME IS LEFT, WHATEVER BECOMES OF THE FIRST REQUEST: a late
// navigation to `/` itself (a restore's return, a key ceremony's end) would
// discard it and leave the frame standing (`go-until-gone.ts`).

import type { ReactNode } from "react";

import { useGoUntilGone } from "@/lib/session/go-until-gone";
import { useInstalledApp } from "@/lib/session/installed-app";
import { useAuthPhase } from "@/lib/session/provider";

export function RootView({ landing }: { landing: ReactNode }) {
  const phase = useAuthPhase();
  const installed = useInstalledApp();
  const away = phase === "signedIn" ? "/feed" : phase === "signedOut" && installed === true ? "/login" : null;
  useGoUntilGone(away);
  if (phase === "signedOut" && installed === false) return landing;
  return <main aria-busy="true" className="flex flex-1 flex-col" />;
}
