"use client";

// WHO SEES WHAT AT THE WEB'S ROOT (Landing.md): signed in, the app, which
// opens on the feed; signed out in a browser, the landing; signed out in the
// web app opened from the home screen, the sign-in screen. Until the session
// has been read an empty frame stands, so a reader who turns out signed in
// never sees the landing first.

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { useInstalledApp } from "@/lib/session/installed-app";
import { useAuthPhase } from "@/lib/session/provider";

export function RootView({ landing }: { landing: ReactNode }) {
  const phase = useAuthPhase();
  const installed = useInstalledApp();
  const router = useRouter();
  const away = phase === "signedIn" ? "/feed" : phase === "signedOut" && installed === true ? "/login" : null;
  useEffect(() => {
    if (away !== null) router.replace(away);
  }, [away, router]);
  if (phase === "signedOut" && installed === false) return landing;
  return <main aria-busy="true" className="flex flex-1 flex-col" />;
}
