import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { failed, refused, success, unauthenticated, type Outcome } from "@/lib/api/outcome";
import { accessTokenExpiringIn } from "@/test/access-token";
import { createGuard } from "./guard";
import { createTokenStore } from "./token-store";
import type { Refresher } from "./refresher";

beforeEach(() => {
  window.localStorage.clear();
});

function refresherReturning(result: boolean) {
  const refresh = vi.fn<Refresher["refresh"]>().mockResolvedValue(result);
  return { refresher: { refresh }, refresh };
}

describe("auth guard", () => {
  it("passes success through without refreshing", async () => {
    const store = createTokenStore();
    const { refresher, refresh } = refresherReturning(true);
    const guard = createGuard(store, refresher);
    const outcome = await guard.run(async () => success("v"));
    expect(outcome).toEqual(success("v"));
    expect(refresh).not.toHaveBeenCalled();
  });

  it("passes other refusals through", async () => {
    const store = createTokenStore();
    const { refresher, refresh } = refresherReturning(true);
    const guard = createGuard(store, refresher);
    const refusal = refused([{ code: "FORBIDDEN", message: "not yours", field: null }]);
    expect(await guard.run(async () => refusal)).toBe(refusal);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("never treats a RATE_LIMITED refusal like UNAUTHENTICATED — no refresh, no replay", async () => {
    const store = createTokenStore();
    const { refresher, refresh } = refresherReturning(true);
    const guard = createGuard(store, refresher);
    const refusal = refused([{ code: "RATE_LIMITED", message: "backoff", field: null }]);
    const block = vi.fn<() => Promise<Outcome<string>>>().mockResolvedValue(refusal);
    expect(await guard.run(block)).toBe(refusal);
    expect(block).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("never refreshes on a transport failure", async () => {
    const store = createTokenStore();
    const { refresher, refresh } = refresherReturning(true);
    const guard = createGuard(store, refresher);
    const failure = failed(new Error("offline"));
    expect(await guard.run(async () => failure)).toBe(failure);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("refreshes once and replays once on UNAUTHENTICATED", async () => {
    const store = createTokenStore();
    const { refresher, refresh } = refresherReturning(true);
    const guard = createGuard(store, refresher);
    const block = vi
      .fn<() => Promise<Outcome<string>>>()
      .mockResolvedValueOnce(unauthenticated())
      .mockResolvedValueOnce(success("replayed"));
    expect(await guard.run(block)).toEqual(success("replayed"));
    expect(block).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("surfaces the original refusal when the refresh fails", async () => {
    const store = createTokenStore();
    const { refresher } = refresherReturning(false);
    const guard = createGuard(store, refresher);
    const block = vi.fn<() => Promise<Outcome<string>>>().mockResolvedValue(unauthenticated());
    const outcome = await guard.run(block);
    expect(outcome.kind).toBe("refused");
    expect(block).toHaveBeenCalledTimes(1);
  });

  it("gives up after a still-unauthenticated replay — never a loop", async () => {
    const store = createTokenStore();
    const { refresher, refresh } = refresherReturning(true);
    const guard = createGuard(store, refresher);
    const block = vi.fn<() => Promise<Outcome<string>>>().mockResolvedValue(unauthenticated());
    const outcome = await guard.run(block);
    expect(outcome.kind).toBe("refused");
    expect(block).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("hands the refresher the access token from before the first call", async () => {
    const store = createTokenStore();
    store.save({ accessToken: "before", refreshToken: "r", accountId: "acct-1" });
    const { refresher, refresh } = refresherReturning(false);
    const guard = createGuard(store, refresher);
    await guard.run(async () => {
      store.save({ accessToken: "after", refreshToken: "r2", accountId: "acct-1" });
      return unauthenticated();
    });
    expect(refresh).toHaveBeenCalledWith("before");
  });
});

// F3-2: `run` learns the token was missing from the SERVER'S ANSWER, which
// arrives only after the whole body has been transferred — so a video went up
// once to be refused and once to land. `prime` is what stops the send that was
// known to be wasted before it was made.
describe("priming a token before a body goes up", () => {
  it("refreshes when this tab holds no access token", async () => {
    const store = createTokenStore();
    const { refresher, refresh } = refresherReturning(true);
    const guard = createGuard(store, refresher);

    await guard.prime();

    expect(refresh).toHaveBeenCalledTimes(1);
    // Null, not a stale value: there is nothing to compare against, and the
    // refresher's "someone else already rotated it" shortcut must not fire.
    expect(refresh).toHaveBeenCalledWith(null);
  });

  it("does nothing when a token is already in hand", async () => {
    const store = createTokenStore();
    store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" });
    const { refresher, refresh } = refresherReturning(true);
    const guard = createGuard(store, refresher);

    await guard.prime();

    expect(refresh).not.toHaveBeenCalled();
  });

  // Ten pictures start at once. Rotating the pair ten times would spend nine
  // refresh tokens for nothing — and reuse of a rotated token is exactly what
  // a session's replay detection treats as theft.
  it("refreshes once for however many uploads start together", async () => {
    const store = createTokenStore();
    const { refresher, refresh } = refresherReturning(true);
    const guard = createGuard(store, refresher);

    await Promise.all([guard.prime(), guard.prime(), guard.prime()]);

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  // A signed-out tab has no refresh token either. The call still goes out and
  // is still refused — priming removes a wasted send, never a refusal.
  it("gives up quietly when there is nothing to refresh with", async () => {
    const store = createTokenStore();
    const { refresher } = refresherReturning(false);
    const guard = createGuard(store, refresher);

    await expect(guard.prime()).resolves.toBeUndefined();
  });

  // The chain primes for EVERY request now, the replay inside `run` included.
  // A prime that rotated behind a refresh already under way would spend a
  // second refresh token on the same refusal — so it stands down for a token
  // that does not itself say it has expired, and lets `run` own the refusal.
  it("stands down while a run is already handling the expiry", async () => {
    const store = createTokenStore();
    store.save({ accessToken: "stale", refreshToken: "r", accountId: "acct-1" });
    const { refresher, refresh } = refresherReturning(true);
    const guard = createGuard(store, refresher);
    const block = vi
      .fn<() => Promise<Outcome<string>>>()
      .mockResolvedValueOnce(unauthenticated())
      .mockResolvedValueOnce(success("replayed"));

    const outcome = await guard.run(async () => {
      await guard.prime();
      return block();
    });

    expect(outcome).toEqual(success("replayed"));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("primes again on a later upload once the first attempt is done", async () => {
    const store = createTokenStore();
    const { refresher, refresh } = refresherReturning(false);
    const guard = createGuard(store, refresher);

    await guard.prime();
    await guard.prime();

    // The single-flight latch is for callers that overlap, not a once-ever
    // gate: a tab still holding no token must try again rather than give up
    // and send anonymous for the rest of its life.
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  // The part route answers a bare 401, with no `Outcome` for `run` to read, so
  // the uploader asks for the rotation by name — through the same refresher.
  it("hands a caller's refresh to the refresher, with the refused token", async () => {
    const store = createTokenStore();
    const { refresher, refresh } = refresherReturning(true);
    const guard = createGuard(store, refresher);

    await expect(guard.refresh("stale")).resolves.toBe(true);
    expect(refresh).toHaveBeenCalledExactlyOnceWith("stale");
  });
});

// auth.md "Access token": fifteen minutes, and a request that carries one past
// them is refused. The token says so itself, so the gate asks it first, 30
// seconds early as the phone does (`Auth.kt`, CLOCK_SKEW_SECONDS).
describe("a token in hand that its own claim calls expired", () => {
  /** A refresher over a real store: it saves `next`, or ends the session, or fails. */
  function tabHolding(accessToken: string, answer: "rotates" | "ends" | "fails" = "rotates") {
    const store = createTokenStore();
    store.save({ accessToken, refreshToken: "r", accountId: "acct-1" });
    const refresh = vi.fn<Refresher["refresh"]>(async () => {
      await Promise.resolve();
      if (answer === "rotates") {
        store.save({ accessToken: accessTokenExpiringIn(900), refreshToken: "r2", accountId: "acct-1" });
      }
      if (answer === "ends") store.clear();
      return answer === "rotates";
    });
    return { store, refresh, guard: createGuard(store, { refresh }) };
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T12:00:00Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is refreshed ahead of the request, named to the refresher as the stale one", async () => {
    const dead = accessTokenExpiringIn(-60);
    const { guard, refresh, store } = tabHolding(dead);
    await guard.prime();
    // The name is what lets the refresher see that a neighbour already
    // rotated; null would rotate the pair again.
    expect(refresh).toHaveBeenCalledExactlyOnceWith(dead);
    expect(store.accessToken()).not.toBe(dead);
  });

  it("is refreshed once for however many callers arrive together", async () => {
    const { guard, refresh } = tabHolding(accessTokenExpiringIn(-60));
    await Promise.all(Array.from({ length: 10 }, () => guard.prime()));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("goes as it is 31 seconds from its end, and is refreshed first from 30 on", async () => {
    const early = tabHolding(accessTokenExpiringIn(31));
    await early.guard.prime();
    expect(early.refresh).not.toHaveBeenCalled();

    for (const seconds of [30, 29]) {
      const late = tabHolding(accessTokenExpiringIn(seconds));
      await late.guard.prime();
      expect(late.refresh).toHaveBeenCalledTimes(1);
    }
  });

  it("is sent as it is when its expiry cannot be read", async () => {
    const unreadable = [
      "opaque",
      "one.two",
      "head.!!!.sig",
      `head.${Buffer.from("not json").toString("base64url")}.sig`,
      `head.${Buffer.from("null").toString("base64url")}.sig`,
      accessTokenExpiringIn(0, { exp: undefined }),
      accessTokenExpiringIn(0, { exp: "soon" }),
    ];
    for (const token of unreadable) {
      const { guard, refresh } = tabHolding(token);
      await guard.prime();
      expect(refresh, token).not.toHaveBeenCalled();
    }
  });

  it("reads a claim set whose bytes need the URL alphabet and no padding", async () => {
    // Characters that put `-` and `_` into the encoded claims.
    const token = accessTokenExpiringIn(-60, { note: "???>>>~~~ÿÿ" });
    expect(token.split(".")[1]).toMatch(/[-_]/);
    const { guard, refresh } = tabHolding(token);
    await guard.prime();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("resolves when the refresh ended the session: settled is not signed in", async () => {
    const { guard, store } = tabHolding(accessTokenExpiringIn(-60), "ends");
    await expect(guard.prime()).resolves.toBeUndefined();
    expect(store.accessToken()).toBeNull();
  });

  it("resolves when the refresh got no answer, the session standing", async () => {
    const dead = accessTokenExpiringIn(-60);
    const { guard, store } = tabHolding(dead, "fails");
    await expect(guard.prime()).resolves.toBeUndefined();
    expect(store.accessToken()).toBe(dead);
  });
});

// Another tab switched accounts while this tab's refresh was out: the dead
// token is dropped, and what stands is the other account's session.
describe("an account switched elsewhere while the dead token's refresh is out", () => {
  function switching() {
    const store = createTokenStore();
    const dead = accessTokenExpiringIn(-60);
    store.save({ accessToken: dead, refreshToken: "r", accountId: "acct-1" });
    const refresh = vi.fn<Refresher["refresh"]>(async (stale) => {
      if (stale === dead) {
        window.localStorage.setItem("cogra.activeAccount", "acct-2");
        window.dispatchEvent(
          new StorageEvent("storage", { key: "cogra.activeAccount", oldValue: "acct-1", newValue: "acct-2" }),
        );
        await new Promise((resolve) => setTimeout(resolve, 5));
        return false;
      }
      store.save({ accessToken: "second", refreshToken: "r2", accountId: "acct-2" });
      return true;
    });
    return { store, refresh, dead, guard: createGuard(store, { refresh }) };
  }

  it("refuses the request the old account made", async () => {
    const { refresh, dead, guard } = switching();
    await expect(guard.ready()).rejects.toThrow("was replaced");
    expect(refresh.mock.calls).toEqual([[dead]]);
  });

  it("still settles for a caller that has nothing to send yet", async () => {
    const { guard } = switching();
    await expect(guard.prime()).resolves.toBeUndefined();
  });

  it("asks for the new session's refresh rather than joining the old one's", async () => {
    const { store, refresh, dead, guard } = switching();
    const first = guard.prime();
    // The switch has reached this tab, and the first refresh is still out.
    expect(store.accessToken()).toBeNull();
    await guard.prime();
    expect(store.accessToken()).toBe("second");
    await first;
    expect(refresh.mock.calls).toEqual([[dead], [null]]);
  });
});

describe("a read replayed as the visitor the tab became", () => {
  /** A tab whose refresh ends its session, or fails and leaves it standing. */
  function tab(ends: boolean) {
    const store = createTokenStore();
    store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" });
    const refresh = vi.fn<Refresher["refresh"]>(async () => {
      if (ends) store.clear();
      return false;
    });
    return { store, refresh, guard: createGuard(store, { refresh }) };
  }
  const refusedThen = (then: Outcome<string>) =>
    vi.fn<() => Promise<Outcome<string>>>().mockResolvedValueOnce(unauthenticated()).mockResolvedValue(then);

  it("shows the visitor's page once the session has ended", async () => {
    const { guard } = tab(true);
    const block = refusedThen(success("the visitor's page"));
    expect(await guard.run(block, { publicRead: true })).toEqual(success("the visitor's page"));
    expect(block).toHaveBeenCalledTimes(2);
  });

  it("answers its refusal where the visitor is refused too, asked twice and never a third time", async () => {
    const { guard, refresh } = tab(true);
    const block = refusedThen(unauthenticated());
    expect((await guard.run(block, { publicRead: true })).kind).toBe("refused");
    expect(block).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("is not replayed while the session stands, its token in hand or not", async () => {
    const held = tab(false);
    const block = refusedThen(success("the visitor's page"));
    expect((await held.guard.run(block, { publicRead: true })).kind).toBe("refused");
    expect(block).toHaveBeenCalledTimes(1);

    // Another tab switched accounts: this tab's token is dropped, the session is not.
    const store = createTokenStore();
    store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" });
    const switched = createGuard(store, {
      refresh: async () => {
        window.dispatchEvent(
          new StorageEvent("storage", { key: "cogra.activeAccount", oldValue: "acct-1", newValue: "acct-2" }),
        );
        return false;
      },
    });
    const again = refusedThen(success("the visitor's page"));
    expect((await switched.run(again, { publicRead: true })).kind).toBe("refused");
    expect(store.accessToken()).toBeNull();
    expect(again).toHaveBeenCalledTimes(1);
  });

  it("is not replayed for a visitor, who was asked as one already", async () => {
    const guard = createGuard(createTokenStore(), { refresh: async () => false });
    const block = refusedThen(success("no other answer to have"));
    expect((await guard.run(block, { publicRead: true })).kind).toBe("refused");
    expect(block).toHaveBeenCalledTimes(1);
  });

  it("never replays a call that did not say it is a public read: a write goes out once", async () => {
    const { guard } = tab(true);
    const write = refusedThen(success("written as nobody"));
    expect((await guard.run(write)).kind).toBe("refused");
    expect(write).toHaveBeenCalledTimes(1);
  });
});
