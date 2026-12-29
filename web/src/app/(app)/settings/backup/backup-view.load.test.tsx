// The recovery-code page on a browser without the key: the read that says
// whether the account has a backup, and the screen each answer opens
// (SettingsBackupNone.md:25-:41, SettingsBackupKeyAbsent.md:25-:29).

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTokenStore } from "@/lib/session/token-store";
import { dateline } from "@/lib/ui/timestamp";
import { switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { settleFetches } from "@/test/fetch";
import { fakeIdentityStore } from "@/test/identity";
import { BACKUP_MADE_AT, KEY_GONE_LAW, loseTheLock, NO_BACKUP_LAW, settingsAccountOf } from "@/test/key-gone";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { BackupView } from "./backup-view";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

const A = "acct-a";
const B = "acct-b";
const FAULT_LAW = "Can't reach the server — your recovery code can't load right now.";

type Answer = "none" | "one" | "failed" | "INTERNAL";

/** What each account's read is answered, and the reads sent, by the account whose token they carry. */
let answers: Record<string, () => Answer | Promise<Answer>> = {};
let reads: string[] = [];

startMswServer(
  gqlLink.query("SettingsAccount", async ({ request }) => {
    const account = (request.headers.get("authorization") ?? "").replace("Bearer access-", "");
    reads.push(account);
    const answer = await answers[account]();
    if (answer === "failed") return HttpResponse.error();
    if (answer === "INTERNAL") {
      return HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "INTERNAL" } }] });
    }
    return HttpResponse.json(settingsAccountOf(answer, account));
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

beforeEach(() => {
  answers = {};
  reads = [];
});
afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
});

/** An answer held until it is released. */
function held() {
  let release: (answer: Answer) => void = () => {};
  const answer = new Promise<Answer>((resolve) => (release = resolve));
  return { answer: () => answer, release: (as: Answer) => release(as) };
}

function signedIn(account: string) {
  const store = createTokenStore();
  store.save({ accessToken: `access-${account}`, refreshToken: `refresh-${account}`, accountId: account });
  return store;
}

function openPage({ keyOnDevice = false, seed = null as Uint8Array | null, store = signedIn(A) } = {}) {
  return renderWithProviders(<BackupView store={fakeIdentityStore({ keyOnDevice, seed })} />, { store });
}

/** Every answer sent so far has reached the page. */
const delivered = () => act(() => settleFetches());

/** What stands under the header. */
const page = () => screen.getByRole("main").lastElementChild as HTMLElement;
const nothingStands = () => expect(page()).toBeEmptyDOMElement();
/** No part of any screen the read decides between. */
function noScreenStands() {
  expect(screen.queryByTestId("settings_backup_no_actor")).toBeNull();
  expect(screen.queryByRole("heading")).toBeNull();
  expect(screen.queryByTestId("settings_backup_create")).toBeNull();
  expect(screen.queryByTestId("settings_backup_restore")).toBeNull();
}

async function theReplaceScreen() {
  expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(/^A new recovery code$/);
  expect(screen.getByTestId("settings_backup_no_actor")).toHaveTextContent(
    "Making a new code needs the key itself. Your current recovery code keeps working.",
  );
  expect(screen.getByTestId("settings_backup_restore")).toHaveTextContent("Restore the key");
}

async function theMakeACodeScreen() {
  expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(/^Make a recovery code$/);
  expect(screen.getByTestId("settings_backup_no_actor")).toHaveTextContent(NO_BACKUP_LAW);
}

async function theStandingNotice() {
  await waitFor(() => expect(page().textContent).toBe(KEY_GONE_LAW));
  expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
}

describe("the read of the backup, on a browser without the key", () => {
  // SettingsBackupNone.md:37
  it("shows nothing for 200ms, then Loading… until the answer", async () => {
    const read = held();
    answers[A] = read.answer;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    openPage();
    await act(async () => {});
    nothingStands();
    act(() => vi.advanceTimersByTime(199));
    nothingStands();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole("status")).toBe(screen.getByTestId("settingsBackup.loading"));
    expect(page().textContent).toBe("Loading…");
    noScreenStands();
    expect(screen.getByRole("link", { name: "Back to settings" })).toBeInTheDocument();
    vi.useRealTimers();
    read.release("one");
    await theReplaceScreen();
    expect(screen.queryByTestId("settingsBackup.loading")).toBeNull();
  });

  // SettingsBackupNone.md:39. An answered fault says no more of the backup than no answer does.
  it.each(["failed", "INTERNAL"] as const)("a read ended by %s stands as the fault over Retry, and nothing else", async (end) => {
    answers[A] = () => end;
    openPage();
    const fault = await screen.findByTestId("settingsBackup.fault");
    expect(within(fault).getByRole("alert").textContent).toBe(FAULT_LAW);
    expect(within(fault).getByRole("alert")).toHaveClass("text-error");
    expect(within(fault).getByRole("button")).toBe(screen.getByTestId("settingsBackup.fault.retry"));
    expect(screen.getByTestId("settingsBackup.fault.retry")).toHaveTextContent(/^Retry$/);
    expect(screen.getByTestId("settingsBackup.fault.retry")).toHaveClass("border-outline");
    expect(page().textContent).toBe(`${FAULT_LAW}Retry`);
    noScreenStands();
  });

  // SettingsBackupNone.md:41
  it("keeps the fault until Retry's read is 200ms late, then Loading…, one read a press", async () => {
    answers[A] = () => "failed";
    openPage();
    const retry = await screen.findByTestId("settingsBackup.fault.retry");
    const read = held();
    answers[A] = read.answer;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.click(retry);
    fireEvent.click(retry);
    act(() => vi.advanceTimersByTime(199));
    expect(page().textContent).toBe(`${FAULT_LAW}Retry`);
    act(() => vi.advanceTimersByTime(1));
    expect(page().textContent).toBe("Loading…");
    vi.useRealTimers();
    read.release("failed");
    expect(await screen.findByTestId("settingsBackup.fault")).toBeInTheDocument();
    expect(screen.queryByTestId("settingsBackup.loading")).toBeNull();
    expect(reads).toEqual([A, A]);
  });

  it.each([
    ["the replace screen", "one", false, theReplaceScreen],
    ["the make-a-code screen", "none", false, theMakeACodeScreen],
    ["the standing notice", "none", true, theStandingNotice],
  ] as const)("Retry can end in %s", async (_, answer, lost, stands) => {
    if (lost) loseTheLock(A);
    answers[A] = () => "failed";
    openPage();
    const retry = await screen.findByTestId("settingsBackup.fault.retry");
    answers[A] = () => answer;
    fireEvent.click(retry);
    await stands();
    expect(screen.queryByTestId("settingsBackup.fault")).toBeNull();
  });
});

describe("the screen the answer opens, on a browser without the key", () => {
  // SettingsBackupKeyAbsent.md:9, :27, :29; the words are SettingsBackupKeyAbsent.jsx's.
  it("a backup opens the replace screen, naming the day its code was made", async () => {
    answers[A] = () => "one";
    openPage();
    await theReplaceScreen();
    expect(
      screen.getByText(`A new code replaces the old backup. Your current code was made on ${dateline(BACKUP_MADE_AT)}.`),
    ).toBeInTheDocument();
  });

  // SettingsBackupNone.md:25, :27, :31, :33
  it("no backup opens the make-a-code screen, its heading alone under the notice", async () => {
    answers[A] = () => "none";
    openPage();
    await theMakeACodeScreen();
    const notice = screen.getByTestId("settings_backup_no_actor");
    const heading = screen.getByRole("heading", { level: 1 });
    expect(notice.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText(/^Without a recovery code/)).toBeNull();
    expect(screen.queryByText(/^The code is shown once/)).toBeNull();
    expect(screen.queryByTestId("settings_backup_create")).toBeNull();
    expect(screen.queryByTestId("settings_backup_restore")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Your key" }));
    expect(screen.getByTestId("help-dialog")).toHaveAttribute("open");
  });

  // SettingsBackupKeyAbsent.md:25, :27; SettingsBackupNone.md:29
  it("an account that can never sign again reads the standing notice with no heading under it", async () => {
    loseTheLock(A);
    answers[A] = () => "none";
    openPage();
    await theStandingNotice();
    expect(within(page()).queryByRole("button")).toBeNull();
    expect(within(page()).queryByRole("link")).toBeNull();
  });

  // A lost lock alone does not end the account: its backup still holds the key.
  it("a key lost with its lock but backed up opens the replace screen", async () => {
    loseTheLock(A);
    answers[A] = () => "one";
    openPage();
    await theReplaceScreen();
    expect(screen.queryByText("This account can't sign anymore")).toBeNull();
  });

  // The wait and the fault are the keyless browser's alone (SettingsBackupNone.md:37, :39).
  it.each([
    ["the seed", { keyOnDevice: true, seed: new Uint8Array(32) }, "settings_backup_create"],
    ["the sealed key", { keyOnDevice: true }, "settings_backup_rekey"],
  ])("a browser holding %s waits for no read and shows no fault", async (_, custody, commit) => {
    const read = held();
    answers[A] = read.answer;
    openPage(custody);
    expect(await screen.findByTestId(commit)).toBeInTheDocument();
    read.release("failed");
    await delivered();
    expect(screen.getByTestId(commit)).toBeInTheDocument();
    expect(screen.queryByTestId("settingsBackup.fault")).toBeNull();
  });
});

describe("the read belongs to the account it was sent for", () => {
  it.each(["one", "none", "failed"] as const)(
    "%s, answered after another tab changed the account and before this one heard, draws no screen",
    async (late) => {
      const read = held();
      answers[A] = read.answer;
      answers[B] = () => "none";
      openPage();
      await waitFor(() => expect(reads).toEqual([A]));
      const hear = writeFromAnotherTab(B);
      read.release(late);
      await delivered();
      noScreenStands();
      expect(screen.getByTestId("settingsBackup.fault")).toBeInTheDocument();
      hear();
      await theMakeACodeScreen();
      expect(reads).toEqual([A, B]);
    },
  );

  it("an answer later than the next account's own never takes its place", async () => {
    const read = held();
    answers[A] = read.answer;
    answers[B] = () => "none";
    openPage();
    await waitFor(() => expect(reads).toEqual([A]));
    switchInAnotherTab(B);
    await theMakeACodeScreen();
    read.release("one");
    await delivered();
    await theMakeACodeScreen();
  });

  it("the next account waits for its own read, the first one's screen gone", async () => {
    const read = held();
    answers[A] = () => "one";
    answers[B] = read.answer;
    openPage();
    await theReplaceScreen();
    switchInAnotherTab(B);
    noScreenStands();
    expect(await screen.findByTestId("settingsBackup.loading")).toBeInTheDocument();
    read.release("failed");
    expect(await screen.findByTestId("settingsBackup.fault")).toBeInTheDocument();
  });

  it("Retry reads for no other account", async () => {
    answers[A] = () => "failed";
    answers[B] = () => "one";
    openPage();
    const retry = await screen.findByTestId("settingsBackup.fault.retry");
    const hear = writeFromAnotherTab(B);
    fireEvent.click(retry);
    await delivered();
    expect(reads).toEqual([A]);
    noScreenStands();
    hear();
    await theReplaceScreen();
    expect(reads).toEqual([A, B]);
  });

  /** A's answer lands while the store names B, and the store is back on A before this tab hears of either. */
  async function answeredInTheGap(read: ReturnType<typeof held>) {
    const hearB = writeFromAnotherTab(B);
    read.release("one");
    await delivered();
    const hearA = writeFromAnotherTab(A);
    hearB();
    hearA();
  }

  it.each([
    ["the replace screen", "one", false, theReplaceScreen],
    ["the make-a-code screen", "none", false, theMakeACodeScreen],
    ["the standing notice", "none", true, theStandingNotice],
  ] as const)("an answer dropped while the account went and came back leaves the fault, whose Retry can end in %s", async (_, answer, lost, stands) => {
    if (lost) loseTheLock(A);
    const read = held();
    answers[A] = read.answer;
    openPage();
    await waitFor(() => expect(reads).toEqual([A]));
    await answeredInTheGap(read);
    const retry = await screen.findByTestId("settingsBackup.fault.retry");
    noScreenStands();
    answers[A] = () => answer;
    fireEvent.click(retry);
    await stands();
    expect(reads).toEqual([A, A]);
  });

  it("a Retry whose answer is dropped the same way can be pressed again", async () => {
    answers[A] = () => "failed";
    openPage();
    const read = held();
    const retry = await screen.findByTestId("settingsBackup.fault.retry");
    answers[A] = read.answer;
    fireEvent.click(retry);
    await waitFor(() => expect(reads).toEqual([A, A]));
    await answeredInTheGap(read);
    answers[A] = () => "one";
    fireEvent.click(await screen.findByTestId("settingsBackup.fault.retry"));
    await theReplaceScreen();
    expect(reads).toEqual([A, A, A]);
  });

  // This tab still holds B's token when the page opens as A, so B is who answers.
  it("another account's answer is never drawn, and stands as the fault", async () => {
    const store = signedIn(B);
    const hear = writeFromAnotherTab(A);
    answers[B] = () => "one";
    answers[A] = () => "none";
    openPage({ store });
    const retry = await screen.findByTestId("settingsBackup.fault.retry");
    expect(reads).toEqual([B]);
    noScreenStands();
    hear();
    fireEvent.click(retry);
    await theMakeACodeScreen();
    expect(reads).toEqual([B, A]);
  });

  // The word of the change can be lost: the press hears of it by itself.
  it("Retry with another account's token still in hand reads as the page's own account", async () => {
    const store = signedIn(B);
    writeFromAnotherTab(A);
    answers[B] = () => "one";
    answers[A] = () => "none";
    openPage({ store });
    fireEvent.click(await screen.findByTestId("settingsBackup.fault.retry"));
    await waitFor(() => expect(reads).toEqual([B, A]));
    await theMakeACodeScreen();
  });

  it("another account's lost lock never ends this one", async () => {
    loseTheLock(B);
    answers[A] = () => "none";
    openPage();
    await theMakeACodeScreen();
    writeFromAnotherTab(B);
    // Opening the help draws the page again while the store names B.
    fireEvent.click(screen.getByRole("button", { name: "Your key" }));
    expect(screen.getByTestId("help-dialog")).toHaveAttribute("open");
    await theMakeACodeScreen();
    expect(screen.queryByText("This account can't sign anymore")).toBeNull();
  });

  it("this account's lost lock stands while the store names another", async () => {
    loseTheLock(A);
    answers[A] = () => "none";
    openPage();
    await theStandingNotice();
    writeFromAnotherTab(B);
    // The notice holds no control: a third account's notice draws the page again.
    act(() => loseTheLock("acct-c"));
    await theStandingNotice();
  });
});
