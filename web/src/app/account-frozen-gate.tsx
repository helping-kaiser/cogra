"use client";

// THE GATE IN FRONT OF THE SHELL. Signed in to a frozen account, the frozen
// screen stands in place of the whole shell on every route (AccountFrozen.md,
// AccountFrozenHold.md: it "opens alone AND NEVER the feed, a bottom bar, a
// tab or a header stands"). The address stays, so the end of a freeze opens
// the app where it was. It wraps the shell from outside, below the providers:
// a write already signing, a pick kept or a row on `Didn't sign` lives above
// it and goes on.
//
// A SESSION THAT ENDS ON THE FROZEN SCREEN LANDS ON THE SIGN-IN. The member
// routes go there by themselves (`(app)/layout.tsx`); a public route would
// show its guest page instead, so the gate holds the page blank until the
// sign-in is reached. A deletion that ran takes its own way out.
//
// A TAB WHOSE ACCOUNT CHANGED ELSEWHERE LEAVES FROM HERE TOO, for every page at
// once: while it goes where app-open lands, nothing of the page it held stands
// (`session/tab-follows-account.ts`). The pages under it take the account they
// stand for from here (`useTabOpener`).

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { useLeavingDeleted } from "@/lib/deletion/deletion-status";
import { useAccountFreeze } from "@/lib/session/account-freeze";
import { useAuthPhase } from "@/lib/session/provider";
import { SIGN_IN_ROUTE } from "@/lib/session/sign-in-ready";
import { TabLanding, TabOpenerContext, useTabFollowsAccount } from "@/lib/session/tab-follows-account";

import { AccountFrozen, type AccountFrozenStores } from "./account-frozen";

export function AccountFrozenGate({
  children,
  ...stores
}: AccountFrozenStores & { children: ReactNode }) {
  const { opener, landing } = useTabFollowsAccount();
  const phase = useAuthPhase();
  const freeze = useAccountFreeze();
  const leavingDeleted = useLeavingDeleted();
  const pathname = usePathname();
  const router = useRouter();

  const frozen = phase === "signedIn" && freeze !== null;
  // Whether the frozen screen was the last thing to stand, adjusted during
  // render (React's "adjusting state when a prop changes") so that no guest
  // page is drawn in between.
  const [stood, setStood] = useState(false);
  const leaving = stood && phase === "signedOut" && !leavingDeleted && pathname !== SIGN_IN_ROUTE;
  const next = frozen || leaving;
  if (stood !== next) setStood(next);

  useEffect(() => {
    if (leaving) router.replace(SIGN_IN_ROUTE);
  }, [leaving, router]);

  if (landing !== null) return <TabLanding presses={landing.presses} />;
  if (frozen) return <AccountFrozen freeze={freeze} {...stores} />;
  if (leaving) return null;
  return <TabOpenerContext value={opener}>{children}</TabOpenerContext>;
}
