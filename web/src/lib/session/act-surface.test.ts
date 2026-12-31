// WHOSE TOKEN A PRESS GOES OUT WITH (SignOutConfirm.md:77, :79): the presser's
// or none. The pages' and the band's own presses are proven over the real
// session chain in their suites; here each answer the session's settling can
// give, one by one.

import { describe, expect, it, vi } from "vitest";

import { answerLost, success, unauthenticated, type Outcome } from "@/lib/api/outcome";
import { FIRST, SECOND, signedInAsFirst, tokenOf } from "@/test/deletion-press";

import { pressAs } from "./act-surface";
import { createGuard } from "./guard";

type Session = { account: string | null; token: string | null };

/** `by`'s press over `session`, each settling of it changing it in turn. */
function press(by: string | null, session: Session, ...settlings: ((session: Session) => void)[]) {
  const prime = vi.fn(async () => settlings.shift()?.(session));
  const guard = { run: <T,>(block: () => Promise<T>) => block(), prime };
  const hearSwitch = vi.fn();
  const store = {
    activeAccountId: () => session.account,
    accessToken: () => session.token,
    dropEndedSession: () => {},
    hearSwitch,
  };
  const send = vi.fn(async (): Promise<Outcome<string>> => success("sent"));
  return { prime, send, hearSwitch, answer: () => pressAs(store, guard, by).run(send) };
}

const noAnswer = () => {};
const answersAs = (account: string) => (session: Session) => {
  session.account = account;
  session.token = tokenOf(account);
};
const throws = () => {
  throw new DOMException("no", "SecurityError");
};

describe("a press with no token in hand", () => {
  it("goes out as the presser once the second refresh answers", async () => {
    const { prime, send, answer } = press(FIRST, { account: FIRST, token: null }, noAnswer, answersAs(FIRST));
    expect(await answer()).toEqual(success("sent"));
    expect(send).toHaveBeenCalledTimes(1);
    expect(prime).toHaveBeenCalledTimes(2);
  });

  it("is not sent once the second refresh answers as another account", async () => {
    const { send, answer } = press(FIRST, { account: FIRST, token: null }, noAnswer, answersAs(SECOND));
    expect((await answer()).kind).toBe("failed");
    expect(send).not.toHaveBeenCalled();
  });

  it("is not sent where neither refresh answers, and reads as no answer", async () => {
    const { prime, send, answer } = press(FIRST, { account: FIRST, token: null });
    expect(answerLost(await answer())).toBe(true);
    expect(send).not.toHaveBeenCalled();
    // Once more, never a loop.
    expect(prime).toHaveBeenCalledTimes(2);
  });

  it("goes out as before where nobody is signed in, to be refused", async () => {
    const { prime, send, answer } = press(FIRST, { account: null, token: null });
    await answer();
    expect(send).toHaveBeenCalledTimes(1);
    expect(prime).toHaveBeenCalledTimes(1);
  });
});

describe("a press with a token in hand", () => {
  it.each([
    ["the presser's", tokenOf(FIRST)],
    ["one that does not say whose it is", "access-1"],
  ])("goes out with %s, settled once", async (_whose, token) => {
    const { prime, send, answer } = press(FIRST, { account: FIRST, token });
    await answer();
    expect(send).toHaveBeenCalledTimes(1);
    expect(prime).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the store back at the presser", FIRST],
    ["nobody stored", null],
  ])("is not sent with another account's, %s", async (_store, account) => {
    const { send, answer } = press(FIRST, { account, token: tokenOf(SECOND) });
    expect((await answer()).kind).toBe("failed");
    expect(send).not.toHaveBeenCalled();
  });

  it("is not sent though the tab hears the switch with it and could then send as the presser", async () => {
    const session: Session = { account: FIRST, token: tokenOf(SECOND) };
    const { send, prime, hearSwitch, answer } = press(FIRST, session);
    hearSwitch.mockImplementation(() => answersAs(FIRST)(session));
    expect((await answer()).kind).toBe("failed");
    expect(hearSwitch).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
    expect(prime).toHaveBeenCalledTimes(1);
  });
});

it.each([
  ["first", [throws]],
  ["second", [noAnswer, throws]],
] as const)("a %s refresh that throws is a press that did not go through", async (_which, settlings) => {
  const { send, answer } = press(FIRST, { account: FIRST, token: null }, ...settlings);
  expect((await answer()).kind).toBe("failed");
  expect(send).not.toHaveBeenCalled();
});

it("a replay whose refresh throws is a press that did not go through, never a rejection", async () => {
  const store = signedInAsFirst();
  const refresh = vi.fn(async (): Promise<boolean> => throws());
  const send = vi.fn(async (): Promise<Outcome<string>> => unauthenticated());
  const answer = pressAs(store, createGuard(store, { refresh }), FIRST).run(send);
  await expect(answer).resolves.toMatchObject({ kind: "failed", cause: { name: "SecurityError" } });
  expect(send).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(1);
});
