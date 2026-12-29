// @vitest-environment node
// What `holdOwnLock` hands the engine and what it makes of the answer
// (SignOutConfirm.md:39-43). The engine itself, with another tab signing in at
// each step, is `own-account.test.tsx`'s.

import type { ApolloClient } from "@apollo/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { success } from "@/lib/api/outcome";
import { fetchKeyBackedUp } from "@/lib/api/settings-api";
import type { HoldAnswer } from "@/lib/identity/device-lock";
import { pressAs } from "@/lib/session/act-surface";
import { holdOwnLock } from "./own-lock";

vi.mock("@/lib/api/settings-api", () => ({ fetchKeyBackedUp: vi.fn() }));

const A = "acct-a";
const B = "acct-b";
const HELD: HoldAnswer = { kind: "held" };
const REFUSED: HoldAnswer = { kind: "notHeld", fault: "refused" };

let active: string | null;
let token: string | null;
/** What the session's settling does to the tab. */
let settling: () => void;

function ask(...answers: HoldAnswer[]) {
  const hold = vi.fn<(account: string, token?: string) => Promise<HoldAnswer>>(async () => answers.shift() ?? REFUSED);
  const guard = { run: <T,>(send: () => Promise<T>) => send(), prime: async () => {} };
  // The session `press.run` settles: a live token of the presser's in hand.
  const session = {
    activeAccountId: () => active,
    accessToken: () => `e30.${Buffer.from(JSON.stringify({ sub: A })).toString("base64url")}.x`,
    accessReceivedAt: () => null,
    hearSwitch: () => {},
    dropEndedSession: () => {},
  } as Parameters<typeof pressAs>[0];
  const press = pressAs(session, guard, A);
  const answer = holdOwnLock(press, {
    lock: { hold },
    client: {} as ApolloClient,
    guard,
    tokens: { accessToken: () => token },
  });
  return { hold, answer };
}

beforeEach(() => {
  active = A;
  token = "first";
  settling = () => {};
  vi.mocked(fetchKeyBackedUp).mockReset();
  vi.mocked(fetchKeyBackedUp).mockImplementation(async () => {
    settling();
    return success(false);
  });
});

describe("the presser's own hold", () => {
  it("asks once with the presser's token", async () => {
    const { hold, answer } = ask(HELD);
    expect(await answer).toEqual(HELD);
    expect(hold.mock.calls).toEqual([[A, "first"]]);
    expect(fetchKeyBackedUp).not.toHaveBeenCalled();
  });

  it("names nobody without a token, and never leaves it to the tab's session", async () => {
    token = null;
    const { hold, answer } = ask(REFUSED);
    expect(await answer).toEqual(REFUSED);
    expect(hold.mock.calls).toEqual([[A, ""]]);
  });

  it("asks nothing with a token that names another account", async () => {
    token = `e30.${Buffer.from(JSON.stringify({ sub: B })).toString("base64url")}.x`;
    const { hold, answer } = ask(HELD);
    expect(await answer).toEqual({ kind: "lost" });
    expect(hold).not.toHaveBeenCalled();
  });

  it("asks once more after a refusal, with the token that replaced the refused one, and no third time", async () => {
    settling = () => {
      token = "second";
    };
    const { hold, answer } = ask(REFUSED, REFUSED, HELD);
    expect(await answer).toEqual(REFUSED);
    expect(hold.mock.calls).toEqual([
      [A, "first"],
      [A, "second"],
    ]);
  });

  it("leaves a refusal standing where the token was good", async () => {
    const { hold, answer } = ask(REFUSED, HELD);
    expect(await answer).toEqual(REFUSED);
    expect(hold).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the server's limit", { kind: "notHeld", fault: "limited" }],
    ["no answer", { kind: "notHeld", fault: "noAnswer" }],
  ] as const)("asks once at %s", async (_name, fault) => {
    const { hold, answer } = ask(fault);
    expect(await answer).toEqual(fault);
    expect(hold).toHaveBeenCalledTimes(1);
    expect(fetchKeyBackedUp).not.toHaveBeenCalled();
  });

  it("is lost where another account signs in while the session settles", async () => {
    settling = () => {
      active = B;
      token = "second";
    };
    const { hold, answer } = ask(REFUSED, HELD);
    expect(await answer).toEqual({ kind: "lost" });
    expect(hold).toHaveBeenCalledTimes(1);
  });
});
