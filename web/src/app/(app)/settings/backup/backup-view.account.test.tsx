// The recovery-code page while another tab makes a second account active: what
// a press answers and what custody is drawn stay with the account the page
// stands for (SignOutConfirm.md:39, :41).
//
// Custody is the real store over IndexedDB, so a read resolves its account as
// it does in a browser.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { randomBytes } from "@/lib/crypto/bytes";
import type { BackupManager, BackupResult, UploadResult } from "@/lib/identity/backup";
import { createIdentityStore } from "@/lib/identity/store";
import { createTokenStore } from "@/lib/session/token-store";
import { signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { settingsAccountOf } from "@/test/key-gone";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { BackupView } from "./backup-view";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

startMswServer(
  gqlLink.query("SettingsAccount", ({ request }) => {
    const account = (request.headers.get("authorization") ?? "").replace("Bearer access-", "");
    return HttpResponse.json(settingsAccountOf("one", account));
  }),
  // The session refreshed is the one whose token is sent.
  gqlLink.mutation("RefreshSession", ({ variables }) => {
    const id = String((variables.input as { refreshToken: string }).refreshToken).replace(/^refresh-/, "");
    return HttpResponse.json({
      data: {
        refreshSession: {
          __typename: "AuthPayload",
          auth: {
            __typename: "AuthSession",
            accessToken: `access-${id}`,
            refreshToken: `refresh-${id}`,
            user: { __typename: "User", id },
          },
          userErrors: [],
        },
      },
    });
  }),
);

const CODE = "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE";
const SAVED = "/settings?done=backup";

/** What one screen of the page is told by: make a code, replace it, no key here. */
const CREATE = "settings_backup_create";
const REPLACE = "settings_backup_rekey";
const NO_KEY = "settings_backup_no_actor";
const standing = () => [CREATE, REPLACE, NO_KEY].filter((id) => screen.queryByTestId(id) !== null);

type Custody = "seed" | "backed" | "none";

let run = 0;
let A: string;
let B: string;

// The database outlives a test, so each test has accounts of its own.
beforeEach(() => {
  push.mockClear();
  run += 1;
  A = `acct-a${run}`;
  B = `acct-b${run}`;
});

/** The custody of `account`, whoever is signed in. */
const custodyFor = (account: string) => createIdentityStore({ activeAccountId: () => account });

async function place(account: string, custody: Custody) {
  if (custody !== "none") await custodyFor(account).saveActor(randomBytes(32), custody === "seed");
}

/** An answer held until it is released. */
function held<T>() {
  let release: (value: T) => void = () => {};
  const answer = new Promise<T>((resolve) => (release = resolve));
  return { answer, release: (value: T) => act(async () => release(value)) };
}

/** Every custody read begun so far has reached the page. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 150)));

/** A's page. `named` is who custody finds active, by default whoever the session names. */
function openPage({
  enable = () => Promise.resolve({ kind: "noSeed" }),
  named,
}: { enable?: () => Promise<BackupResult>; named?: () => string | null } = {}) {
  const session = createTokenStore();
  session.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  const backup: BackupManager = {
    enable,
    rekey: () => Promise.resolve({ kind: "noBackup" }),
    revealRetained: () => Promise.resolve({ kind: "noSeed" }),
    revealFromBackup: () => Promise.resolve({ kind: "noSeed" }),
  };
  const store = createIdentityStore({ activeAccountId: named ?? (() => session.activeAccountId()) });
  renderWithProviders(<BackupView store={store} backup={backup} />, { store: session });
}

describe("the answer to I've written it down belongs to the account that pressed", () => {
  const UPLOADED: UploadResult = { kind: "uploaded" };

  /** A makes a code, types it back and presses; the first upload's answer is held. */
  async function pressed() {
    await place(A, "seed");
    await place(B, "backed");
    const first = held<UploadResult>();
    const upload = vi.fn((): Promise<UploadResult> => Promise.resolve(UPLOADED)).mockImplementationOnce(() => first.answer);
    openPage({ enable: () => Promise.resolve({ kind: "prepared", backup: { code: CODE, upload } }) });
    fireEvent.click(await screen.findByTestId(CREATE));
    fireEvent.change(await screen.findByTestId("recoveryCode.code.confirm.input"), { target: { value: CODE } });
    fireEvent.click(screen.getByTestId("recoveryCode.code.done"));
    await waitFor(() => expect(upload).toHaveBeenCalledOnce());
    return { answer: first.release, upload };
  }

  const theCodeStands = () => expect(screen.getByTestId("recoveryCode.code.value")).toHaveTextContent(CODE);

  it("answered under the presser, settings opens with its line", async () => {
    const { answer } = await pressed();
    await answer(UPLOADED);
    expect(push.mock.calls).toEqual([[SAVED]]);
    expect(screen.queryByTestId("recoveryCode.code.value")).toBeNull();
  });

  it("answered once the presser is back, settings opens with its line", async () => {
    const { answer } = await pressed();
    switchInAnotherTab(B);
    switchInAnotherTab(A);
    await answer(UPLOADED);
    expect(push.mock.calls).toEqual([[SAVED]]);
  });

  // A fault's line is a thing said as well, so it waits for no other account either.
  it.each<[string, UploadResult]>([
    ["a success", UPLOADED],
    ["no answer", { kind: "failed", cause: new TypeError("net") }],
    ["a refusal", { kind: "refused", errors: [{ message: "no", code: "SIGNATURE_INVALID", field: null }] }],
    ["the limit", { kind: "refused", errors: [{ message: "no", code: "RATE_LIMITED", field: null }] }],
  ])("%s, come before this tab heard of the other account, moves and says nothing", async (_, late) => {
    const { answer, upload } = await pressed();
    writeFromAnotherTab(B);
    await answer(late);
    expect(push).not.toHaveBeenCalled();
    theCodeStands();
    expect(screen.queryByRole("alert")).toBeNull();
    // The presser returns before this tab hears of either: the press works again.
    writeFromAnotherTab(A);
    fireEvent.click(screen.getByTestId("recoveryCode.code.done"));
    await waitFor(() => expect(push.mock.calls).toEqual([[SAVED]]));
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it("come once this tab shows the other account, it leaves that one's page as it stands", async () => {
    const { answer } = await pressed();
    switchInAnotherTab(B);
    await waitFor(() => expect(standing()).toEqual([REPLACE]));
    await answer(UPLOADED);
    expect(push).not.toHaveBeenCalled();
    expect(standing()).toEqual([REPLACE]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("come once nobody is signed in, it moves nothing", async () => {
    const { answer } = await pressed();
    signOutInAnotherTab();
    await answer(UPLOADED);
    expect(push).not.toHaveBeenCalled();
  });
});

describe("the custody drawn is the page's own account's", () => {
  const PAIRS: readonly [mine: Custody, others: Custody, screen: string][] = [
    ["backed", "seed", REPLACE],
    ["seed", "backed", CREATE],
    ["backed", "none", REPLACE],
    ["none", "seed", NO_KEY],
  ];

  // The other tab's write lands between the page's render and its reads, and
  // is taken back before this tab hears of either.
  it.each(PAIRS)("mounted with its own key %s while the store names an account with %s", async (mine, others, own) => {
    await place(A, mine);
    await place(B, others);
    openPage({ named: () => B });
    await waitFor(() => expect(standing()).toHaveLength(1));
    expect(standing()).toEqual([own]);
  });

  // The page stood on A's seed; custody moved, the press found no seed, and the
  // page reads again while the store names B.
  it.each(PAIRS)("read again after noSeed with its own key %s while the store names an account with %s", async (mine, others, own) => {
    await place(A, "seed");
    await place(B, others);
    const result = held<BackupResult>();
    openPage({ enable: () => result.answer });
    fireEvent.click(await screen.findByTestId(CREATE));
    if (mine === "backed") await custodyFor(A).clearActorSeed();
    if (mine === "none") {
      await custodyFor(A).restoreKeyMaterial({ account: A, actor: undefined, blob: undefined, handshakes: [] });
    }
    writeFromAnotherTab(B);
    await result.release({ kind: "noSeed" });
    await settle();
    await waitFor(() => expect(standing()).toEqual([own]));
  });
});
