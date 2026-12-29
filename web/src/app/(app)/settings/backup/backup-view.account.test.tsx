// The recovery-code page while another tab makes a second account active: what
// a press answers and what custody is drawn stay with the account the page
// stands for (SignOutConfirm.md:39, :41).
//
// Custody is the real store over IndexedDB, so a read resolves its account as
// it does in a browser.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { randomBytes, toBase64 } from "@/lib/crypto/bytes";
import { RecoveryCode } from "@/lib/crypto/key-backup";
import type { BackupManager, BackupResult, UploadResult } from "@/lib/identity/backup";
import { createIdentityStore } from "@/lib/identity/store";
import { createTokenStore, type TokenStore } from "@/lib/session/token-store";
import { accessTokenLasting } from "@/test/access-token";
import { signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { settingsAccountOf } from "@/test/key-gone";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import AppLayout from "../../layout";
import { BackupView } from "./backup-view";

const { push, replace, router } = vi.hoisted(() => {
  const push = vi.fn();
  const replace = vi.fn();
  return { push, replace, router: { push, replace } };
});
vi.mock("next/navigation", () => ({ useRouter: () => router }));

/** The requests about a backup, each by the account whose token it carried. */
let requests: string[] = [];
/** The accounts whose session was refreshed. */
let refreshed: string[] = [];
/** What the answer to each of them waits for. */
let challenging: () => Promise<void>;
let uploading: () => Promise<void>;

function received(what: string, request: Request) {
  const token = request.headers.get("authorization") ?? "nobody";
  requests.push(`${what} as ${token.startsWith("Bearer access-") ? token.slice("Bearer access-".length) : "another"}`);
}

startMswServer(
  gqlLink.mutation("CreateKeyBackupChallenge", async ({ request }) => {
    received("challenge", request);
    await challenging();
    return HttpResponse.json({
      data: {
        createKeyBackupChallenge: {
          __typename: "KeyBackupChallengePayload",
          challenge: toBase64(new Uint8Array(32).fill(7)),
          userErrors: [],
        },
      },
    });
  }),
  gqlLink.mutation("UploadKeyBackup", async ({ request }) => {
    received("upload", request);
    await uploading();
    return HttpResponse.json({
      data: { uploadKeyBackup: { __typename: "UploadKeyBackupPayload", ok: true, userErrors: [] } },
    });
  }),
  // Whoever asks has no backup.
  gqlLink.query("KeyBackup", ({ request }) => {
    received("backup", request);
    return HttpResponse.json({ data: { me: { __typename: "User", id: "u-asker", keyBackup: null } } });
  }),
  gqlLink.query("SettingsAccount", ({ request }) => {
    const account = (request.headers.get("authorization") ?? "").replace("Bearer access-", "");
    return HttpResponse.json(settingsAccountOf("one", account));
  }),
  // The session refreshed is the one whose token is sent.
  gqlLink.mutation("RefreshSession", ({ variables }) => {
    const id = String((variables.input as { refreshToken: string }).refreshToken).replace(/^refresh-/, "");
    refreshed.push(id);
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
const SECOND_CODE = "FFFFF-GGGGG-HHHHH-JJJJJ-KKKKKK";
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
  replace.mockClear();
  run += 1;
  A = `acct-a${run}`;
  B = `acct-b${run}`;
  requests = [];
  refreshed = [];
  challenging = () => Promise.resolve();
  uploading = () => Promise.resolve();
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

/** Another tab makes B active and this one has not heard; the answer writes A back and lets it hear of both. */
function awayUnheard() {
  const hearB = writeFromAnotherTab(B);
  return () => {
    const hearA = writeFromAnotherTab(A);
    hearB();
    hearA();
  };
}

/** Another tab ends the session and this one never hears of it. */
function signOutUnheard() {
  window.localStorage.removeItem("cogra.refreshToken");
  window.localStorage.removeItem("cogra.activeAccount");
}

const showTheTab = () => act(() => void document.dispatchEvent(new Event("visibilitychange")));

type Script = {
  enable?: () => Promise<BackupResult>;
  rekey?: () => Promise<BackupResult>;
  named?: () => string | null;
  gated?: boolean;
};

/**
 * A's page. `named` is who custody finds active, by default whoever the session
 * names; `gated` stands it behind the app's own gate, which sends a signed-out
 * reader to sign-in.
 */
function openPage({
  enable = () => Promise.resolve({ kind: "noSeed" }),
  rekey = () => Promise.resolve({ kind: "noBackup" }),
  named,
  gated = false,
}: Script = {}) {
  const session = createTokenStore();
  session.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  const backup: BackupManager = {
    enable,
    rekey,
    revealRetained: () => Promise.resolve({ kind: "noSeed" }),
    revealFromBackup: () => Promise.resolve({ kind: "noSeed" }),
  };
  const store = createIdentityStore({ activeAccountId: named ?? (() => session.activeAccountId()) });
  const custodyOf = vi.spyOn(store, "custodyOf");
  const page = <BackupView store={store} backup={backup} />;
  return { custodyOf, ...renderWithProviders(gated ? <AppLayout>{page}</AppLayout> : page, { store: session }) };
}

describe("the answer to I've written it down belongs to the account that pressed", () => {
  const UPLOADED: UploadResult = { kind: "uploaded" };

  /** A makes a code, types it back and presses; the first upload's answer is held. A code made after it is another. */
  async function pressed(second?: () => Promise<BackupResult>, page: Pick<Script, "rekey" | "gated"> = {}) {
    await place(A, "seed");
    await place(B, "backed");
    const first = held<UploadResult>();
    const upload = vi.fn((): Promise<UploadResult> => Promise.resolve(UPLOADED)).mockImplementationOnce(() => first.answer);
    const enable = vi
      .fn(second ?? ((): Promise<BackupResult> => Promise.resolve({ kind: "prepared", backup: { code: SECOND_CODE, upload } })))
      .mockResolvedValueOnce({ kind: "prepared", backup: { code: CODE, upload } });
    const { unmount, custodyOf } = openPage({ enable, ...page });
    fireEvent.click(await screen.findByTestId(CREATE));
    fireEvent.change(await screen.findByTestId("recoveryCode.code.confirm.input"), { target: { value: CODE } });
    fireEvent.click(screen.getByTestId("recoveryCode.code.done"));
    await waitFor(() => expect(upload).toHaveBeenCalledOnce());
    return { answer: first.release, upload, unmount, custodyOf };
  }

  const theCodeStands = () => expect(screen.getByTestId("recoveryCode.code.value")).toHaveTextContent(CODE);

  it("answered under the presser, settings opens with its line", async () => {
    const { answer } = await pressed();
    await answer(UPLOADED);
    expect(push.mock.calls).toEqual([[SAVED]]);
    expect(screen.queryByTestId("recoveryCode.code.value")).toBeNull();
  });

  // The result is there again when the presser returns (SignOutConfirm.md:41),
  // on the page started over for it.
  it("answered before this tab hears of the other account, nothing of it stands under that one, and the presser's return finishes", async () => {
    const { answer } = await pressed();
    const hearB = writeFromAnotherTab(B);
    await answer(UPLOADED);
    hearB();
    await waitFor(() => expect(standing()).toEqual([REPLACE]));
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByTestId("recoveryCode.code.value")).toBeNull();
    switchInAnotherTab(A);
    await waitFor(() => expect(push.mock.calls).toEqual([[SAVED]]));
    expect(screen.queryByTestId("recoveryCode.code.value")).toBeNull();
    // Said once: a second return finds nothing of it.
    switchInAnotherTab(B);
    switchInAnotherTab(A);
    await settle();
    expect(push).toHaveBeenCalledOnce();
  });

  it("answered once the presser is back on a page started over, settings opens with its line", async () => {
    const { answer, upload } = await pressed();
    switchInAnotherTab(B);
    switchInAnotherTab(A);
    await waitFor(() => expect(standing()).toEqual([CREATE]));
    await answer(UPLOADED);
    await waitFor(() => expect(push.mock.calls).toEqual([[SAVED]]));
    expect(upload).toHaveBeenCalledOnce();
  });

  it("answered over the page started over while the store names the other account, it waits for the presser", async () => {
    const { answer } = await pressed();
    switchInAnotherTab(B);
    switchInAnotherTab(A);
    await waitFor(() => expect(standing()).toEqual([CREATE]));
    const back = awayUnheard();
    await answer(UPLOADED);
    await settle();
    expect(push).not.toHaveBeenCalled();
    back();
    await waitFor(() => expect(push.mock.calls).toEqual([[SAVED]]));
  });

  it("answered once the page was left and opened again, settings opens with its line", async () => {
    const { answer, unmount } = await pressed();
    unmount();
    openPage();
    await waitFor(() => expect(standing()).toEqual([CREATE]));
    await answer(UPLOADED);
    await waitFor(() => expect(push.mock.calls).toEqual([[SAVED]]));
  });

  // Control: a page opened later never moves for a press of before.
  it("answered while no recovery-code page stands, it is let go", async () => {
    const { answer, unmount } = await pressed();
    unmount();
    await answer(UPLOADED);
    openPage();
    await waitFor(() => expect(standing()).toEqual([CREATE]));
    await settle();
    expect(push).not.toHaveBeenCalled();
  });

  // The page starts over with the switch, so a first code's answer never tears
  // a second one away. The seed that answer wiped is read of again.
  it("answered once the presser is back and a second code stands, moves nothing and reads custody again", async () => {
    const { answer, custodyOf } = await pressed();
    switchInAnotherTab(B);
    switchInAnotherTab(A);
    fireEvent.click(await screen.findByTestId(CREATE));
    expect(await screen.findByTestId("recoveryCode.code.value")).toHaveTextContent(SECOND_CODE);
    custodyOf.mockClear();
    await answer(UPLOADED);
    await settle();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByTestId("recoveryCode.code.value")).toHaveTextContent(SECOND_CODE);
    expect(custodyOf.mock.calls).toEqual([[A]]);
  });

  it("answered once the presser is back and a second code is being made, moves nothing, reads custody again and lets that one open", async () => {
    const second = held<BackupResult>();
    const { answer, upload, custodyOf } = await pressed(() => second.answer);
    switchInAnotherTab(B);
    switchInAnotherTab(A);
    fireEvent.click(await screen.findByTestId(CREATE));
    custodyOf.mockClear();
    await answer(UPLOADED);
    await settle();
    expect(push).not.toHaveBeenCalled();
    await second.release({ kind: "prepared", backup: { code: SECOND_CODE, upload } });
    expect(await screen.findByTestId("recoveryCode.code.value")).toHaveTextContent(SECOND_CODE);
    await settle();
    expect(custodyOf.mock.calls).toEqual([[A]]);
    expect(push).not.toHaveBeenCalled();
  });

  // The seed that upload wiped is what this press was making a code from.
  it.each<[string, BackupResult]>([
    ["no seed", { kind: "noSeed" }],
    ["no answer", { kind: "failed", cause: new TypeError("net") }],
    ["a refusal", { kind: "refused", errors: [{ message: "no", code: "FORBIDDEN", field: null }] }],
  ])("answered while a second code is being made that ends in %s, settings opens with its line", async (_, result) => {
    const second = held<BackupResult>();
    const { answer } = await pressed(() => second.answer);
    switchInAnotherTab(B);
    switchInAnotherTab(A);
    fireEvent.click(await screen.findByTestId(CREATE));
    await answer(UPLOADED);
    await settle();
    expect(push).not.toHaveBeenCalled();
    await second.release(result);
    await waitFor(() => expect(push.mock.calls).toEqual([[SAVED]]));
  });

  it("answered while a replace is being made that finds the code wrong, settings opens with its line", async () => {
    const second = held<BackupResult>();
    const rekey = vi.fn(() => second.answer);
    const { answer } = await pressed(undefined, { rekey });
    switchInAnotherTab(B);
    await custodyFor(A).clearActorSeed();
    switchInAnotherTab(A);
    fireEvent.change(await screen.findByTestId("settings_rekey_code"), { target: { value: CODE } });
    fireEvent.click(screen.getByTestId(REPLACE));
    expect(rekey).toHaveBeenCalledOnce();
    await answer(UPLOADED);
    await settle();
    expect(push).not.toHaveBeenCalled();
    await second.release({ kind: "wrongCode" });
    await waitFor(() => expect(push.mock.calls).toEqual([[SAVED]]));
  });

  // Nobody is left to wait for, and no word of it need ever come.
  it("a success landing on a session another tab ended unheard leaves for sign-in", async () => {
    const { answer } = await pressed(undefined, { gated: true });
    signOutUnheard();
    await answer(UPLOADED);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(screen.queryByTestId("recoveryCode.code.value")).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("a success waiting under another account whose session then ends unheard leaves for sign-in once the tab is shown again", async () => {
    const { answer } = await pressed(undefined, { gated: true });
    writeFromAnotherTab(B);
    await answer(UPLOADED);
    signOutUnheard();
    expect(replace).not.toHaveBeenCalled();
    theCodeStands();
    showTheTab();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(screen.queryByTestId("recoveryCode.code.value")).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  // Control: another account's live session is nothing to end.
  it("a success waiting under another account leaves that session and the page as they stand when the tab is shown again", async () => {
    const { answer } = await pressed(undefined, { gated: true });
    writeFromAnotherTab(B);
    await answer(UPLOADED);
    showTheTab();
    await settle();
    expect(window.localStorage.getItem("cogra.activeAccount")).toBe(B);
    expect(window.localStorage.getItem("cogra.refreshToken")).toBe(`refresh-${B}`);
    theCodeStands();
    expect(replace).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  // Control: the sign-out's own word is enough, as before.
  it("a success waiting under another account that is then signed out, and heard, leaves for sign-in", async () => {
    const { answer } = await pressed(undefined, { gated: true });
    writeFromAnotherTab(B);
    await answer(UPLOADED);
    theCodeStands();
    signOutInAnotherTab();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(screen.queryByTestId("recoveryCode.code.value")).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  // A result hidden under another account is there again when the presser
  // returns (SignOutConfirm.md:41).
  it("a success, come before this tab heard of the other account, waits for the presser and then finishes", async () => {
    const { answer, upload } = await pressed();
    const back = awayUnheard();
    await answer(UPLOADED);
    expect(push).not.toHaveBeenCalled();
    theCodeStands();
    expect(screen.queryByRole("alert")).toBeNull();
    back();
    await waitFor(() => expect(push.mock.calls).toEqual([[SAVED]]));
    expect(screen.queryByTestId("recoveryCode.code.value")).toBeNull();
    expect(upload).toHaveBeenCalledOnce();
  });

  it("a press on a code whose success still waits sends nothing", async () => {
    const { answer, upload } = await pressed();
    const back = awayUnheard();
    await answer(UPLOADED);
    fireEvent.click(screen.getByTestId("recoveryCode.code.done"));
    await settle();
    expect(upload).toHaveBeenCalledOnce();
    back();
    await waitFor(() => expect(push.mock.calls).toEqual([[SAVED]]));
    expect(upload).toHaveBeenCalledOnce();
  });

  // Control: in the gap after A was written back and before this tab hears, a
  // press neither sends nor finishes; the word of the return does.
  it("a press once the presser is back and before this tab hears of it sends nothing", async () => {
    const { answer, upload } = await pressed();
    writeFromAnotherTab(B);
    await answer(UPLOADED);
    const hearA = writeFromAnotherTab(A);
    fireEvent.click(screen.getByTestId("recoveryCode.code.done"));
    await settle();
    expect(upload).toHaveBeenCalledOnce();
    expect(push).not.toHaveBeenCalled();
    hearA();
    await waitFor(() => expect(push.mock.calls).toEqual([[SAVED]]));
    expect(upload).toHaveBeenCalledOnce();
  });

  // The word of the presser's return can be lost: the tab shown again asks for itself.
  it.each<[string, () => void]>([
    ["shown again", () => void document.dispatchEvent(new Event("visibilitychange"))],
    ["focused again", () => void window.dispatchEvent(new Event("focus"))],
    ["taken from the back cache", () => void window.dispatchEvent(new Event("pageshow"))],
  ])("a success whose presser came back unheard finishes once the tab is %s", async (_, comeBack) => {
    const { answer, upload } = await pressed();
    writeFromAnotherTab(B);
    await answer(UPLOADED);
    act(comeBack);
    await settle();
    expect(push).not.toHaveBeenCalled();
    writeFromAnotherTab(A);
    act(comeBack);
    await waitFor(() => expect(push.mock.calls).toEqual([[SAVED]]));
    act(comeBack);
    await settle();
    expect(push).toHaveBeenCalledOnce();
    expect(upload).toHaveBeenCalledOnce();
  });

  it.each<[string, UploadResult, string]>([
    ["no answer", { kind: "failed", cause: new TypeError("net") }, "That didn't send. Try again."],
    [
      "a refusal",
      { kind: "refused", errors: [{ message: "no", code: "SIGNATURE_INVALID", field: null }] },
      "That didn't go through. Try again.",
    ],
    [
      "the limit",
      { kind: "refused", errors: [{ message: "no", code: "RATE_LIMITED", field: null }] },
      "Limit reached for now. Try again in a little while.",
    ],
  ])("%s, come before this tab heard of the other account, waits for the presser and then says its line", async (_, late, line) => {
    const { answer, upload } = await pressed();
    const back = awayUnheard();
    await answer(late);
    expect(push).not.toHaveBeenCalled();
    theCodeStands();
    expect(screen.queryByRole("alert")).toBeNull();
    back();
    expect((await screen.findByRole("alert")).textContent).toBe(line);
    theCodeStands();
    fireEvent.click(screen.getByTestId("recoveryCode.code.done"));
    await waitFor(() => expect(push.mock.calls).toEqual([[SAVED]]));
    expect(upload).toHaveBeenCalledTimes(2);
  });

  // Control: green before the wait is built as well.
  it("a success still waiting when the page is left moves nothing", async () => {
    const { answer, unmount } = await pressed();
    const back = awayUnheard();
    await answer(UPLOADED);
    unmount();
    back();
    await settle();
    expect(push).not.toHaveBeenCalled();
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

describe("the answer to a press that makes a code belongs to the account that pressed", () => {
  type Door = {
    readonly custody: Custody;
    readonly commit: string;
    open(answer: () => Promise<BackupResult>): void;
    press(): Promise<void>;
  };
  const CREATING: Door = {
    custody: "seed",
    commit: CREATE,
    open: (enable) => void openPage({ enable }),
    press: async () => void fireEvent.click(await screen.findByTestId(CREATE)),
  };
  const REPLACING: Door = {
    custody: "backed",
    commit: REPLACE,
    open: (rekey) => void openPage({ rekey }),
    async press() {
      fireEvent.change(await screen.findByTestId("settings_rekey_code"), { target: { value: CODE } });
      fireEvent.click(screen.getByTestId(REPLACE));
    },
  };

  /** A presses at `door`, and the answer comes before this tab hears that B is active. */
  async function answeredAway(door: Door, result: BackupResult) {
    await place(A, door.custody);
    await place(B, door.custody);
    const first = held<BackupResult>();
    const asked = vi.fn((): Promise<BackupResult> => first.answer);
    door.open(asked);
    await door.press();
    expect(asked).toHaveBeenCalledOnce();
    const back = awayUnheard();
    await first.release(result);
    await settle();
    return { asked, back };
  }

  function nothingIsSaid(door: Door) {
    expect(screen.queryByTestId("recoveryCode.code.value")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(standing()).toEqual([door.commit]);
  }

  const upload = () => Promise.resolve<UploadResult>({ kind: "uploaded" });

  it.each<[string, Door]>([
    ["a made code", CREATING],
    ["a replaced code", REPLACING],
  ])("%s waits for the presser and then opens", async (_, door) => {
    const { back } = await answeredAway(door, { kind: "prepared", backup: { code: CODE, upload } });
    nothingIsSaid(door);
    back();
    expect(await screen.findByTestId("recoveryCode.code.value")).toHaveTextContent(CODE);
  });

  const REFUSED: BackupResult = { kind: "refused", errors: [{ message: "no", code: "FORBIDDEN", field: null }] };
  const FAILED: BackupResult = { kind: "failed", cause: new TypeError("net") };

  it.each<[string, Door, BackupResult, string]>([
    ["a create refused", CREATING, REFUSED, "That didn't go through. Try again."],
    ["a create without an answer", CREATING, FAILED, "That didn't send. Try again."],
    ["a replace refused", REPLACING, REFUSED, "That didn't go through. Try again."],
    ["a replace without an answer", REPLACING, FAILED, "That didn't send. Try again."],
    ["a code of the wrong length", REPLACING, { kind: "malformedCode" }, "A recovery code is 26 characters."],
    ["a code that doesn't check out", REPLACING, { kind: "wrongCode" }, "That code doesn't check out."],
    ["no backup to replace", REPLACING, { kind: "noBackup" }, "There's no backup on the server to replace."],
  ])("%s waits for the presser and then says its line", async (_, door, result, line) => {
    const { back } = await answeredAway(door, result);
    nothingIsSaid(door);
    back();
    expect(await screen.findByText(line)).toBeInTheDocument();
  });

  it.each<[string, BackupResult]>([
    ["a code that doesn't check out", { kind: "wrongCode" }],
    ["no backup to replace", { kind: "noBackup" }],
  ])("%s, said on the presser's return, can be asked again", async (_, result) => {
    const { asked, back } = await answeredAway(REPLACING, result);
    back();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId(REPLACE));
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it("a made code whose session another tab ended unheard leaves for sign-in", async () => {
    await place(A, "seed");
    const making = held<BackupResult>();
    openPage({ enable: () => making.answer, gated: true });
    await CREATING.press();
    signOutUnheard();
    await making.release({ kind: "prepared", backup: { code: CODE, upload } });
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(standing()).toEqual([]);
    expect(screen.queryByTestId("recoveryCode.code.value")).toBeNull();
  });

  // Control: the same two under the presser alone are said, as before.
  it.each<[string, BackupResult, string]>([
    ["a code that doesn't check out", { kind: "wrongCode" }, "That code doesn't check out."],
    ["no backup to replace", { kind: "noBackup" }, "There's no backup on the server to replace."],
  ])("%s, found while the presser is active, is said", async (_, result, line) => {
    await place(A, "backed");
    REPLACING.open(() => Promise.resolve(result));
    await REPLACING.press();
    expect(await screen.findByText(line)).toBeInTheDocument();
  });
});

// The page as the app draws it: its own backup manager over the browser's
// custody, nothing scripted. The code here is a real one, so nothing prints it:
// no assertion holds it, and while it stands the waits are `vi`'s, whose
// timeout shows no page.
describe("the backup the page itself makes stays with its own account", () => {
  function openReal(accessToken = `access-${A}`) {
    const session = createTokenStore();
    session.save({ accessToken, refreshToken: `refresh-${A}`, accountId: A });
    renderWithProviders(<BackupView />, { store: session });
    return session;
  }

  const sessionOfB = () => ({
    accessToken: accessTokenLasting(900, { sub: B }),
    refreshToken: `refresh-${B}`,
    accountId: B,
  });

  /** A's page in a tab that was B's: another tab made A active, and this one never hears of it. */
  function openHoldingB() {
    const session = createTokenStore();
    session.save(sessionOfB());
    writeFromAnotherTab(A);
    renderWithProviders(<BackupView />, { store: session });
    return session;
  }

  /** What `account` keeps here: its seed, and a sealed backup parked beside it. */
  async function kept(account: string) {
    const { seed, backupBlob } = await custodyFor(account).custodyOf(account);
    return { seed: seed !== null, parked: backupBlob !== null };
  }
  const bothKept = async () => ({ a: await kept(A), b: await kept(B) });

  const ALL = { seed: true, parked: true };
  const CLEARED = { seed: false, parked: false };

  /** A and B each keep a seed and a parked backup; A makes a code, types it back and presses, `before` just ahead of that. */
  async function pressedForReal({
    open = openReal,
    before = () => {},
  }: { open?: () => TokenStore; before?: (session: TokenStore) => void } = {}) {
    for (const account of [A, B]) {
      await place(account, "seed");
      await custodyFor(account).savePendingBackupBlob(Uint8Array.of(1));
    }
    const session = open();
    fireEvent.click(await screen.findByTestId(CREATE));
    const code = (await screen.findByTestId("recoveryCode.code.value")).textContent;
    fireEvent.change(screen.getByTestId("recoveryCode.code.confirm.input"), { target: { value: code } });
    before(session);
    fireEvent.click(screen.getByTestId("recoveryCode.code.done"));
  }

  // Control: one account alone, as before.
  it("once the upload lands, the presser's seed and parked backup are cleared", async () => {
    await pressedForReal();
    await vi.waitFor(() => expect(push.mock.calls).toEqual([[SAVED]]));
    expect(requests).toEqual([`challenge as ${A}`, `upload as ${A}`]);
    expect(await bothKept()).toEqual({ a: CLEARED, b: ALL });
  });

  it.each<[string, () => void]>([
    ["before this tab hears of it", () => void writeFromAnotherTab(B)],
    ["once this tab has heard of it", () => switchInAnotherTab(B)],
  ])("an upload answered while another account is active, %s, clears the presser's and never that one's", async (_, away) => {
    const landing = held<void>();
    uploading = () => landing.answer;
    await pressedForReal();
    await vi.waitFor(() => expect(requests).toEqual([`challenge as ${A}`, `upload as ${A}`]));
    away();
    await landing.release();
    await settle();
    await vi.waitFor(async () => expect(await bothKept()).toEqual({ a: CLEARED, b: ALL }));
    expect(push).not.toHaveBeenCalled();
  });

  it("a challenge not yet asked for when this tab hears of another account is never asked for as that one", async () => {
    await pressedForReal();
    switchInAnotherTab(B);
    await settle();
    expect(requests).toEqual([]);
    expect(await bothKept()).toEqual({ a: ALL, b: ALL });
  });

  it("an upload not yet sent when this tab hears of another account is never sent as that one", async () => {
    const challenge = held<void>();
    challenging = () => challenge.answer;
    await pressedForReal();
    await vi.waitFor(() => expect(requests).toEqual([`challenge as ${A}`]));
    switchInAnotherTab(B);
    await challenge.release();
    await settle();
    expect(requests).toEqual([`challenge as ${A}`]);
    expect(await bothKept()).toEqual({ a: ALL, b: ALL });
  });

  // A page opened as A can still hold B's token, and what B's backup answers is
  // no verdict on A's.
  it("a replace with another account's token in hand asks nothing as that one", async () => {
    await place(A, "backed");
    openReal(accessTokenLasting(900, { sub: B }));
    fireEvent.change(await screen.findByTestId("settings_rekey_code"), {
      target: { value: RecoveryCode.generate().display() },
    });
    fireEvent.click(screen.getByTestId(REPLACE));
    await vi.waitFor(() => expect(screen.queryByTestId("commit-fault")).not.toBeNull());
    expect(requests).toEqual([]);
    expect(screen.getByTestId("commit-fault").textContent).toBe("That didn't send. Try again.");
  });

  async function replacePressed() {
    fireEvent.change(await screen.findByTestId("settings_rekey_code"), {
      target: { value: RecoveryCode.generate().display() },
    });
    fireEvent.click(screen.getByTestId(REPLACE));
    await vi.waitFor(() => expect(screen.queryByTestId("commit-fault")).not.toBeNull());
  }

  // The word that A is back can be lost: the press hears of it by itself.
  it("a replace pressed on the page of an account whose return went unheard asks as that account", async () => {
    await place(A, "backed");
    openHoldingB();
    await replacePressed();
    expect(requests).toEqual([`backup as ${A}`]);
    expect(refreshed).toEqual([A]);
    expect(screen.getByTestId("commit-fault").textContent).toBe("There's no backup on the server to replace.");
  });

  it.each<[string, () => Promise<void>]>([
    ["before the code was made", () => pressedForReal({ open: openHoldingB })],
    [
      "once the code stood",
      () =>
        pressedForReal({
          before: (session) =>
            act(() => {
              session.save(sessionOfB());
              writeFromAnotherTab(A);
            }),
        }),
    ],
  ])("an upload pressed on the page of an account whose return went unheard, %s, goes as that account", async (_, press) => {
    await press();
    await vi.waitFor(() => expect(requests).toEqual([`challenge as ${A}`, `upload as ${A}`]));
    await vi.waitFor(() => expect(push.mock.calls).toEqual([[SAVED]]));
    expect(await bothKept()).toEqual({ a: CLEARED, b: ALL });
  });

  // Control: a token of the page's own is not given up for a press.
  it("a replace with the page's own token in hand refreshes nothing", async () => {
    await place(A, "backed");
    openReal();
    await replacePressed();
    expect(requests).toEqual([`backup as ${A}`]);
    expect(refreshed).toEqual([]);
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
