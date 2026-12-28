"use client";

// A FACT A PAGE READ BELONGS TO THE ACCOUNT IT WAS READ FOR. Another tab may
// change the account under a page that stays up: what the server and this
// device said of the first is then nothing the second may be shown, nor
// anything its press may decide on. So each fact is kept with its account,
// reads as not known under any other, and is asked for again at the change.

import { useCallback, useEffect, useEffectEvent, useState } from "react";

import { useActiveAccountId, useTokenStore } from "@/lib/session/provider";

/**
 * One fact of the active account: null until its own answer, or while `read`
 * had none to give. `read` is stable and settles on every fault. `landed` hears
 * each answer. The second value changes the fact, where it is still that
 * account's.
 */
export function useOwnFact<T>(
  read: () => Promise<T | null>,
  landed?: (account: string, value: T | null) => void,
): [T | null, (account: string | null, change: (value: T) => T) => void] {
  const tokens = useTokenStore();
  const account = useActiveAccountId();
  const [fact, setFact] = useState<{ readonly account: string; readonly value: T } | null>(null);
  const onLanded = useEffectEvent((by: string, value: T | null) => landed?.(by, value));

  useEffect(() => {
    // The store can name another account before this tab hears of it. What is
    // asked then is that one's, and the change it hears next asks again.
    const own = () => tokens.activeAccountId() === account;
    if (account === null || !own()) return;
    let live = true;
    void read().then((value) => {
      if (!live || !own()) return;
      if (value !== null) setFact({ account, value });
      onLanded(account, value);
    });
    return () => {
      live = false;
    };
  }, [account, read, tokens]);

  const change = useCallback((by: string | null, next: (value: T) => T) => {
    setFact((current) =>
      current === null || current.account !== by ? current : { account: current.account, value: next(current.value) },
    );
  }, []);

  return [fact !== null && fact.account === account ? fact.value : null, change];
}
