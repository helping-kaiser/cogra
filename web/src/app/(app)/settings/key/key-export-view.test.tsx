import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BackupManager, RevealResult } from "@/lib/identity/backup";
import { createSecurityNotices, type SecurityNotices } from "@/lib/session/security-notices";
import { createTokenStore } from "@/lib/session/token-store";
import { settleFetches } from "@/test/fetch";
import { fakeIdentityStore } from "@/test/identity";
import { keyInDocument, registeredStepPaths, seedGoneAtTheRead, unreadableStorage, wornStepPaths } from "@/test/key-reveal";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { KeyExportView } from "./key-export-view";

const server = startMswServer();
afterEach(() => window.localStorage.clear());

const SECRETS = [
  {
    kind: "actorKey" as const,
    pem: "-----BEGIN PRIVATE KEY-----\nMC4=\n-----END PRIVATE KEY-----",
    hex: "d4ee72db",
  },
];

function fakeBackup(overrides: Partial<BackupManager> = {}): BackupManager {
  return {
    enable: vi.fn(),
    rekey: vi.fn(),
    revealRetained: vi.fn(() => Promise.resolve({ kind: "revealed", secrets: SECRETS } as RevealResult)),
    revealFromBackup: vi.fn(() =>
      Promise.resolve({ kind: "revealed", secrets: SECRETS } as RevealResult),
    ),
    ...overrides,
  } as BackupManager;
}

function renderExport({
  seed = null as Uint8Array | null,
  keyOnDevice = false,
  backup = fakeBackup(),
  identity = fakeIdentityStore({ keyOnDevice, seed }),
} = {}) {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  const notices = createSecurityNotices({ accounts: store });
  const rendered = renderWithProviders(<KeyExportView store={identity} backup={backup} notices={notices} />, { store });
  return { ...rendered, backup, notices };
}

/** What the settings read answers, with the day the account's backup was made. */
function accountWithBackup(keyBackupCreatedAt: string | null) {
  return {
    data: {
      me: {
        __typename: "User",
        id: "acct-1",
        handle: "sol",
        email: "sol@example.com",
        emailVerified: true,
        accountState: "MEMBER",
        actorPubkey: "pk",
        passwordChangedAt: null,
        keyBackupCreatedAt,
        pendingEmailChange: null,
        preferences: {
          __typename: "UserPreferences",
          contentFilteringSeverityLevel: null,
          defaultLicense: null,
        },
        sessions: [],
      },
    },
  };
}

const settingsAccount = (answer: Parameters<typeof gqlLink.query>[1]) => gqlLink.query("SettingsAccount", answer);

/** The dead lock's notice, posted at sign-in and answered with `Got it`. */
function keepTheLostLock(notices: SecurityNotices) {
  act(() => {
    notices.postLockLost("acct-1");
    notices.dismissLockLost();
  });
}

function expectTheOrdinaryNotice() {
  const notice = screen.getByTestId("yourKey.notice");
  expect(notice).toHaveTextContent("Your key isn't on this browser");
  expect(notice).not.toHaveTextContent("can't sign anymore");
  expect(notice).not.toHaveTextContent("only key is gone");
  expect(screen.getByTestId("yourKey.notice.restore")).toBeInTheDocument();
}

describe("KeyExportView", () => {
  // YourKey.md: a browser that still keeps the seed opens the key, asking nothing first.
  it("a retained seed reveals at once without asking for a code", async () => {
    const { backup } = renderExport({ seed: new Uint8Array(32) });
    expect(screen.queryByTestId("yourKey.current.input")).toBeNull();
    expect(screen.queryByTestId("yourKey.commit.action")).toBeNull();

    expect(await screen.findByTestId("yourKey.exportCard.pem.value")).toHaveTextContent("BEGIN PRIVATE KEY");
    expect(screen.getByTestId("yourKey.exportCard.hex.value")).toHaveTextContent("d4ee72db");
    expect(backup.revealRetained).toHaveBeenCalled();
  });

  // Seam 631: the key export is a value a person may copy by hand, even with
  // Copy beside it — content, selectable; the page around it stays chrome.
  it("offers both forms of the key as selectable content", async () => {
    renderExport({ seed: new Uint8Array(32) });
    expect((await screen.findByTestId("yourKey.exportCard.pem.value")).className).toContain("cg-selectable");
    expect(screen.getByTestId("yourKey.exportCard.hex.value").className).toContain("cg-selectable");
  });

  it("a sealed key asks for the current code first", async () => {
    const { backup } = renderExport({ keyOnDevice: true });
    const field = await screen.findByTestId("yourKey.current.input");
    fireEvent.change(field, { target: { value: "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE" } });
    fireEvent.click(screen.getByTestId("yourKey.commit.action"));

    await screen.findByTestId("yourKey.exportCard.pem.value");
    expect(backup.revealFromBackup).toHaveBeenCalledWith("AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE");
  });

  it("a wrong code reveals nothing and says so", async () => {
    const backup = fakeBackup({
      revealFromBackup: vi.fn(() => Promise.resolve({ kind: "wrongCode" } as RevealResult)),
    });
    renderExport({ keyOnDevice: true, backup });
    fireEvent.change(await screen.findByTestId("yourKey.current.input"), {
      target: { value: "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE" },
    });
    fireEvent.click(screen.getByTestId("yourKey.commit.action"));

    // YourKeyGate.md: the field's own line, and the field keeps what was typed.
    expect(await screen.findByText("That code doesn't check out.")).toBeInTheDocument();
    expect(screen.getByTestId("yourKey.current.input")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByTestId("yourKey.current.input")).toHaveValue("AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE");
    expect(screen.queryByTestId("yourKey.exportCard.pem.value")).toBeNull();
  });

  it("a browser without the key offers restore instead", async () => {
    renderExport();
    expect(await screen.findByTestId("yourKey.notice")).toBeInTheDocument();
    expect(screen.getByTestId("yourKey.notice.restore")).toHaveAttribute("href", "/restore?from=%2Fsettings%2Fkey");
    expect(screen.queryByTestId("yourKey.commit.action")).toBeNull();
    expect(screen.getByTestId("yourKey.notice")).toHaveTextContent("There is no key on this browser to show.");
  });

  it("the entered code does not linger after the reveal", async () => {
    renderExport({ keyOnDevice: true });
    const field = await screen.findByTestId("yourKey.current.input");
    fireEvent.change(field, { target: { value: "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE" } });
    fireEvent.click(screen.getByTestId("yourKey.commit.action"));

    await screen.findByTestId("yourKey.exportCard.pem.value");
    await waitFor(() => expect(screen.queryByTestId("yourKey.current.input")).toBeNull());
  });

  it("the header returns to settings", async () => {
    renderExport({ seed: new Uint8Array(32) });
    expect(await screen.findByTestId("yourKey.header.back")).toHaveAttribute("href", "/settings");
  });

  // design/readme.md §4, "Browse collapses, task pins": a ceremony pins, and on
  // web "pinned means `position: sticky`" — the bar rides the page's edge and
  // never hides.
  it("pins its header: the bar rides the page's edge and never collapses", async () => {
    renderExport({ seed: new Uint8Array(32) });
    const back = await screen.findByTestId("yourKey.header.back");
    const bar = screen.getByTestId("key-export-header-bar");
    expect(bar.className).toMatch(/\bsticky\b/);
    expect(bar.className).toMatch(/\btop-0\b/);
    expect(bar).toContainElement(back);
    expect(screen.queryByTestId("collapsing-top")).toBeNull();
  });

  // YourKey.jsx: the lead, the key card with both encodings and their copies, the quiet note.
  it("the shown key reads the drawn words and copies each encoding", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderExport({ seed: new Uint8Array(32) });
    await screen.findByTestId("yourKey.exportCard.pem.value");
    expect(
      screen.getByText(
        "This key signs everything you publish, and it lives only in this browser. Store a copy somewhere safe and you keep it whatever happens to CoGra. Anyone who has a copy can act as you.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Nothing here is sent anywhere — the key is read from this browser and shown.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Your actor key" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copy the PEM block" }));
    expect(writeText).toHaveBeenCalledWith(SECRETS[0].pem);
    expect(await screen.findByText("Copied")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copy the raw hex" }));
    expect(writeText).toHaveBeenCalledWith(SECRETS[0].hex);
  });

  // YourKey.md (jakob 2026-12-04, question 7): a refused copy is silent — no
  // Copied, no line, no Retry — the key staying on screen to copy by hand.
  it.each([
    ["refuses the write", { writeText: vi.fn(() => Promise.reject(new Error("denied"))) }],
    ["has no clipboard", undefined],
  ])("a browser that %s says nothing at either copy", async (_case, clipboard) => {
    Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
    renderExport({ seed: new Uint8Array(32) });
    await screen.findByTestId("yourKey.exportCard.pem.value");
    const before = document.body.textContent;
    fireEvent.click(screen.getByRole("button", { name: "Copy the PEM block" }));
    fireEvent.click(screen.getByRole("button", { name: "Copy the raw hex" }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText("Copied")).toBeNull();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(document.body.textContent).toBe(before);
    expect(screen.getByTestId("yourKey.exportCard.pem.value")).toBeInTheDocument();
  });

  // YourKeyGate.jsx / .md
  it("the gate waits for the code, and a short one answers on the field and re-checks live", async () => {
    const { backup } = renderExport({ keyOnDevice: true });
    expect(
      await screen.findByText(
        "On this browser your key is sealed inside its backup.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Waiting for your recovery code")).toBeInTheDocument();
    expect(screen.getByTestId("yourKey.commit.action")).toBeDisabled();
    fireEvent.change(screen.getByTestId("yourKey.current.input"), { target: { value: "AAAAA" } });
    fireEvent.click(screen.getByTestId("yourKey.commit.action"));
    expect(await screen.findByText("A recovery code is 26 characters.")).toBeInTheDocument();
    expect(backup.revealFromBackup).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("yourKey.current.input"), { target: { value: "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE" } });
    expect(screen.queryByText("A recovery code is 26 characters.")).not.toBeInTheDocument();
  });

  it("a gate press without an answer says so above the commit", async () => {
    const backup = fakeBackup({
      revealFromBackup: vi.fn(() => Promise.resolve({ kind: "failed", cause: new Error("net") } as RevealResult)),
    });
    renderExport({ keyOnDevice: true, backup });
    fireEvent.change(await screen.findByTestId("yourKey.current.input"), {
      target: { value: "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE" },
    });
    fireEvent.click(screen.getByTestId("yourKey.commit.action"));
    expect(await screen.findByRole("alert")).toHaveTextContent("That didn't send. Try again.");
  });

  // YourKey.md:41, whatever this browser holds once the seed is found gone.
  it.each([["none"], ["sealed"], ["unreadable"]] as const)(
    "a seed gone at the read says this browser no longer holds the key (then: %s)",
    async (leaving) => {
      const { backup } = renderExport({
        identity: seedGoneAtTheRead(leaving),
        backup: fakeBackup({ revealRetained: vi.fn(() => Promise.resolve({ kind: "noSeed" } as RevealResult)) }),
      });
      const line = await screen.findByTestId("yourKey.fault");
      expect(line).toHaveTextContent(/^This browser no longer holds your key\.$/);
      expect(line).toHaveAttribute("role", "alert");
      if (leaving === "none") expect(await screen.findByTestId("yourKey.notice")).toBeInTheDocument();
      if (leaving === "sealed") expect(await screen.findByTestId("yourKey.current.input")).toBeInTheDocument();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(screen.getByTestId("yourKey.fault")).toBeInTheDocument();
      expect(screen.queryByTestId("yourKey.exportCard.pem.value")).toBeNull();
      expect(backup.revealRetained).toHaveBeenCalledTimes(1);
    },
  );

  it("a kept key whose read fails says so and shows nothing of it", async () => {
    renderExport({
      seed: new Uint8Array(32),
      backup: fakeBackup({ revealRetained: vi.fn(() => Promise.reject(new Error("broke"))) }),
    });
    expect(await screen.findByTestId("yourKey.fault")).toHaveTextContent(/^That didn't send\. Try again\.$/);
    expect(screen.queryByTestId("yourKey.exportCard.pem.value")).toBeNull();
    expect(keyInDocument()).toBe(false);
  });

  it("a browser whose storage cannot be read shows no key and no line", async () => {
    renderExport({ identity: unreadableStorage() });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByTestId("yourKey.fault")).toBeNull();
    expect(screen.queryByTestId("yourKey.exportCard.pem.value")).toBeNull();
  });

  // YourKeyGate.md:45
  it("a gate with no backup on the server says so above the commit and keeps the code", async () => {
    renderExport({
      keyOnDevice: true,
      backup: fakeBackup({ revealFromBackup: vi.fn(() => Promise.resolve({ kind: "noBackup" } as RevealResult)) }),
    });
    fireEvent.change(await screen.findByTestId("yourKey.current.input"), {
      target: { value: "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE" },
    });
    fireEvent.click(screen.getByTestId("yourKey.commit.action"));
    expect(await screen.findByTestId("yourKey.fault")).toHaveTextContent(/^There's no backup on the server to open\.$/);
    expect(screen.getByTestId("yourKey.current.input")).toHaveValue("AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE");
    expect(screen.queryByTestId("yourKey.exportCard.pem.value")).toBeNull();
  });

  // YourKeyGate.jsx: the line stands on its own between the field and the commit.
  it("the gate's line stands between the field and Show my key", async () => {
    renderExport({
      keyOnDevice: true,
      backup: fakeBackup({ revealFromBackup: vi.fn(() => Promise.resolve({ kind: "noBackup" } as RevealResult)) }),
    });
    const field = await screen.findByTestId("yourKey.current.input");
    fireEvent.change(field, { target: { value: "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE" } });
    fireEvent.click(screen.getByTestId("yourKey.commit.action"));
    const line = await screen.findByTestId("yourKey.fault");
    expect(line).toHaveAttribute("role", "alert");
    expect(line.className).toContain("text-error");
    expect(line.previousElementSibling).toBe(screen.getByTestId("yourKey.current"));
    expect(line.nextElementSibling).toBe(screen.getByTestId("yourKey.commit"));
    expect(screen.getByTestId("yourKey.commit.action")).toBeEnabled();
    // YourKeyGate.md: a disabled commit wears no line above it.
    fireEvent.change(field, { target: { value: "" } });
    expect(screen.queryByTestId("yourKey.fault")).toBeNull();
  });

  // YourKey.jsx, the `read` chip's `failed`: the paragraph, and the line right under it.
  it("a failed read stands under the paragraph, with no card and no note", async () => {
    renderExport({
      seed: new Uint8Array(32),
      backup: fakeBackup({ revealRetained: vi.fn(() => Promise.resolve({ kind: "noSeed" } as RevealResult)) }),
    });
    const line = await screen.findByTestId("yourKey.fault");
    expect(line.previousElementSibling).toBe(screen.getByTestId("yourKey.body"));
    expect(screen.queryByTestId("yourKey.exportCard")).toBeNull();
    expect(screen.queryByTestId("yourKey.note")).toBeNull();
  });

  // nodes.json `YourKey` and `YourKeyGate`: each path the registry gives stands
  // on the page in one of its states, and no other does.
  it("wears every path the two boards register", async () => {
    const { unmount } = renderExport({ seed: new Uint8Array(32) });
    await screen.findByTestId("yourKey.exportCard.pem.value");
    const key = wornStepPaths("yourKey");
    unmount();
    const failed = renderExport({
      seed: new Uint8Array(32),
      backup: fakeBackup({ revealRetained: vi.fn(() => Promise.resolve({ kind: "noSeed" } as RevealResult)) }),
    });
    await screen.findByTestId("yourKey.fault");
    key.push(...wornStepPaths("yourKey"));
    failed.unmount();
    expect([...new Set(key)].sort()).toEqual(registeredStepPaths("YourKey", "yourKey"));

    renderExport({
      keyOnDevice: true,
      backup: fakeBackup({ revealFromBackup: vi.fn(() => Promise.resolve({ kind: "noBackup" } as RevealResult)) }),
    });
    fireEvent.change(await screen.findByTestId("yourKey.current.input"), {
      target: { value: "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE" },
    });
    fireEvent.click(screen.getByTestId("yourKey.commit.action"));
    await screen.findByTestId("yourKey.fault");
    expect([...new Set(wornStepPaths("yourKey"))].sort()).toEqual(registeredStepPaths("YourKeyGate", "yourKey"));
  });

  // nodes.json `YourKeyAbsent`: each path stands on the page, and no other does.
  // The notice of an account that can never sign again keeps the panel and its
  // title, without the help and the restore (YourKeyAbsent.md:29).
  it("wears every path the absent board registers", async () => {
    const registered = registeredStepPaths("YourKeyAbsent", "yourKey");
    server.use(settingsAccount(() => HttpResponse.json(accountWithBackup("2026-08-12T10:00:00Z"))));
    const { unmount } = renderExport();
    await screen.findByTestId("yourKey.notice");
    expect(wornStepPaths("yourKey").sort()).toEqual(registered);
    unmount();

    server.use(settingsAccount(() => HttpResponse.json(accountWithBackup(null))));
    const { notices } = renderExport();
    await screen.findByTestId("yourKey.notice");
    keepTheLostLock(notices);
    await waitFor(() => expect(screen.getByTestId("yourKey.notice")).toHaveTextContent("can't sign anymore"));
    expect(wornStepPaths("yourKey").sort()).toEqual(
      registered.filter((path) => path !== "yourKey.notice.help" && path !== "yourKey.notice.restore"),
    );
  });

  // YourKeyAbsent.jsx / .md
  it("with no key here the notice leads, no key card is drawn, and the paragraph names the device", async () => {
    renderExport();
    await screen.findByTestId("yourKey.notice");
    expect(screen.getByRole("button", { name: "Your key" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Your actor key" })).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "This key signs everything you publish, and it lives only on the device it was made on. Store a copy somewhere safe and you keep it whatever happens to CoGra. Anyone who has a copy can act as you.",
      ),
    ).toBeInTheDocument();
  });

  // YourKeyAbsent.md:29, :31; FeedLockLost.md:41
  it("says the account can't sign anymore once a dead lock took its only key, with no help and no restore", async () => {
    server.use(settingsAccount(() => HttpResponse.json(accountWithBackup(null))));
    const { notices } = renderExport();
    const notice = await screen.findByTestId("yourKey.notice");
    await waitFor(() => expect(notice).toHaveTextContent("This account has no backup"));
    expect(notice).toHaveTextContent("Your key isn't on this browser");
    keepTheLostLock(notices);
    const said = screen.getByTestId("yourKey.notice");
    expect(said.textContent).toBe(
      "This account can't sign anymoreIts only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account.",
    );
    expect(said.querySelectorAll("a, button")).toHaveLength(0);
    expect(screen.queryByTestId("yourKey.notice.restore")).toBeNull();
    // YourKeyAbsent.md: the paragraph stands on every absent key.
    expect(screen.getByTestId("yourKey.body")).toHaveTextContent(/^This key signs everything you publish/);
  });

  // YourKeyAbsent.md:29 is given an account that can never sign again: a kept
  // fact alone does not say so, since an account with a backup keeps it too.
  it("does not say the key is gone while the server has not said whether a backup exists", async () => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    server.use(
      settingsAccount(async () => {
        await held;
        return HttpResponse.json(accountWithBackup(null));
      }),
    );
    const { notices } = renderExport();
    await screen.findByTestId("yourKey.notice");
    keepTheLostLock(notices);
    expectTheOrdinaryNotice();

    answer();
    await waitFor(() =>
      expect(screen.getByTestId("yourKey.notice")).toHaveTextContent("This account can't sign anymore"),
    );
  });

  it("does not say the key is gone where the read of the backup failed", async () => {
    let asked = 0;
    server.use(
      settingsAccount(() => {
        asked += 1;
        return HttpResponse.error();
      }),
    );
    const { notices } = renderExport();
    await screen.findByTestId("yourKey.notice");
    keepTheLostLock(notices);
    await waitFor(() => expect(asked).toBeGreaterThan(0));
    await act(() => settleFetches());
    expectTheOrdinaryNotice();
  });

  it("offers the restore all the same where the server holds a backup", async () => {
    let answered = false;
    server.use(
      settingsAccount(() => {
        answered = true;
        return HttpResponse.json(accountWithBackup("2026-08-12T10:00:00Z"));
      }),
    );
    const { notices } = renderExport();
    await screen.findByTestId("yourKey.notice");
    keepTheLostLock(notices);
    await waitFor(() => expect(answered).toBe(true));
    await act(() => settleFetches());
    expectTheOrdinaryNotice();
  });

  it("a key this browser holds is shown, whatever was kept of a lost one", async () => {
    const { notices } = renderExport({ keyOnDevice: true, seed: new Uint8Array(32) });
    act(() => notices.postLockLost("acct-1"));
    expect(await screen.findByTestId("yourKey.exportCard.hex.value")).toBeInTheDocument();
    expect(screen.queryByTestId("yourKey.notice")).toBeNull();
  });
});
