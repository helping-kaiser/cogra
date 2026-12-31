// An upload belongs to the account it was made for, whatever another tab does
// while it is out: neither of its requests leaves as another account, and what
// it clears once it landed is its own account's (web.md "Key custody", auth.md
// "Multi-account device custody").
//
// The manager is built as a caller that pins nothing builds it: the app's own
// custody store, which follows the active account, and the session's guard.

import { ApolloClient, InMemoryCache } from "@apollo/client";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { randomBytes, toBase64 } from "@/lib/crypto/bytes";
import { accountOf } from "@/lib/session/access-expiry";
import { createGuardedClient, guardOf } from "@/lib/session/browser-guard";
import type { AuthGuard } from "@/lib/session/guard";
import { tokenStore } from "@/lib/session/token-store";
import { accessTokenLasting } from "@/test/access-token";
import { signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { gqlLink, startMswServer } from "@/test/msw";
import { createBackupManager, type PreparedBackup } from "./backup";
import { createIdentityStore, identityStore } from "./store";

let run = 0;
let A: string;
let B: string;

/** The two requests, each by the account whose token it carried. */
let requests: string[];
/** What the answer to each waits for. */
let challenging: () => Promise<void>;
let uploading: () => Promise<void>;
let refreshing: () => Promise<void>;
let challengeRefused: boolean;
let uploadLost: boolean;

function received(what: string, request: Request) {
  const token = request.headers.get("authorization")?.replace("Bearer ", "");
  requests.push(`${what} as ${token === undefined ? "nobody" : accountOf(token)}`);
}

const sessionOf = (account: string) => ({
  accessToken: accessTokenLasting(900, { sub: account }),
  refreshToken: `refresh-${account}`,
  accountId: account,
});

startMswServer(
  gqlLink.mutation("CreateKeyBackupChallenge", async ({ request }) => {
    received("challenge", request);
    await challenging();
    return HttpResponse.json({
      data: {
        createKeyBackupChallenge: {
          __typename: "KeyBackupChallengePayload",
          challenge: challengeRefused ? null : toBase64(new Uint8Array(32).fill(7)),
          userErrors: challengeRefused
            ? [{ __typename: "UserError", message: "no", code: "FORBIDDEN", field: null }]
            : [],
        },
      },
    });
  }),
  gqlLink.mutation("UploadKeyBackup", async ({ request }) => {
    received("upload", request);
    await uploading();
    if (uploadLost) return HttpResponse.error();
    return HttpResponse.json({
      data: { uploadKeyBackup: { __typename: "UploadKeyBackupPayload", ok: true, userErrors: [] } },
    });
  }),
  // The session refreshed is the one whose token is sent.
  gqlLink.mutation("RefreshSession", async ({ variables }) => {
    const id = String((variables.input as { refreshToken: string }).refreshToken).replace(/^refresh-/, "");
    await refreshing();
    const { accessToken, refreshToken } = sessionOf(id);
    return HttpResponse.json({
      data: {
        refreshSession: {
          __typename: "AuthPayload",
          auth: { __typename: "AuthSession", accessToken, refreshToken, user: { __typename: "User", id } },
          userErrors: [],
        },
      },
    });
  }),
);

const custodyFor = (account: string) => createIdentityStore({ activeAccountId: () => account });

/** What each account keeps here: its raw seed, and a sealed backup parked beside it. */
async function bothKept() {
  const kept = async (account: string) => {
    const { seed, backupBlob } = await custodyFor(account).custodyOf(account);
    return { seed: seed !== null, parked: backupBlob !== null };
  };
  return { a: await kept(A), b: await kept(B) };
}
const ALL = { seed: true, parked: true };
const CLEARED = { seed: false, parked: false };

/** An answer held until it is released. */
function held() {
  let release: () => void = () => {};
  const answer = new Promise<void>((resolve) => (release = resolve));
  return { answer, release };
}

const asGiven = (guard: AuthGuard): AuthGuard => guard;

/** A's code, made and on screen; `through` may put a step of its own before the guard's. */
async function prepared(through: (guard: AuthGuard) => AuthGuard = asGiven): Promise<PreparedBackup> {
  const client = createGuardedClient(
    tokenStore,
    "http://localhost/graphql",
    (link) => new ApolloClient({ cache: new InMemoryCache(), link }),
  );
  const made = await createBackupManager({ client, guard: through(guardOf(client)), store: identityStore }).enable();
  if (made.kind !== "prepared") throw new Error(`the code was not made: ${made.kind}`);
  return made.backup;
}

// The database outlives a test, so each test has accounts of its own.
beforeEach(async () => {
  run += 1;
  A = `acct-a${run}`;
  B = `acct-b${run}`;
  requests = [];
  challenging = uploading = refreshing = () => Promise.resolve();
  challengeRefused = uploadLost = false;
  for (const account of [A, B]) {
    await custodyFor(account).saveActor(randomBytes(32), true);
    await custodyFor(account).savePendingBackupBlob(Uint8Array.of(1));
  }
  tokenStore.save(sessionOf(A));
});
afterEach(() => tokenStore.clear());

const SWITCHES: readonly (readonly [string, () => void])[] = [
  ["before this tab hears of it", () => void writeFromAnotherTab(B)],
  ["once this tab has heard of it", () => switchInAnotherTab(B)],
];

describe("what a landed upload clears is its own account's", () => {
  /** A's upload is out, `away` happens, and only then is it answered. */
  async function landedAfter(away: () => void) {
    const landing = held();
    uploading = () => landing.answer;
    const answer = (await prepared()).upload();
    await vi.waitFor(() => expect(requests).toEqual([`challenge as ${A}`, `upload as ${A}`]));
    away();
    landing.release();
    return (await answer).kind;
  }

  it.each(SWITCHES)("landed under another account, %s, it leaves that one's seed and parked backup", async (_, away) => {
    expect(await landedAfter(away)).toBe("uploaded");
    expect(await bothKept()).toEqual({ a: CLEARED, b: ALL });
  });

  it("landed once another tab ended the session, it clears its own account's", async () => {
    expect(await landedAfter(signOutInAnotherTab)).toBe("uploaded");
    expect(await bothKept()).toEqual({ a: CLEARED, b: ALL });
  });

  // Controls: the account is the same at the answer.
  it.each<[string, () => void]>([
    ["with one account throughout", () => {}],
    [
      "with its account away and back meanwhile",
      () => {
        switchInAnotherTab(B);
        switchInAnotherTab(A);
      },
    ],
  ])("landed %s, it clears its own account's", async (_, away) => {
    expect(await landedAfter(away)).toBe("uploaded");
    expect(await bothKept()).toEqual({ a: CLEARED, b: ALL });
  });

  it("a refused challenge asks for no upload and clears nothing", async () => {
    challengeRefused = true;
    expect((await (await prepared()).upload()).kind).toBe("refused");
    expect(requests).toEqual([`challenge as ${A}`]);
    expect(await bothKept()).toEqual({ a: ALL, b: ALL });
  });

  it("an upload whose answer is lost clears nothing", async () => {
    uploadLost = true;
    expect((await (await prepared()).upload()).kind).toBe("failed");
    expect(await bothKept()).toEqual({ a: ALL, b: ALL });
  });
});

describe("neither request leaves as another account", () => {
  /** Pressed, `expected` is all that ever left, and nothing was cleared. */
  async function stoppedAt(expected: string[], backup: PreparedBackup) {
    const { kind } = await backup.upload();
    expect(requests).toEqual(expected);
    expect(kind).toBe("failed");
    expect(await bothKept()).toEqual({ a: ALL, b: ALL });
  }

  it.each(SWITCHES)("another account active as the challenge is about to leave, %s, nothing is asked", async (_, away) => {
    // The custody read is behind the press by now, and the request ahead.
    const backup = await prepared((guard) => ({
      ...guard,
      run: (block, options) => {
        away();
        return guard.run(block, options);
      },
    }));
    await stoppedAt([], backup);
  });

  it.each(SWITCHES)("another account active between the two requests, %s, the upload is not sent", async (_, away) => {
    challenging = async () => away();
    await stoppedAt([`challenge as ${A}`], await prepared());
  });

  // A tab that holds no token asks for one first, and that wait is long enough
  // for the account to change in.
  it("another account active while the session is refreshed for the challenge, nothing is asked", async () => {
    const backup = await prepared();
    switchInAnotherTab(B);
    switchInAnotherTab(A);
    expect(tokenStore.accessToken()).toBeNull();
    refreshing = async () => switchInAnotherTab(B);
    await stoppedAt([], backup);
  });

  it("another account's token still in hand, nothing is asked with it", async () => {
    const backup = await prepared();
    tokenStore.save(sessionOf(B));
    writeFromAnotherTab(A);
    await stoppedAt([], backup);
  });

  // Control: another account's key is not the one the code seals.
  it.each(SWITCHES)("another account active before the press, %s, nothing is asked", async (_, away) => {
    const backup = await prepared();
    away();
    await stoppedAt([], backup);
  });

  // Control: the account is back by the second request, which costs a refresh.
  it("its account away and back between the two requests, the upload goes as that account", async () => {
    challenging = async () => {
      switchInAnotherTab(B);
      switchInAnotherTab(A);
    };
    expect((await (await prepared()).upload()).kind).toBe("uploaded");
    expect(requests).toEqual([`challenge as ${A}`, `upload as ${A}`]);
    expect(await bothKept()).toEqual({ a: CLEARED, b: ALL });
  });
});
