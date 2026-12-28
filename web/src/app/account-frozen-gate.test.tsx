// THE TWO FROZEN SCREENS, IN THE SHELL'S PLACE (behavior/AccountFrozen.md,
// AccountFrozenHold.md; boards AccountFrozen.jsx, AccountFrozenHold.jsx).

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw/http";
import { delay } from "msw/utils/delay";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { uploadVideo } from "@/lib/api/media-api";
import { revokeOtherSessions } from "@/lib/api/settings-api";
import { composeDraftStore } from "@/lib/compose/draft-store";
import { sealedDraftStore } from "@/lib/compose/sealed-draft";
import { AccountDeletionProvider } from "@/lib/deletion/deletion-status";
import { keepExpiredCards, readExpiredCards } from "@/lib/didnt-sign/expired-cards";
import { addDidntSignRow, listDidntSignRows } from "@/lib/didnt-sign/rows";
import { seenRecord } from "@/lib/history/seen-record";
import type { HoldAnswer } from "@/lib/identity/device-lock";
import { identityStore } from "@/lib/identity/store";
import { recentsKey } from "@/lib/search/recents";
import { readAccountFreeze, watchFreeze, type Freeze } from "@/lib/session/account-freeze";
import { deviceLockOf, guardOf } from "@/lib/session/browser-guard";
import { tokenStore } from "@/lib/session/token-store";
import { carriedExpectationStore } from "@/lib/signing/carried";
import { keepPick, listKeptPicks } from "@/lib/stance/kept-picks";
import { byNode } from "@/test/data-node";
import { fakeIdentityStore } from "@/test/identity";
import {
  fakeReveals,
  keyInDocument,
  registeredStepPaths,
  TEST_CODE,
  TEST_HEX,
  TEST_PEM,
  TEST_SEED,
  unreadableStorage,
  wornStepPaths,
} from "@/test/key-reveal";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";

import { AccountFrozenGate } from "./account-frozen-gate";
import type { AccountFrozenStores } from "./account-frozen";
import { AppShell } from "./shell";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }));
let pathname = "/feed";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(),
}));

const server = startMswServer();
const ACCOUNT = "acct-1";
const LINE = "This account is frozen. Write to contact@cogra.me.";

/** The freeze as the operator last set it: what every answer of the server says. */
let standing: Freeze | null = null;
/** Whether the account has a recovery backup. */
let backedUp = true;
let revoked = 0;

const me = (rest: Record<string, unknown>) =>
  HttpResponse.json<{ data: Record<string, unknown> }>({
    data: { me: { __typename: "User", id: ACCOUNT, ...rest } },
  });
const refusedAsFrozen = () =>
  HttpResponse.json<{ data: null; errors: { message: string; extensions: Record<string, unknown> }[] }>({
    data: null,
    errors: [{ message: "frozen", extensions: { code: "ACCOUNT_FROZEN", accountFreeze: standing } }],
  });

beforeEach(() => {
  pathname = "/feed";
  standing = null;
  backedUp = true;
  revoked = 0;
  for (const call of Object.values(router)) call.mockReset();
  tokenStore.clear();
  server.use(
    gqlLink.query("AccountDeletion", () =>
      me({ accountFreeze: standing, deletionPath: "BY_LINK", accountDeletion: null }),
    ),
    gqlLink.query("KeyBackupState", () =>
      me({ keyBackupCreatedAt: backedUp ? "2026-08-12T10:00:00Z" : null }),
    ),
    gqlLink.mutation("RevokeSession", () => {
      revoked += 1;
      return HttpResponse.json({
        data: {
          revokeSession: {
            __typename: "RevokeSessionPayload",
            session: { __typename: "Session", id: "s1" },
            userErrors: [],
          },
        },
      });
    }),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  tokenStore.clear();
});

/** The app as the root layout draws it, signed in, over this browser's own stores unless told otherwise. */
function renderApp({ freeze = null as Freeze | null, ...stores }: AccountFrozenStores & { freeze?: Freeze | null } = {}) {
  standing = freeze;
  tokenStore.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: ACCOUNT });
  if (freeze !== null) watchFreeze().told(ACCOUNT, freeze);
  return renderWithProviders(
    <AccountDeletionProvider>
      <AccountFrozenGate {...stores}>
        <AppShell>
          <p>the page</p>
        </AppShell>
      </AccountFrozenGate>
    </AccountDeletionProvider>,
    { store: tokenStore },
  );
}

const line = () => screen.findByTestId("frozen.line");
const leave = () => screen.getByTestId("frozen.leave");
/** Every snackbar's region stands mounted and silent. */
const saysNothing = () =>
  expect(screen.queryAllByRole("status").map((region) => region.textContent).join("")).toBe("");
const comesBack = () => act(async () => void window.dispatchEvent(new Event("focus")));

describe("the ordinary frozen screen", () => {
  it("reads the line, the key and Sign out, in that order, and nothing else", async () => {
    renderApp({ freeze: "ORDINARY", store: fakeIdentityStore({ keyOnDevice: true, seed: TEST_SEED }) });
    const said = await line();
    expect(said.textContent).toBe(LINE);
    // The address never breaks across lines, its full stop kept with it.
    const address = within(said).getByText("contact@cogra.me.");
    expect(address).toHaveClass("whitespace-nowrap");

    const step = await screen.findByTestId("frozen.export");
    expect(screen.getByTestId("frozen.export.lead")).toHaveTextContent(
      /^Your key is yours to keep\. Copy it before you go\.$/,
    );
    expect(screen.getByTestId("frozen.export.pem.value").textContent).toBe(TEST_PEM);
    expect(screen.getByTestId("frozen.export.hex.value").textContent).toBe(TEST_HEX);
    expect(screen.getByTestId("frozen.export.pem.label")).toHaveTextContent(/^PEM \(PKCS#8\)$/);
    expect(screen.getByTestId("frozen.export.hex.label")).toHaveTextContent(/^Raw hex — Ed25519 private key$/);

    expect(leave()).toHaveTextContent(/^Sign out$/);
    expect(leave().className).toContain("bg-primary");
    const follows = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(said, step)).toBe(true);
    expect(follows(step, leave())).toBe(true);

    expect(screen.queryByTestId(byNode("frozen.keyAbsent"))).not.toBeInTheDocument();
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(screen.queryByRole("banner")).not.toBeInTheDocument();
    expect(screen.queryByText(/delete/i)).not.toBeInTheDocument();
    expect(screen.queryAllByRole("link")).toEqual([]);
    expect(screen.getAllByRole("button").map((b) => b.getAttribute("data-testid"))).toEqual([
      "frozen.export.pem.copy",
      "frozen.export.hex.copy",
      "frozen.leave",
    ]);
  });

  it("opens a sealed key behind its code, as the other hosts do, and never holds Sign out back", async () => {
    renderApp({
      freeze: "ORDINARY",
      store: fakeIdentityStore({ keyOnDevice: true, seed: null }),
      backup: fakeReveals(),
    });
    expect(await screen.findByTestId("frozen.export.sealed")).toHaveTextContent(
      /^On this browser your key is sealed inside its backup\.$/,
    );
    expect(keyInDocument()).toBe(false);
    expect(leave()).not.toHaveAttribute("aria-disabled");
    expect(leave()).toBeEnabled();
    fireEvent.change(screen.getByTestId("frozen.export.current.input"), { target: { value: TEST_CODE } });
    fireEvent.click(screen.getByTestId("frozen.export.show.action"));
    expect(await screen.findByTestId("frozen.export.hex.value")).toHaveTextContent(TEST_HEX);
    expect(leave()).toBeEnabled();
  });

  // AccountFrozen.md:47
  it("a gate with no backup to open says so above Show my key, the field keeping what was typed", async () => {
    renderApp({
      freeze: "ORDINARY",
      store: fakeIdentityStore({ keyOnDevice: true, seed: null }),
      backup: fakeReveals({ revealFromBackup: vi.fn(() => Promise.resolve({ kind: "noBackup" } as const)) }),
    });
    fireEvent.change(await screen.findByTestId("frozen.export.current.input"), { target: { value: TEST_CODE } });
    fireEvent.click(screen.getByTestId("frozen.export.show.action"));
    const said = await screen.findByTestId("frozen.export.fault");
    expect(said).toHaveTextContent(/^There's no backup on the server to open\.$/);
    expect(said.previousElementSibling).toBe(screen.getByTestId("frozen.export.current"));
    expect(said.nextElementSibling).toBe(screen.getByTestId("frozen.export.show"));
    expect(screen.getByTestId("frozen.export.current.input")).toHaveValue(TEST_CODE);
    expect(leave()).toBeEnabled();
    expect(leave()).not.toHaveAttribute("aria-disabled");
  });

  // AccountFrozen.md:49, :51, :53
  it("says that this browser holds no key, quietly and as a status, over Sign out alone", async () => {
    renderApp({ freeze: "ORDINARY", store: fakeIdentityStore({ keyOnDevice: false }) });
    const said = await screen.findByTestId(byNode("frozen.keyAbsent", "no-key"));
    expect(said.textContent).toBe("This browser no longer holds your key.");
    expect(said).toHaveAttribute("role", "status");
    expect(said).toHaveClass("mt-8", "text-body-medium", "text-on-surface-variant");
    expect(said).not.toHaveClass("text-error");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(wornStepPaths("frozen.export")).toEqual([]);
    expect(said.previousElementSibling).toBe(screen.getByTestId("frozen.line"));
    expect(said.nextElementSibling).toBe(leave());
    expect(screen.getAllByRole("button")).toEqual([leave()]);
    expect(screen.queryAllByRole("link")).toEqual([]);
    expect(leave()).toBeEnabled();
    expect(leave()).not.toHaveAttribute("aria-disabled");
    fireEvent.click(leave());
    await waitFor(() => expect(tokenStore.hasSession()).toBe(false));
  });

  it("draws no key step where this browser holds no key", async () => {
    renderApp({ freeze: "ORDINARY", store: fakeIdentityStore({ keyOnDevice: false }) });
    await line();
    await act(async () => {});
    expect(screen.queryByTestId("frozen.export")).not.toBeInTheDocument();
    expect(leave()).toBeInTheDocument();
  });

  // AccountFrozen.md:45
  it("draws no key step where the browser's storage cannot be read, and never holds Sign out back", async () => {
    renderApp({ freeze: "ORDINARY", store: unreadableStorage() });
    await line();
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));
    expect(screen.queryByTestId("frozen.export")).not.toBeInTheDocument();
    // AccountFrozen.md:49: never on a guess.
    expect(screen.queryByTestId(byNode("frozen.keyAbsent"))).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(leave()).toBeEnabled();
  });

  // nodes.json `AccountFrozen`
  it("wears no step path the board does not register", async () => {
    const sealed = renderApp({
      freeze: "ORDINARY",
      store: fakeIdentityStore({ keyOnDevice: true, seed: null }),
      backup: fakeReveals({ revealFromBackup: vi.fn(() => Promise.resolve({ kind: "noBackup" } as const)) }),
    });
    fireEvent.change(await screen.findByTestId("frozen.export.current.input"), { target: { value: TEST_CODE } });
    fireEvent.click(screen.getByTestId("frozen.export.show.action"));
    await screen.findByTestId("frozen.export.fault");
    const registered = registeredStepPaths("AccountFrozen", "frozen.export");
    expect(wornStepPaths("frozen.export").filter((path) => !registered.includes(path))).toEqual([]);

    // The line in the step's place, on a browser with no key.
    sealed.unmount();
    renderApp({ freeze: "ORDINARY", store: fakeIdentityStore({ keyOnDevice: false }) });
    await screen.findByTestId(byNode("frozen.keyAbsent"));
    const worn = wornStepPaths("frozen.keyAbsent");
    expect(worn).toEqual(registeredStepPaths("AccountFrozen", "frozen.keyAbsent"));
  });

  // AccountFrozen.md:47
  it("says under the lead that a kept key could not be read, and never holds Sign out back", async () => {
    renderApp({
      freeze: "ORDINARY",
      store: fakeIdentityStore({ keyOnDevice: true, seed: TEST_SEED }),
      backup: fakeReveals({
        revealRetained: vi.fn(() => Promise.resolve({ kind: "failed", cause: new Error("read") } as const)),
      }),
    });
    const said = await screen.findByTestId("frozen.export.fault");
    expect(said).toHaveTextContent(/^That didn't send\. Try again\.$/);
    expect(said.previousElementSibling).toBe(screen.getByTestId("frozen.export.lead"));
    expect(keyInDocument()).toBe(false);
    expect(leave()).toBeEnabled();
    expect(leave()).not.toHaveAttribute("aria-disabled");
  });
});

describe("the legal-hold screen", () => {
  it("reads the same line and Sign out alone, and nothing speaks of the key", async () => {
    const { container } = renderApp({
      freeze: "HOLD",
      store: fakeIdentityStore({ keyOnDevice: true, seed: TEST_SEED }),
    });
    expect((await line()).textContent).toBe(LINE);
    await act(async () => {});
    expect(container.textContent).toBe(`${LINE}Sign out`);
    expect(keyInDocument()).toBe(false);
    expect(screen.getAllByRole("button")).toEqual([leave()]);
  });

  it("says nothing of an absent key either", async () => {
    const { container } = renderApp({ freeze: "HOLD", store: fakeIdentityStore({ keyOnDevice: false }) });
    await line();
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));
    expect(screen.queryByTestId(byNode("frozen.keyAbsent"))).not.toBeInTheDocument();
    expect(container.textContent).toBe(`${LINE}Sign out`);
  });
});

describe("in place of the shell", () => {
  it.each(
    ["/feed", "/settings", "/posts/post-1", "/compose", "/terms"].flatMap((path) => [
      [path, "ORDINARY"] as const,
      [path, "HOLD"] as const,
    ]),
  )("stands alone on %s (%s)", async (path, freeze) => {
    pathname = path;
    renderApp({ freeze, store: fakeIdentityStore() });
    await line();
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
    expect(screen.queryByTestId("app-scroller")).not.toBeInTheDocument();
    expect(screen.queryByTestId(byNode("feed.bottomBar"))).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("leaves an account that is not frozen, and a guest, their app", async () => {
    renderApp();
    expect(await screen.findByText("the page")).toBeInTheDocument();
    await act(async () => tokenStore.clear());
    expect(screen.getByText("the page")).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe("live, both ways", () => {
  it("a write refused mid-session falls straight to the screen, the session kept", async () => {
    server.use(gqlLink.mutation("RevokeOtherSessions", refusedAsFrozen));
    // A store with a key: the no-key line is a status of its own (AccountFrozen.md:53).
    const { client } = renderApp({ store: fakeIdentityStore({ keyOnDevice: true, seed: TEST_SEED }) });
    expect(await screen.findByText("the page")).toBeInTheDocument();
    standing = "ORDINARY";
    const outcome = await act(() => revokeOtherSessions(client));
    expect(outcome.kind).toBe("failed");
    expect(await line()).toBeInTheDocument();
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
    expect(tokenStore.hasSession()).toBe(true);
    saysNothing();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a video part refused by the upload route does the same", async () => {
    server.use(
      gqlLink.mutation("BeginMediaUpload", () =>
        HttpResponse.json({
          data: {
            beginMediaUpload: {
              __typename: "BeginMediaUploadPayload",
              upload: { __typename: "MediaUpload", id: "up-1", partSizeBytes: 8, partCount: 1 },
              userErrors: [],
            },
          },
        }),
      ),
      gqlLink.mutation("AbortMediaUpload", refusedAsFrozen),
      http.put("*/media/uploads/up-1/parts/1", () =>
        HttpResponse.json(
          { code: "ACCOUNT_FROZEN", message: "frozen", field: null, accountFreeze: "HOLD" },
          { status: 403 },
        ),
      ),
    );
    const { client } = renderApp();
    await screen.findByText("the page");
    standing = "HOLD";
    const blob = new Blob([new Uint8Array(8) as BlobPart]);
    const outcome = await act(() =>
      uploadVideo(client, guardOf(client), { blob, scale: "POST" }, { thresholdBytes: 1 }),
    );
    expect(outcome.kind).toBe("failed");
    expect(await line()).toBeInTheDocument();
    expect(readAccountFreeze(ACCOUNT)).toBe("HOLD");
  });

  it("coming back to the page hears the freeze, its change of kind and its end", async () => {
    renderApp({ store: fakeIdentityStore({ keyOnDevice: true, seed: TEST_SEED }) });
    await screen.findByText("the page");
    standing = "ORDINARY";
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(await screen.findByTestId("frozen.export")).toBeInTheDocument();

    standing = "HOLD";
    await comesBack();
    await waitFor(() => expect(screen.queryByTestId("frozen.export")).not.toBeInTheDocument());
    expect(keyInDocument()).toBe(false);
    expect(await line()).toBeInTheDocument();

    standing = "ORDINARY";
    await comesBack();
    expect(await screen.findByTestId("frozen.export")).toBeInTheDocument();

    standing = null;
    await comesBack();
    expect(await screen.findByText("the page")).toBeInTheDocument();
    expect(screen.queryByTestId("frozen.line")).not.toBeInTheDocument();
    // Never a dialog or a snackbar, and never the session's end.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    saysNothing();
    expect(tokenStore.hasSession()).toBe(true);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("another tab's news reaches this one", async () => {
    renderApp({ store: fakeIdentityStore() });
    await screen.findByText("the page");
    const key = `cogra.accountFreeze.${ACCOUNT}`;
    await act(async () => {
      window.localStorage.setItem(key, "HOLD");
      window.dispatchEvent(new StorageEvent("storage", { key, newValue: "HOLD" }));
    });
    expect(await line()).toBeInTheDocument();
  });
});

/**
 * Everything a don't-remember sign-out clears, really kept in this browser's
 * own stores where a test can put it there, and watched where it cannot.
 */
async function keepEverything() {
  vi.spyOn(identityStore, "isEphemeral").mockResolvedValue(true);
  vi.spyOn(identityStore, "isEphemeralFor").mockResolvedValue(true);
  vi.spyOn(identityStore, "actorKey").mockResolvedValue({} as never);
  vi.spyOn(identityStore, "actorSeed").mockResolvedValue(null);
  vi.spyOn(identityStore, "lockedSet").mockResolvedValue(null);
  const cleared = {
    key: vi.spyOn(identityStore, "purgeIfEphemeral").mockResolvedValue(),
    draft: vi.spyOn(composeDraftStore, "clear").mockResolvedValue(),
    sealedDrafts: vi.spyOn(sealedDraftStore, "forget").mockResolvedValue(),
    carried: vi.spyOn(carriedExpectationStore, "forget").mockResolvedValue(),
    seenRecord: vi.spyOn(seenRecord, "forget").mockResolvedValue(),
  };
  await keepPick(ACCOUNT, { kind: "post", id: "post-1" }, { pDirected: 0.1, pInterest: 0.1 });
  expect(await listKeptPicks(ACCOUNT)).toHaveLength(1);
  await addDidntSignRow(ACCOUNT, {
    kind: "profileChange",
    name: "sol",
    mark: { kind: "person", handle: "sol", avatarUrl: null },
    pressedAt: Date.now(),
    retry: { kind: "none" },
  });
  keepExpiredCards(ACCOUNT, [{ kind: "vouch", name: "@rafa", at: 1 }]);
  await waitFor(async () => expect(await readExpiredCards(ACCOUNT)).toHaveLength(1));
  const device: Record<string, string> = {
    [recentsKey(ACCOUNT)]: '["bees"]',
    [`cogra.securityNotice.${ACCOUNT}`]: "2026-08-10T09:30:00Z",
    [`cogra.profileChangeFate.${ACCOUNT}`]: JSON.stringify({ watching: [["w-1"]], expired: true }),
    [`cogra.profileChangePressed.${ACCOUNT}`]: "1000",
    [`cogra.reportWords.${ACCOUNT}`]: "a half-written report",
    [`cogra.stanceInputMode.${ACCOUNT}`]: "entry",
  };
  for (const [key, value] of Object.entries(device)) window.localStorage.setItem(key, value);
  return { cleared, device };
}

function watchLock(client: Parameters<typeof deviceLockOf>[0]) {
  const lock = deviceLockOf(client);
  return {
    discard: vi.spyOn(lock, "discard").mockResolvedValue(),
    lock: vi.spyOn(lock, "lock").mockResolvedValue(true),
    hold: vi.spyOn(lock, "hold").mockResolvedValue({ kind: "held" } as HoldAnswer),
  };
}

describe("Sign out under a legal hold", () => {
  it("ends the session, opens the sign-in and clears nothing, whatever the switch says", async () => {
    const { cleared, device } = await keepEverything();
    const { client } = renderApp({ freeze: "HOLD" });
    const lock = watchLock(client);
    await line();
    fireEvent.click(leave());
    await waitFor(() => expect(tokenStore.hasSession()).toBe(false));
    expect(revoked).toBe(1);
    expect(router.replace).toHaveBeenCalledWith("/login");
    // No guest page is drawn on the way.
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));

    expect(cleared.key).not.toHaveBeenCalled();
    expect(cleared.draft).not.toHaveBeenCalled();
    expect(cleared.sealedDrafts).not.toHaveBeenCalled();
    expect(cleared.carried).not.toHaveBeenCalled();
    expect(cleared.seenRecord).not.toHaveBeenCalled();
    expect(await listKeptPicks(ACCOUNT)).toHaveLength(1);
    expect(await listDidntSignRows(ACCOUNT)).toHaveLength(1);
    expect(await readExpiredCards(ACCOUNT)).toHaveLength(1);
    for (const [key, value] of Object.entries(device)) {
      expect(window.localStorage.getItem(key), key).toBe(value);
    }
    expect(lock.discard).not.toHaveBeenCalled();
    expect(lock.lock).not.toHaveBeenCalled();
    expect(lock.hold).not.toHaveBeenCalled();
  });

  it("ends the session here when the server cannot be reached", async () => {
    server.use(gqlLink.mutation("RevokeSession", () => HttpResponse.error()));
    renderApp({ freeze: "HOLD" });
    await line();
    fireEvent.click(leave());
    await waitFor(() => expect(tokenStore.hasSession()).toBe(false));
  });

  it("reads Signing out… in its own place past 200ms, and takes one press", async () => {
    server.use(
      gqlLink.mutation("RevokeSession", async () => {
        revoked += 1;
        await delay(400);
        return HttpResponse.error();
      }),
    );
    renderApp({ freeze: "HOLD" });
    await line();
    fireEvent.click(leave());
    fireEvent.click(leave());
    expect(leave()).toHaveTextContent(/^Sign out$/);
    expect(leave()).toHaveAttribute("aria-busy", "true");
    await waitFor(() => expect(leave()).toHaveTextContent(/^Signing out…$/));
    await waitFor(() => expect(tokenStore.hasSession()).toBe(false));
    expect(revoked).toBe(1);
  });
});

describe("Sign out on the ordinary frozen screen", () => {
  it("asks Sign out and clear this browser? for a backed key, then clears as Settings does", async () => {
    const { cleared, device } = await keepEverything();
    const { client } = renderApp({ freeze: "ORDINARY" });
    const lock = watchLock(client);
    await line();
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));
    fireEvent.click(leave());
    expect(await screen.findByText("Sign out and clear this browser?")).toBeInTheDocument();
    expect(cleared.key).not.toHaveBeenCalled();
    expect(tokenStore.hasSession()).toBe(true);

    fireEvent.click(screen.getByTestId("settings.dialog.leave"));
    await waitFor(() => expect(tokenStore.hasSession()).toBe(false));
    expect(cleared.key).toHaveBeenCalled();
    expect(cleared.draft).toHaveBeenCalled();
    expect(cleared.sealedDrafts).toHaveBeenCalled();
    expect(cleared.carried).toHaveBeenCalled();
    expect(cleared.seenRecord).toHaveBeenCalledWith(ACCOUNT);
    expect(lock.discard).toHaveBeenCalledWith(ACCOUNT);
    expect(await listKeptPicks(ACCOUNT)).toEqual([]);
    expect(await listDidntSignRows(ACCOUNT)).toEqual([]);
    expect(await readExpiredCards(ACCOUNT)).toEqual([]);
    for (const key of Object.keys(device)) expect(window.localStorage.getItem(key), key).toBeNull();
    expect(router.replace).toHaveBeenCalledWith("/login");
  });

  it("asks Sign out without a backup? with its key step for the only copy of a key", async () => {
    backedUp = false;
    renderApp({
      freeze: "ORDINARY",
      store: fakeIdentityStore({ keyOnDevice: true, seed: TEST_SEED, ephemeral: true }),
    });
    await screen.findByTestId("frozen.export");
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));
    fireEvent.click(leave());
    const dialog = await screen.findByTestId("settings.dialog");
    expect(within(dialog).getByTestId("settings.dialog.title")).toHaveTextContent("Sign out without a backup?");
    expect(await within(dialog).findByTestId("settings.dialog.export.hex.value")).toHaveTextContent(TEST_HEX);
    expect(tokenStore.hasSession()).toBe(true);
  });

  it("with the switch off ends the session with no dialog and keeps the key", async () => {
    const store = fakeIdentityStore({ keyOnDevice: true, seed: TEST_SEED });
    renderApp({ freeze: "ORDINARY", store });
    await screen.findByTestId("frozen.export");
    fireEvent.click(leave());
    await waitFor(() => expect(tokenStore.hasSession()).toBe(false));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await store.actorKey()).not.toBeNull();
    expect(router.replace).toHaveBeenCalledWith("/login");
  });

  it("never purges a slot a legal hold left locked", async () => {
    const store = { ...fakeIdentityStore({ keyOnDevice: false, ephemeral: true }), lockedSet: async () => [] };
    const purge = vi.spyOn(store, "purgeIfEphemeral");
    renderApp({ freeze: "ORDINARY", store });
    await line();
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));
    fireEvent.click(leave());
    await waitFor(() => expect(tokenStore.hasSession()).toBe(false));
    expect(purge).not.toHaveBeenCalled();
  });
});

describe("the freeze this device was told", () => {
  it("goes with the session it was told to, and no late answer brings it back", async () => {
    renderApp({ freeze: "HOLD" });
    await line();
    await act(async () => tokenStore.clear());
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));
    expect(readAccountFreeze(ACCOUNT)).toBeNull();
  });
});
