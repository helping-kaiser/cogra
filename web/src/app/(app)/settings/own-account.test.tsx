// SETTINGS AND THE WAYS OUT ACT ONLY AS THE ACCOUNT WHOSE FACTS THEY READ
// (SignOutConfirm.md:39-43). Another tab may sign a second account in between
// any two steps of a press. The device lock's engine is the real one here,
// over an in-memory slot for each account, against a server that remembers
// whose token each lock was issued to: a lock kept in the wrong slot is a key
// nobody can open again (auth.md "Device lock").

import { useApolloClient } from "@apollo/client/react";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { type ReactNode, useLayoutEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RestoreForm } from "@/app/(app)/restore/restore-form";
import { AccountFrozen } from "@/app/account-frozen";
import { discardDeviceLock, issueDeviceLock, releaseDeviceLock } from "@/lib/api/device-lock-api";
import type { Outcome } from "@/lib/api/outcome";
import { toBase64 } from "@/lib/crypto/bytes";
import { AccountDeletionProvider } from "@/lib/deletion/deletion-status";
import { createDeviceLockEngine, type DeviceLockEngine } from "@/lib/identity/device-lock";
import { restoreActor } from "@/lib/identity/restorer";
import type { HeldLock, IdentityStore, LockedRecord } from "@/lib/identity/store";
import { licenseName, type License } from "@/lib/license";
import { guardOf } from "@/lib/session/browser-guard";
import { useActiveAccountId } from "@/lib/session/provider";
import { createTokenStore, type TokenStore } from "@/lib/session/token-store";
import { accountFilterLevel, setAccountFilterLevel } from "@/lib/settings/sensitive-content";
import { signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { byNode } from "@/test/data-node";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeFlow } from "@/test/registration";
import { SettingsView } from "./settings-view";

const nav = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() },
  search: { value: "" },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  useSearchParams: () => new URLSearchParams(nav.search.value),
  usePathname: () => "/settings",
}));
vi.mock("@/lib/identity/restorer", () => ({ restoreActor: vi.fn(async () => ({ kind: "restored" })) }));
// The sealing's own bytes are `device-lock.test.ts`'s; whose lock seals what is ours.
vi.mock("@/lib/crypto/device-lock", () => ({
  importLockSecret: vi.fn(async () => ({})),
  sealLockRecord: vi.fn(async () => new Uint8Array(1)),
  openLockRecord: vi.fn(),
}));

const A = "acct-a";
const B = "acct-b";

// ---- the server --------------------------------------------------------------

/** Every mutation that arrived, with the account whose token it carried. */
let sent: (readonly [operation: string, as: string | null])[] = [];
/** The account each issued lock belongs to: the server's row. */
let issuedTo: Map<string, string | null>;
/** Tokens the server no longer honours. */
let dead: Set<string>;
/** What an operation does before it is answered; true refuses its token. */
let meanwhile: Map<string, () => boolean | void>;
let facts: Record<string, Record<string, unknown>>;

const tokenOf = (request: Request) => (request.headers.get("authorization") ?? "").replace(/^Bearer ?/, "");
const accountOf = (request: Request) => tokenOf(request).replace(/^(access|fresh)-/, "") || null;
const refused = () =>
  HttpResponse.json<{ data: null; errors: { message: string; extensions: { code: string } }[] }>({
    data: null,
    errors: [{ message: "no", extensions: { code: "UNAUTHENTICATED" } }],
  });
const says = (data: Record<string, unknown>) => HttpResponse.json<{ data: Record<string, unknown> }>({ data });

function factsOf(id: string, overrides: Record<string, unknown> = {}) {
  const session = (name: string, isCurrent: boolean) => ({
    __typename: "Session",
    id: `${id}-${name}`,
    deviceLabel: `${id} ${name}`,
    createdAt: "2026-12-01T00:00:00Z",
    lastUsedAt: null,
    isCurrent,
  });
  return {
    __typename: "User",
    id,
    handle: id,
    email: `${id}@example.org`,
    emailVerified: true,
    accountState: "MEMBER",
    actorPubkey: "pk",
    passwordChangedAt: null,
    keyBackupCreatedAt: null,
    pendingEmailChange: null,
    preferences: { __typename: "UserPreferences", defaultLicense: null, contentFilteringSeverityLevel: null },
    sessions: [session("here", true), session("phone", false)],
    ...overrides,
  };
}

/** Answers `operation` with `data`, once what the test does meanwhile is done. */
const answered = (operation: string, data: (as: string | null) => Record<string, unknown>) =>
  gqlLink.mutation(operation, ({ request }) => {
    sent.push([operation, accountOf(request)]);
    const refusedNow = meanwhile.get(operation)?.() === true;
    return refusedNow || dead.has(tokenOf(request)) ? refused() : says(data(accountOf(request)));
  });

const server = startMswServer(
  gqlLink.mutation("RefreshSession", ({ variables }) => {
    const id = String((variables.input as { refreshToken: string }).refreshToken).replace(/^refresh-/, "");
    return says({
      refreshSession: {
        __typename: "AuthPayload",
        auth: {
          __typename: "AuthSession",
          accessToken: `fresh-${id}`,
          refreshToken: `refresh-${id}`,
          user: { __typename: "User", id },
        },
        userErrors: [],
      },
    });
  }),
  gqlLink.query("SettingsAccount", ({ request }) =>
    dead.has(tokenOf(request)) ? refused() : says({ me: facts[accountOf(request) ?? ""] ?? null }),
  ),
  gqlLink.query("KeyBackupState", ({ request }) => {
    if (dead.has(tokenOf(request))) return refused();
    const me = facts[accountOf(request) ?? ""];
    return says({ me: { __typename: "User", id: me.id, keyBackupCreatedAt: me.keyBackupCreatedAt } });
  }),
  gqlLink.query("AccountDeletion", ({ request }) =>
    says({
      me: { __typename: "User", id: accountOf(request), accountFreeze: null, deletionPath: "BY_LINK", accountDeletion: null },
    }),
  ),
  answered("IssueDeviceLock", (as) => {
    const id = `lock-${issuedTo.size + 1}`;
    issuedTo.set(id, as);
    return {
      issueDeviceLock: {
        __typename: "IssueDeviceLockPayload",
        lock: { __typename: "DeviceLock", id, secret: toBase64(new Uint8Array(32).fill(7)) },
        userErrors: [],
      },
    };
  }),
  answered("DiscardDeviceLock", () => ({
    discardDeviceLock: { __typename: "DiscardDeviceLockPayload", ok: true, userErrors: [] },
  })),
  answered("RevokeSession", () => ({
    revokeSession: { __typename: "RevokeSessionPayload", session: { __typename: "Session", id: "s" }, userErrors: [] },
  })),
  answered("RevokeOtherSessions", () => ({
    revokeOtherSessions: { __typename: "RevokeSessionsPayload", revokedCount: 1, userErrors: [] },
  })),
  answered("SetPreferences", () => ({
    setPreferences: {
      __typename: "SetPreferencesPayload",
      preferences: { __typename: "UserPreferences", contentFilteringSeverityLevel: 0, defaultLicense: null },
      userErrors: [],
    },
  })),
);

const kept = {
  drafts: { clear: vi.fn(async () => {}) },
  seals: { forget: vi.fn(async () => {}) },
  carried: { forget: vi.fn(async () => {}) },
};

beforeEach(() => {
  sent = [];
  issuedTo = new Map();
  dead = new Set();
  meanwhile = new Map();
  facts = { [A]: factsOf(A), [B]: factsOf(B) };
  nav.search.value = "";
  nav.router.push.mockReset();
  nav.router.replace.mockReset();
  vi.mocked(restoreActor).mockClear();
  setAccountFilterLevel(null);
  kept.drafts.clear.mockClear();
});

// ---- the browser -------------------------------------------------------------

type Slot = { readonly key?: boolean; readonly forget?: boolean };

/** One slot for each account, answering for the active one as the real store does. */
function browserOf(tokens: TokenStore, slots: Record<string, Slot>) {
  const own = Object.fromEntries(
    Object.entries(slots).map(([account, { key = true, forget = true }]) => [
      account,
      fakeIdentityStore({ keyOnDevice: key, ephemeral: forget }),
    ]),
  );
  const held = new Map<string, HeldLock>();
  const sealed = new Map<string, { under: string | undefined; records: LockedRecord[] }>();
  const nobody = fakeIdentityStore();
  const active = () => own[tokens.activeAccountId() ?? ""] ?? nobody;
  const store = {
    ...nobody,
    actorKey: vi.fn(() => active().actorKey()),
    actorSeed: vi.fn(() => active().actorSeed()),
    setEphemeral: vi.fn((value: boolean) => active().setEphemeral(value)),
    isEphemeral: vi.fn(() => active().isEphemeral()),
    purgeIfEphemeral: vi.fn(() => active().purgeIfEphemeral()),
    isEphemeralFor: (account: string) => own[account].isEphemeral(),
    custodyOf: async () => ({ seed: new Uint8Array(32), hasActor: true, backupBlob: null, handshakes: [] }),
    lockIdOf: async (account: string) => held.get(account)?.id ?? null,
    heldLock: async (account: string) => held.get(account) ?? null,
    holdLock: async (account: string, lock: HeldLock) => {
      held.set(account, lock);
      return null;
    },
    dropLock: async (account: string) => {
      held.delete(account);
    },
    lockedSet: async (account: string) => sealed.get(account)?.records ?? null,
    commitLock: async (account: string, records: LockedRecord[]) => {
      sealed.set(account, { under: held.get(account)?.id, records });
      return true;
    },
  } satisfies IdentityStore;
  return { own, held, sealed, store };
}

/** The engine as `browser-guard.ts` ties it, over the test's slots. */
function useEngine(identity: IdentityStore): DeviceLockEngine {
  const client = useApolloClient();
  const [engine] = useState(() => {
    const guarded = <T,>(token: string | undefined, call: () => Promise<Outcome<T>>) =>
      token === undefined ? guardOf(client).run(call) : call();
    return createDeviceLockEngine({
      identity,
      drafts: { abandonPendingSaves: () => {} },
      idb: () => indexedDB,
      exclusive: (_account, fn) => fn(),
      api: {
        issue: (token) => guarded(token, () => issueDeviceLock(client, token)),
        release: (lock, password, token) => guarded(token, () => releaseDeviceLock(client, lock, password, token)),
        discard: (lock, token) => guarded(token, () => discardDeviceLock(client, lock, token)),
      },
    });
  });
  return engine;
}

function signedIn() {
  const tokens = createTokenStore();
  tokens.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  return tokens;
}

type Extra = {
  erase?: () => Promise<void>;
  leave?: (url: string) => void;
  forgetKept?: (account: string) => Promise<void>;
  /** Drawn beside the page. */
  beside?: ReactNode;
};

function Settings({ store, ...extra }: { store: IdentityStore } & Omit<Extra, "beside">) {
  return <SettingsView {...kept} {...extra} store={store} deviceLock={useEngine(store)} />;
}

function TickedRestore({ store }: { store: IdentityStore }) {
  return <RestoreForm store={store} deviceLock={useEngine(store)} />;
}

function renderSettings(slots: Record<string, Slot>, { beside, ...extra }: Extra = {}) {
  const tokens = signedIn();
  const browser = browserOf(tokens, slots);
  const { unmount } = renderWithProviders(
    <AccountDeletionProvider>
      <Settings store={browser.store} {...extra} />
      {beside}
    </AccountDeletionProvider>,
    { store: tokens },
  );
  return { tokens, unmount, ...browser };
}

async function openSettings(slots: Record<string, Slot> = { [A]: {}, [B]: {} }, extra?: Extra) {
  const browser = renderSettings(slots, extra);
  await waitFor(() => expect(screen.getByTestId("settings.credentials.email.value")).toHaveTextContent(`${A}@`));
  await settle();
  return browser;
}

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));
const click = (id: string) => fireEvent.click(screen.getByTestId(id));
const operations = () => sent.map(([operation]) => operation);

/** Another tab signs B in while `operation` is out, and the token it carried is refused. */
const refusedAsBSignsIn = (operation: string) =>
  meanwhile.set(operation, () => {
    // Once: B's own calls are answered.
    meanwhile.delete(operation);
    writeFromAnotherTab(B);
    return true;
  });

/** The second account is signed in, and nobody's key was sealed or cleared. */
function bothStand({ tokens, sealed, store }: ReturnType<typeof renderSettings>) {
  expect(tokens.activeAccountId()).toBe(B);
  expect(tokens.refreshToken()).toBe(`refresh-${B}`);
  expect([...sealed.keys()]).toEqual([]);
  expect(store.purgeIfEphemeral).not.toHaveBeenCalled();
}

/** The flag's write, held open until the test lets it land. */
function heldFlagWrite({ store, own }: ReturnType<typeof renderSettings>) {
  let land = () => {};
  store.setEphemeral.mockImplementationOnce(async (value) => {
    await own[A].setEphemeral(value);
    await new Promise<void>((resolve) => {
      land = resolve;
    });
  });
  return async () => {
    // The write is under way before it lands.
    await settle();
    await act(async () => land());
    await settle();
  };
}

// ---- the device lock -----------------------------------------------------------

describe("a device lock is issued as the account whose slot it goes into, or not at all", () => {
  async function raised() {
    const browser = await openSettings();
    click("settings.leaving.leave");
    await screen.findByTestId("settings.dialog.lock");
    await settle();
    return browser;
  }

  it("Sign out, keep them locked: a refused token is never asked again as the next account", async () => {
    const browser = await raised();
    refusedAsBSignsIn("IssueDeviceLock");
    click("settings.dialog.lock");
    await waitFor(() => expect(operations()).toContain("IssueDeviceLock"));
    await settle();
    expect(sent).toEqual([["IssueDeviceLock", A]]);
    expect(browser.held.has(A)).toBe(false);
    bothStand(browser);
    await waitFor(() => expect(screen.queryByTestId("settings.dialog")).toBeNull());
    expect(screen.getByTestId("settings.leaving.leave")).not.toHaveAttribute("aria-busy", "true");
  });

  it("Sign out, keep them locked: a change heard before the lock is asked for asks for none", async () => {
    const browser = await raised();
    click("settings.dialog.lock");
    switchInAnotherTab(B);
    await settle();
    expect(sent).toEqual([]);
    expect(browser.held.has(A)).toBe(false);
    bothStand(browser);
    expect(screen.queryByTestId("settings.dialog")).toBeNull();
  });

  it("Sign out, keep them locked: a change while the lock is answered revokes nothing and seals nothing", async () => {
    const browser = await raised();
    meanwhile.set("IssueDeviceLock", () => {
      writeFromAnotherTab(B);
    });
    click("settings.dialog.lock");
    await waitFor(() => expect(operations()).toContain("IssueDeviceLock"));
    await settle();
    expect(sent).toEqual([["IssueDeviceLock", A]]);
    // The lock kept in the first account's slot is its own.
    expect(issuedTo.get(browser.held.get(A)?.id ?? "")).toBe(A);
    bothStand(browser);
    expect(screen.queryByTestId("settings.dialog")).toBeNull();
    expect(screen.getByTestId("settings.leaving.leave")).not.toHaveAttribute("aria-busy", "true");
  });

  it("Sign out, keep them locked: one account's refused token is refreshed, and its set sealed", async () => {
    const browser = await raised();
    dead.add(`access-${A}`);
    click("settings.dialog.lock");
    await waitFor(() => expect(browser.tokens.activeAccountId()).toBeNull());
    await settle();
    expect(issuedTo.get(browser.sealed.get(A)?.under ?? "")).toBe(A);
    expect(operations().filter((operation) => operation === "RevokeSession")).toHaveLength(1);
  });

  it("the forget switch: a refused token is never asked again as the next account", async () => {
    const browser = await openSettings({ [A]: { forget: false }, [B]: { forget: false } });
    refusedAsBSignsIn("IssueDeviceLock");
    click("settings.leaving.forget");
    await waitFor(() => expect(operations()).toContain("IssueDeviceLock"));
    await settle();
    expect(sent).toEqual([["IssueDeviceLock", A]]);
    expect(browser.held.size).toBe(0);
    expect(await browser.own[B].isEphemeral()).toBe(false);
    bothStand(browser);
  });

  it("the forget switch: a change while its flag is written asks for no lock for the next account", async () => {
    const browser = await openSettings({ [A]: { forget: false }, [B]: { forget: false } });
    const land = heldFlagWrite(browser);
    click("settings.leaving.forget");
    switchInAnotherTab(B);
    await land();
    expect(sent).toEqual([]);
    expect(browser.held.size).toBe(0);
    bothStand(browser);
  });

  it("the forget switch turned off: a change while its flag is written gives up no lock of the next account's", async () => {
    const browser = await openSettings();
    browser.held.set(B, { id: "lock-b", key: {} as CryptoKey });
    const land = heldFlagWrite(browser);
    click("settings.leaving.forget");
    switchInAnotherTab(B);
    await land();
    expect(sent).toEqual([]);
    expect(browser.held.get(B)?.id).toBe("lock-b");
  });

  it("a ticked restore: a refused token is never asked again as the next account", async () => {
    const tokens = signedIn();
    const browser = browserOf(tokens, { [A]: { key: false }, [B]: {} });
    renderWithProviders(<TickedRestore store={browser.store} />, { store: tokens, flow: fakeFlow().flow });
    fireEvent.click(screen.getByLabelText(/don't remember this account/i));
    fireEvent.change(screen.getByTestId("restore_code"), { target: { value: "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE" } });
    refusedAsBSignsIn("IssueDeviceLock");
    click("restore_submit");
    await waitFor(() => expect(operations()).toContain("IssueDeviceLock"));
    await settle();
    expect(sent).toEqual([["IssueDeviceLock", A]]);
    expect(browser.held.size).toBe(0);
    expect(restoreActor).not.toHaveBeenCalled();
    expect(tokens.activeAccountId()).toBe(B);
  });
});

// ---- the sign-out under a legal hold ----------------------------------------------

describe("Sign out under a legal hold ends its presser's session alone", () => {
  function underHold() {
    const tokens = signedIn();
    renderWithProviders(
      <AccountDeletionProvider>
        <AccountFrozen freeze="HOLD" />
      </AccountDeletionProvider>,
      { store: tokens },
    );
    return tokens;
  }
  const standsAsB = (tokens: TokenStore) => {
    expect(tokens.activeAccountId()).toBe(B);
    expect(tokens.refreshToken()).toBe(`refresh-${B}`);
    expect(screen.getByTestId("frozen.leave")).not.toHaveAttribute("aria-disabled");
  };

  it("sends nothing and clears nothing for a press made before this tab hears of the change", async () => {
    const tokens = underHold();
    const hear = writeFromAnotherTab(B);
    click("frozen.leave");
    await settle();
    hear();
    await settle();
    expect(sent).toEqual([]);
    standsAsB(tokens);
  });

  it("is never sent again as the account that came after", async () => {
    const tokens = underHold();
    refusedAsBSignsIn("RevokeSession");
    click("frozen.leave");
    await waitFor(() => expect(operations()).toContain("RevokeSession"));
    await settle();
    expect(sent).toEqual([["RevokeSession", A]]);
    standsAsB(tokens);
  });

  it("leaves the session of an account that signed in while it was out", async () => {
    const tokens = underHold();
    meanwhile.set("RevokeSession", () => switchInAnotherTab(B));
    click("frozen.leave");
    await waitFor(() => expect(sent).toEqual([["RevokeSession", A]]));
    await settle();
    standsAsB(tokens);
  });
});

// ---- the session rows ----------------------------------------------------------------

const secondSession = () => within(screen.getByTestId(byNode("settings.sessions.session", "2")));

describe.each([
  {
    name: "Sign out everywhere else",
    operation: "RevokeOtherSessions",
    press: () => click("settings.sessions.elsewhere"),
    said: "Signed out everywhere else.",
    retry: () => "settings-elsewhere-retry",
  },
  {
    name: "Revoke on one session",
    operation: "RevokeSession",
    press: () => fireEvent.click(secondSession().getByTestId("settings.sessions.session.revoke")),
    said: `Signed out of ${A} phone.`,
    retry: (account: string) => `settings-session-${account}-phone-retry`,
  },
])("$name is its presser's", ({ operation, press, said, retry }) => {
  it("sends nothing for a press made before this tab hears of the change", async () => {
    await openSettings();
    writeFromAnotherTab(B);
    press();
    await settle();
    expect(sent).toEqual([]);
  });

  it("is never sent again as the account that came after, nor said to it", async () => {
    await openSettings();
    refusedAsBSignsIn(operation);
    press();
    await waitFor(() => expect(operations()).toContain(operation));
    await settle();
    expect(sent).toEqual([[operation, A]]);
    expect(screen.queryByText(said)).toBeNull();
    expect(screen.queryByTestId(retry(A))).toBeNull();
    expect(screen.queryByTestId(retry(B))).toBeNull();
  });

  it("taken late, says nothing to the next account and leaves its rows", async () => {
    await openSettings();
    meanwhile.set(operation, () => switchInAnotherTab(B));
    press();
    await waitFor(() => expect(sent).toEqual([[operation, A]]));
    await settle();
    expect(screen.queryByText(said)).toBeNull();
    expect(screen.getByText(`${B} phone`)).toBeInTheDocument();
  });

  it("SignOutConfirm.md:43 failed, its Retry stands under its presser alone and is there again", async () => {
    server.use(gqlLink.mutation(operation, () => HttpResponse.error()));
    await openSettings();
    press();
    await screen.findByTestId(retry(A));
    switchInAnotherTab(B);
    await settle();
    expect(screen.queryByTestId(retry(A))).toBeNull();
    expect(screen.queryByTestId(retry(B))).toBeNull();
    switchInAnotherTab(A);
    expect(await screen.findByTestId(retry(A))).toBeInTheDocument();
  });
});

// ---- the facts ---------------------------------------------------------------------------

describe("Settings reads its facts again when the account changes, and decides on no other's", () => {
  it("shows the next account's own license, sessions, address and forget choice", async () => {
    const logged: License = { attribution: 0.5, provenance: 1 };
    facts[B] = factsOf(B, {
      preferences: {
        __typename: "UserPreferences",
        defaultLicense: { __typename: "License", ...logged },
        contentFilteringSeverityLevel: null,
      },
    });
    await openSettings({ [A]: { forget: true }, [B]: { forget: false } });
    expect(screen.getByTestId("settings.leaving.forget")).toHaveAttribute("aria-checked", "true");
    switchInAnotherTab(B);
    await waitFor(() => expect(screen.getByTestId("settings.credentials.email.value")).toHaveTextContent(`${B}@`));
    expect(screen.getByTestId("settings.writing.license.value")).toHaveTextContent(licenseName(logged));
    expect(screen.getByText(`${B} phone`)).toBeInTheDocument();
    expect(screen.queryByText(`${A} phone`)).toBeNull();
    expect(screen.getByTestId("settings.leaving.forget")).toHaveAttribute("aria-checked", "false");
  });

  const FIRST: readonly (readonly [string, Slot, string | null])[] = [
    ["had no key here", { key: false, forget: true }, null],
    ["was remembered here", { key: true, forget: false }, null],
    ["was backed up", { key: true, forget: true }, "2026-08-12T10:00:00Z"],
  ];
  it.each(FIRST)("asks for the only copy of the next account's key where the first %s", async (_, first, backup) => {
    facts[A] = factsOf(A, { keyBackupCreatedAt: backup });
    const browser = await openSettings({ [A]: first, [B]: { key: true, forget: true } });
    switchInAnotherTab(B);
    await settle();
    click("settings.leaving.leave");
    expect(await screen.findByText("Sign out without a backup?")).toBeInTheDocument();
    await settle();
    expect(sent).toEqual([]);
    bothStand(browser);
  });

  it("a press before the next account's own answers waits for them", async () => {
    const browser = await openSettings({ [A]: { forget: false }, [B]: { key: true, forget: true } });
    let answer = () => {};
    const read = new Promise<void>((resolve) => {
      answer = resolve;
    });
    browser.store.isEphemeral.mockImplementation(async () => {
      await read;
      return true;
    });
    switchInAnotherTab(B);
    await settle();
    click("settings.leaving.leave");
    await settle();
    expect(sent).toEqual([]);
    expect(screen.queryByTestId("settings.dialog")).toBeNull();
    bothStand(browser);
    await act(async () => answer());
    expect(await screen.findByText("Sign out without a backup?")).toBeInTheDocument();
  });

  it("a forget press before the next account's own choice is read turns that choice, not the first's", async () => {
    const browser = await openSettings({ [A]: { forget: false }, [B]: { forget: true } });
    let answer = () => {};
    const read = new Promise<void>((resolve) => {
      answer = resolve;
    });
    browser.store.isEphemeral.mockImplementation(async () => {
      await read;
      return browser.own[B].isEphemeral();
    });
    switchInAnotherTab(B);
    await settle();
    click("settings.leaving.forget");
    await settle();
    expect(browser.store.setEphemeral).not.toHaveBeenCalled();
    await act(async () => answer());
    await settle();
    expect(browser.store.setEphemeral.mock.calls).toEqual([[false]]);
    expect(await browser.own[B].isEphemeral()).toBe(false);
    expect(await browser.own[A].isEphemeral()).toBe(false);
    expect(screen.getByTestId("settings.leaving.forget")).toHaveAttribute("aria-checked", "false");
    expect(operations()).not.toContain("IssueDeviceLock");
  });

  it("the ordinary frozen screen asks for the next account's key too", async () => {
    const tokens = signedIn();
    const browser = browserOf(tokens, { [A]: { key: false, forget: true }, [B]: { key: true, forget: true } });
    renderWithProviders(
      <AccountDeletionProvider>
        <AccountFrozen freeze="ORDINARY" store={browser.store} {...kept} />
      </AccountDeletionProvider>,
      { store: tokens },
    );
    await settle();
    switchInAnotherTab(B);
    await settle();
    click("frozen.leave");
    expect(await screen.findByText("Sign out without a backup?")).toBeInTheDocument();
    expect(sent).toEqual([]);
    expect(browser.store.purgeIfEphemeral).not.toHaveBeenCalled();
    expect(tokens.activeAccountId()).toBe(B);
  });

  it("a subpage's return is never said to the account that came after", async () => {
    nav.search.value = "done=password";
    server.use(
      gqlLink.query("SettingsAccount", ({ request }) =>
        accountOf(request) === A ? HttpResponse.error() : says({ me: facts[B] }),
      ),
    );
    renderSettings({ [A]: {}, [B]: {} });
    await settle();
    switchInAnotherTab(B);
    await settle();
    expect(screen.queryByText(/Password changed/)).toBeNull();
  });
});

// ---- two saves of the default license -----------------------------------------------------

describe("only the default license's latest press lays its result", () => {
  const LOGGED: License = { attribution: 0.5, provenance: 1 };
  const CREDITED: License = { attribution: 0.5, provenance: 0 };
  const reads = () => screen.getByTestId("settings.writing.license.value").textContent;

  /** Two picks saved one after the other, both still out; answers each. */
  async function twice() {
    const answers: ((reply: "taken" | "lost") => Promise<void>)[] = [];
    server.use(
      gqlLink.mutation("SetPreferences", async ({ variables }) => {
        const { defaultLicense } = variables.input as { defaultLicense: License };
        const reply = await new Promise<"taken" | "lost">((resolve) => {
          answers.push(async (as) => {
            resolve(as);
            await settle();
          });
        });
        if (reply === "lost") return HttpResponse.error();
        return says({
          setPreferences: {
            __typename: "SetPreferencesPayload",
            preferences: {
              __typename: "UserPreferences",
              contentFilteringSeverityLevel: null,
              defaultLicense: { __typename: "License", ...defaultLicense },
            },
            userErrors: [],
          },
        });
      }),
    );
    await openSettings();
    const pick = (axis: string, tier: string) =>
      fireEvent.click(
        screen.getByTestId(byNode(`settings.licenseSheet.${axis}.tier`, tier)).querySelector("input") as HTMLInputElement,
      );
    click("settings.writing.license");
    pick("credit", "2");
    pick("record", "3");
    click("settings.licenseSheet.foot.done");
    await waitFor(() => expect(answers).toHaveLength(1));
    click("settings.writing.license");
    pick("record", "1");
    click("settings.licenseSheet.foot.done");
    await waitFor(() => expect(answers).toHaveLength(2));
    expect(reads()).toBe(licenseName(CREDITED));
    return answers;
  }

  it("the first failing after the second was taken changes nothing", async () => {
    const [first, second] = await twice();
    await second("taken");
    await first("lost");
    expect(reads()).toBe(licenseName(CREDITED));
    expect(screen.queryByTestId("settings-license-retry")).toBeNull();
  });

  it("the second failing before the first was taken reads what the first saved, its own line standing", async () => {
    const [first, second] = await twice();
    await second("lost");
    expect(reads()).toBe("Public domain");
    await first("taken");
    expect(reads()).toBe(licenseName(LOGGED));
    expect(screen.getByTestId("settings-license-retry")).toBeInTheDocument();
  });

  it("the second failing puts back what the first saved", async () => {
    const [first, second] = await twice();
    await first("taken");
    await second("lost");
    expect(reads()).toBe(licenseName(LOGGED));
    expect(screen.getByTestId("settings-license-retry")).toBeInTheDocument();
  });

  it("both failing put back what the server holds", async () => {
    const [first, second] = await twice();
    await first("lost");
    await second("lost");
    expect(reads()).toBe("Public domain");
    expect(screen.getByTestId("settings-license-retry")).toBeInTheDocument();
  });

  /** Each pick saved while the ones before it are still out; answers each. */
  async function saved(picks: readonly License[]) {
    const answers: ((reply: "taken" | "lost" | "refused") => Promise<void>)[] = [];
    server.use(
      gqlLink.mutation("SetPreferences", async ({ variables }) => {
        const { defaultLicense } = variables.input as { defaultLicense: License };
        const reply = await new Promise<"taken" | "lost" | "refused">((resolve) => {
          answers.push(async (as) => {
            resolve(as);
            await settle();
          });
        });
        if (reply === "lost") return HttpResponse.error();
        if (reply === "refused") return refused();
        return says({
          setPreferences: {
            __typename: "SetPreferencesPayload",
            preferences: {
              __typename: "UserPreferences",
              contentFilteringSeverityLevel: null,
              defaultLicense: { __typename: "License", ...defaultLicense },
            },
            userErrors: [],
          },
        });
      }),
    );
    await openSettings();
    const pick = (axis: string, value: number) =>
      fireEvent.click(
        screen
          .getByTestId(byNode(`settings.licenseSheet.${axis}.tier`, String(value * 2 + 1)))
          .querySelector("input") as HTMLInputElement,
      );
    for (const [index, { attribution, provenance }] of picks.entries()) {
      click("settings.writing.license");
      pick("credit", attribution);
      pick("record", provenance);
      click("settings.licenseSheet.foot.done");
      await waitFor(() => expect(answers).toHaveLength(index + 1));
    }
    return answers;
  }

  const THIRD: License = { attribution: 1, provenance: 0.5 };

  // The first two are taken, the third never: whatever arrives when, the
  // server holds the second.
  it.each(["012", "021", "102", "120", "201", "210"])(
    "three saves, the newest lost, answered in the order %s: the row reads the second",
    async (order) => {
      const answers = await saved([LOGGED, CREDITED, THIRD]);
      for (const at of order) await answers[Number(at)](at === "2" ? "lost" : "taken");
      expect(reads()).toBe(licenseName(CREDITED));
      expect(screen.getByTestId("settings-license-retry")).toBeInTheDocument();
    },
  );

  it("three saves, the newest taken first: neither older answer changes the row", async () => {
    const answers = await saved([LOGGED, CREDITED, THIRD]);
    for (const at of [2, 0, 1]) await answers[at]("taken");
    expect(reads()).toBe(licenseName(THIRD));
    expect(screen.queryByTestId("settings-license-retry")).toBeNull();
  });

  it("a refused token never sends an older save again behind a newer one", async () => {
    const answers = await saved([LOGGED, CREDITED]);
    await answers[1]("taken");
    await answers[0]("refused");
    expect(answers).toHaveLength(2);
    expect(reads()).toBe(licenseName(CREDITED));
    expect(screen.queryByTestId("settings-license-retry")).toBeNull();
  });

  it("a save taken while its account is read again outlasts what that read had seen", async () => {
    const [first] = await saved([LOGGED]);
    let land = () => {};
    server.use(
      gqlLink.query("SettingsAccount", async ({ request }) => {
        const as = accountOf(request) ?? "";
        if (as === A) await new Promise<void>((resolve) => (land = resolve));
        return says({ me: facts[as] });
      }),
    );
    switchInAnotherTab(B);
    await waitFor(() => expect(screen.getByTestId("settings.credentials.email.value")).toHaveTextContent(`${B}@`));
    switchInAnotherTab(A);
    await settle();
    await first("taken");
    await act(async () => land());
    await waitFor(() => expect(screen.getByTestId("settings.credentials.email.value")).toHaveTextContent(`${A}@`));
    expect(reads()).toBe(licenseName(LOGGED));
  });
});

// ---- a save over a default the page never read ---------------------------------------------

describe("a license pressed before the account's own default is read is not saved", () => {
  const unread = () => server.use(gqlLink.query("SettingsAccount", () => new Promise<never>(() => {})));
  // SettingsLicense.md:13: the sheet opens on the account's own default, or not at all.
  const pressRow = async () => {
    click("settings.writing.license");
    expect(screen.queryByTestId("settings.licenseSheet")).toBeNull();
    await settle();
  };

  it("on a page whose read is still out", async () => {
    unread();
    renderSettings({ [A]: {}, [B]: {} });
    await settle();
    await pressRow();
    expect(sent).toEqual([]);
  });

  it("after a change of account, while the next one's read is out", async () => {
    await openSettings();
    unread();
    switchInAnotherTab(B);
    await pressRow();
    expect(sent).toEqual([]);
  });

  it("on a page whose read failed", async () => {
    server.use(gqlLink.query("SettingsAccount", () => HttpResponse.error()));
    renderSettings({ [A]: {}, [B]: {} });
    await screen.findByTestId("settings-read-failed");
    await pressRow();
    expect(sent).toEqual([]);
  });

  it("pressed too early, then again once the read landed: it opens on what the account holds", async () => {
    const own: License = { attribution: 0.5, provenance: 1 };
    facts[A] = factsOf(A, {
      preferences: {
        __typename: "UserPreferences",
        defaultLicense: { __typename: "License", ...own },
        contentFilteringSeverityLevel: null,
      },
    });
    let land = () => {};
    server.use(
      gqlLink.query("SettingsAccount", async () => {
        await new Promise<void>((resolve) => (land = resolve));
        return says({ me: facts[A] });
      }),
    );
    renderSettings({ [A]: {}, [B]: {} });
    await settle();
    await pressRow();
    await act(async () => land());
    await screen.findByTestId("settings.writing.license.value");
    expect(screen.queryByTestId("settings.licenseSheet")).toBeNull();
    click("settings.writing.license");
    expect(screen.getByTestId("settings.licenseSheet.foot.summary")).toHaveTextContent(licenseName(own));
  });
});

describe("a license save that did not go through keeps its line and Retry until one does", () => {
  const taken = answered("SetPreferences", () => ({
    setPreferences: {
      __typename: "SetPreferencesPayload",
      preferences: { __typename: "UserPreferences", contentFilteringSeverityLevel: null, defaultLicense: null },
      userErrors: [],
    },
  }));
  const pickCredit = () =>
    fireEvent.click(
      screen.getByTestId(byNode("settings.licenseSheet.credit.tier", "2")).querySelector("input") as HTMLInputElement,
    );
  const CREDITED = licenseName({ attribution: 0.5, provenance: 0 });

  /** A's save is lost, B signs in, and A returns with every read of its own left to `readOfA`. */
  async function returned(readOfA: () => Promise<boolean>) {
    server.use(gqlLink.mutation("SetPreferences", () => HttpResponse.error()));
    await openSettings();
    click("settings.writing.license");
    pickCredit();
    click("settings.licenseSheet.foot.done");
    await screen.findByTestId("settings-license-retry");
    switchInAnotherTab(B);
    await waitFor(() => expect(screen.getByTestId("settings.credentials.email.value")).toHaveTextContent(`${B}@`));
    server.use(
      taken,
      gqlLink.query("SettingsAccount", async ({ request }) => {
        const as = accountOf(request) ?? "";
        return as !== A || (await readOfA()) ? says({ me: facts[as] }) : HttpResponse.error();
      }),
    );
    switchInAnotherTab(A);
    await screen.findByTestId("settings-license-retry");
    await settle();
  }

  /** Reads of A held until the test lets them all through. */
  function heldReads() {
    const waiting: (() => void)[] = [];
    return {
      read: async () => {
        await new Promise<void>((resolve) => waiting.push(resolve));
        return true;
      },
      land: () => act(async () => waiting.splice(0).forEach((through) => through())),
    };
  }

  it("the returning account's Retry, before it is read again, waits for that read and then sends", async () => {
    const reads = heldReads();
    await returned(reads.read);
    click("settings-license-retry");
    await settle();
    expect(sent).toEqual([]);
    expect(screen.getByTestId("settings-license-retry")).toBeInTheDocument();
    await reads.land();
    await waitFor(() => expect(sent).toEqual([["SetPreferences", A]]));
    await waitFor(() => expect(screen.queryByTestId("settings-license-retry")).toBeNull());
    expect(screen.getByTestId("settings.writing.license.value")).toHaveTextContent(CREDITED);
  });

  it("the returning account's Retry, its read failed, reads again at each press", async () => {
    let reachable = false;
    await returned(async () => reachable);
    await screen.findByTestId("settings-read-failed");
    click("settings-license-retry");
    await settle();
    expect(sent).toEqual([]);
    expect(screen.getByTestId("settings-license-retry")).toBeInTheDocument();
    reachable = true;
    click("settings-license-retry");
    await waitFor(() => expect(sent).toEqual([["SetPreferences", A]]));
    await waitFor(() => expect(screen.queryByTestId("settings-license-retry")).toBeNull());
    expect(screen.queryByTestId("settings-read-failed")).toBeNull();
    expect(screen.getByTestId("settings.writing.license.value")).toHaveTextContent(CREDITED);
  });

  it("the returning account's Retry, overtaken by the next account, sends nothing and stands again", async () => {
    const reads = heldReads();
    await returned(reads.read);
    click("settings-license-retry");
    await settle();
    switchInAnotherTab(B);
    await reads.land();
    await settle();
    expect(sent).toEqual([]);
    expect(screen.queryByTestId("settings-license-retry")).toBeNull();
    switchInAnotherTab(A);
    expect(await screen.findByTestId("settings-license-retry")).toBeInTheDocument();
  });

  it("a Done pressed before this tab hears of the next account keeps its line for its presser", async () => {
    await openSettings();
    click("settings.writing.license");
    pickCredit();
    const hear = writeFromAnotherTab(B);
    click("settings.licenseSheet.foot.done");
    hear();
    await settle();
    expect(sent).toEqual([]);
    expect(screen.queryByTestId("settings-license-retry")).toBeNull();
    switchInAnotherTab(A);
    expect(await screen.findByTestId("settings-license-retry")).toBeInTheDocument();
  });
});

// ---- a pick that cannot be sent is its sheet's opener's ----------------------------------------

describe("a license picked in one account's sheet is filed under that account alone", () => {
  const LOGGED: License = { attribution: 0.5, provenance: 1 };
  const CREDITED: License = { attribution: 0.5, provenance: 0 };
  const pick = ({ attribution, provenance }: License) => {
    for (const [axis, value] of [["credit", attribution], ["record", provenance]] as const) {
      fireEvent.click(
        screen
          .getByTestId(byNode(`settings.licenseSheet.${axis}.tier`, String(value * 2 + 1)))
          .querySelector("input") as HTMLInputElement,
      );
    }
  };

  /** Every license that arrived, with its sender; the first `out` of them answered by the test. */
  function licenses(out = 0) {
    const arrived: (readonly [as: string | null, license: License])[] = [];
    const answers: ((reply: "taken" | "lost") => Promise<void>)[] = [];
    server.use(
      gqlLink.mutation("SetPreferences", async ({ request, variables }) => {
        const { attribution, provenance } = (variables.input as { defaultLicense: License }).defaultLicense;
        arrived.push([accountOf(request), { attribution, provenance }]);
        const reply =
          arrived.length > out
            ? "taken"
            : await new Promise<"taken" | "lost">((resolve) => {
                answers.push(async (as) => {
                  resolve(as);
                  await settle();
                });
              });
        if (reply === "lost") return HttpResponse.error();
        return says({
          setPreferences: {
            __typename: "SetPreferencesPayload",
            preferences: { __typename: "UserPreferences", contentFilteringSeverityLevel: null, defaultLicense: null },
            userErrors: [],
          },
        });
      }),
    );
    return { arrived, answers };
  }

  /** Nothing stands under the account signed in now; A returns, and its Retry sends `license` as A. */
  async function standsUnderA(arrived: ReturnType<typeof licenses>["arrived"], license: License) {
    const before = arrived.length;
    await settle();
    expect(screen.queryByTestId("settings-license-retry")).toBeNull();
    switchInAnotherTab(A);
    await screen.findByTestId("settings-license-retry");
    await waitFor(() => expect(screen.getByTestId("settings.credentials.email.value")).toHaveTextContent(`${A}@`));
    click("settings-license-retry");
    await waitFor(() => expect(arrived.slice(before)).toEqual([[A, license]]));
  }

  /**
   * Presses Done in the very commit that draws B, and tells whether one stood
   * there. A layout effect runs before any effect could close the sheet, so
   * finding none proves that A's sheet leaves in that same commit.
   */
  function DoneAsBIsDrawn({ found }: { found: (done: boolean) => void }) {
    const account = useActiveAccountId();
    useLayoutEffect(() => {
      if (account !== B) return;
      const done = screen.queryByTestId("settings.licenseSheet.foot.done");
      found(done !== null);
      done?.click();
    }, [account, found]);
    return null;
  }

  it("SignOutConfirm.md:39 no Done stands as the next account is drawn, and the pick goes with its sheet", async () => {
    const { arrived } = licenses();
    const found = vi.fn<(done: boolean) => void>();
    await openSettings(undefined, { beside: <DoneAsBIsDrawn found={found} /> });
    click("settings.writing.license");
    pick(CREDITED);
    switchInAnotherTab(B);
    await settle();
    expect(found.mock.calls).toEqual([[false]]);
    expect(screen.queryByTestId("settings.licenseSheet")).toBeNull();
    expect(screen.queryByTestId("settings-license-retry")).toBeNull();
    switchInAnotherTab(A);
    await waitFor(() => expect(screen.getByTestId("settings.credentials.email.value")).toHaveTextContent(`${A}@`));
    await settle();
    expect(screen.queryByTestId("settings-license-retry")).toBeNull();
    expect(arrived).toEqual([]);
  });

  it("a Done after the opener's session ended, the next account unheard, is not lost", async () => {
    const { arrived } = licenses();
    await openSettings();
    click("settings.writing.license");
    pick(CREDITED);
    signOutInAnotherTab();
    const hear = writeFromAnotherTab(B);
    click("settings.licenseSheet.foot.done");
    hear();
    await standsUnderA(arrived, CREDITED);
  });

  it("SignOutConfirm.md:39 a sheet pressed open as the next account is heard is not drawn over that account's page", async () => {
    facts[A] = factsOf(A, {
      preferences: {
        __typename: "UserPreferences",
        defaultLicense: { __typename: "License", ...LOGGED },
        contentFilteringSeverityLevel: null,
      },
    });
    const { arrived } = licenses();
    await openSettings();
    const hear = writeFromAnotherTab(B);
    act(() => {
      screen.getByTestId("settings.writing.license").click();
      hear();
    });
    await waitFor(() => expect(screen.getByTestId("settings.credentials.email.value")).toHaveTextContent(`${B}@`));
    await settle();
    expect(screen.queryByTestId("settings.licenseSheet")).toBeNull();
    expect(screen.getByTestId("settings.writing.license")).toHaveFocus();
    expect(screen.queryByTestId("settings-license-retry")).toBeNull();
    switchInAnotherTab(A);
    await waitFor(() => expect(screen.getByTestId("settings.credentials.email.value")).toHaveTextContent(`${A}@`));
    await settle();
    expect(screen.queryByTestId("settings.licenseSheet")).toBeNull();
    expect(screen.queryByTestId("settings-license-retry")).toBeNull();
    expect(screen.getByTestId("settings.writing.license.value")).toHaveTextContent(licenseName(LOGGED));
    click("settings.writing.license");
    expect(screen.getByTestId("settings.licenseSheet.foot.summary")).toHaveTextContent(licenseName(LOGGED));
    expect(arrived).toEqual([]);
  });

  it.each([
    ["lost", "under the next account"],
    ["lost", "once the presser is back"],
    ["taken", "once the presser is back"],
  ] as const)("an older save %s %s leaves the later pick its line", async (reply, when) => {
    const { arrived, answers } = licenses(1);
    await openSettings();
    click("settings.writing.license");
    pick(LOGGED);
    click("settings.licenseSheet.foot.done");
    await waitFor(() => expect(answers).toHaveLength(1));
    click("settings.writing.license");
    pick(CREDITED);
    const hear = writeFromAnotherTab(B);
    click("settings.licenseSheet.foot.done");
    hear();
    if (when === "once the presser is back") {
      await settle();
      switchInAnotherTab(A);
      await waitFor(() => expect(screen.getByTestId("settings.credentials.email.value")).toHaveTextContent(`${A}@`));
      await answers[0](reply);
      // The row reads what the server holds, the line keeps what was picked last.
      expect(screen.getByTestId("settings.writing.license.value")).toHaveTextContent(
        reply === "taken" ? licenseName(LOGGED) : "Public domain",
      );
      switchInAnotherTab(B);
    } else await answers[0](reply);
    await standsUnderA(arrived, CREDITED);
  });
});

// ---- presses before this device has answered ------------------------------------------------

describe("a press before this browser's own answers", () => {
  /** B signed in with a key nobody backed up, its forget choice unread until `answer`. */
  async function unreadChoice(extra?: Extra) {
    const browser = await openSettings({ [A]: {}, [B]: { key: true, forget: false } }, extra);
    let answer = () => {};
    const read = new Promise<void>((resolve) => {
      answer = resolve;
    });
    browser.store.isEphemeral.mockImplementation(async () => {
      await read;
      return browser.own[B].isEphemeral();
    });
    switchInAnotherTab(B);
    await settle();
    return {
      ...browser,
      answer: async () => {
        await act(async () => answer());
        await settle();
      },
    };
  }

  it("the forget switch, then Sign out: the choice holds, and the only copy is asked for", async () => {
    const browser = await unreadChoice();
    click("settings.leaving.forget");
    click("settings.leaving.leave");
    await browser.answer();
    expect(await browser.own[B].isEphemeral()).toBe(true);
    expect(await screen.findByText("Sign out without a backup?")).toBeInTheDocument();
    expect(operations()).not.toContain("RevokeSession");
    expect(browser.tokens.activeAccountId()).toBe(B);
  });

  it("the forget switch, then the page left: the choice holds", async () => {
    const browser = await unreadChoice();
    click("settings.leaving.forget");
    browser.unmount();
    await browser.answer();
    expect(await browser.own[B].isEphemeral()).toBe(true);
  });

  it("the forget switch twice: both presses land, in their order", async () => {
    const browser = await unreadChoice();
    click("settings.leaving.forget");
    click("settings.leaving.forget");
    await browser.answer();
    expect(browser.store.setEphemeral.mock.calls).toEqual([[true], [false]]);
    expect(screen.getByTestId("settings.leaving.forget")).toHaveAttribute("aria-checked", "false");
  });

  it("the forget switch, then Erase everything: the choice is written before the erase, never behind it", async () => {
    const ran: string[] = [];
    const erase = vi.fn(async () => {
      ran.push("erase");
    });
    const browser = await unreadChoice({ erase, leave: vi.fn() });
    browser.store.setEphemeral.mockImplementation(async () => {
      ran.push("choice");
    });
    click("settings.leaving.forget");
    click("settings.clearing.erase");
    click("settings.dialog.erase");
    await settle();
    await browser.answer();
    await waitFor(() => expect(erase).toHaveBeenCalled());
    expect(ran).toEqual(["choice", "erase"]);
  });

  it.each([
    ["Sign out", false],
    ["the forget switch, then Sign out", true],
  ])("%s: a browser that never answers does not keep the reader signed in", async (_name, early) => {
    const browser = await unreadChoice();
    if (early) click("settings.leaving.forget");
    click("settings.leaving.leave");
    await settle();
    expect(sent).toEqual([]);
    await waitFor(() => expect(browser.tokens.activeAccountId()).toBeNull(), { timeout: 5_000 });
    expect(sent).toEqual([["RevokeSession", B]]);
    expect(browser.store.purgeIfEphemeral).not.toHaveBeenCalled();
  }, 10_000);

  it("Sign out: a session ended meanwhile is not read as a browser without the key", async () => {
    const forgetKept = vi.fn(async () => {});
    const browser = await openSettings({ [A]: {}, [B]: { key: true, forget: true } }, { forgetKept });
    let answer = () => {};
    const read = new Promise<void>((resolve) => {
      answer = resolve;
    });
    browser.store.actorKey.mockImplementation(async () => {
      await read;
      return browser.tokens.activeAccountId() === null ? null : browser.own[B].actorKey();
    });
    switchInAnotherTab(B);
    await settle();
    click("settings.leaving.leave");
    signOutInAnotherTab();
    await act(async () => answer());
    await settle();
    expect(forgetKept).not.toHaveBeenCalled();
    expect(kept.drafts.clear).not.toHaveBeenCalled();
    expect(operations()).not.toContain("RevokeSession");
  });

  /** Every read of `account`'s forget choice, held until the test lets it through, oldest first. */
  function heldReads({ store, own }: ReturnType<typeof renderSettings>, account: string) {
    const waiting: (() => void)[] = [];
    store.isEphemeral.mockImplementation(async () => {
      await new Promise<void>((resolve) => waiting.push(resolve));
      return own[account].isEphemeral();
    });
    return {
      asked: () => waiting.length,
      async next() {
        const through = waiting.shift();
        await act(async () => through?.());
        await settle();
      },
    };
  }

  it("the forget switch, then Sign out once the page's own read says off: the press is still waited for", async () => {
    const browser = await openSettings({ [A]: {}, [B]: { key: true, forget: false } });
    const reads = heldReads(browser, B);
    switchInAnotherTab(B);
    await settle();
    click("settings.leaving.forget");
    await settle();
    // The page's own read, and the press's behind it.
    expect(reads.asked()).toBe(2);
    await reads.next();
    click("settings.leaving.leave");
    await settle();
    expect(sent).toEqual([]);
    while (reads.asked() > 0) await reads.next();
    expect(await screen.findByText("Sign out without a backup?")).toBeInTheDocument();
    expect(await browser.own[B].isEphemeral()).toBe(true);
    expect(operations()).not.toContain("RevokeSession");
    expect(browser.tokens.activeAccountId()).toBe(B);
  });

  it("the forget switch on and off again, then Sign out between the two: what was pressed last holds", async () => {
    const forgetKept = vi.fn(async () => {});
    const browser = await openSettings({ [A]: {}, [B]: { key: false, forget: false } }, { forgetKept });
    const reads = heldReads(browser, B);
    switchInAnotherTab(B);
    await settle();
    click("settings.leaving.forget");
    click("settings.leaving.forget");
    await settle();
    // The page's own read and the first press land; the second press is still out.
    await reads.next();
    await reads.next();
    expect(screen.getByTestId("settings.leaving.forget")).toHaveAttribute("aria-checked", "true");
    click("settings.leaving.leave");
    await settle();
    expect(operations()).not.toContain("RevokeSession");
    while (reads.asked() > 0) await reads.next();
    await waitFor(() => expect(browser.tokens.activeAccountId()).toBeNull());
    expect(browser.store.purgeIfEphemeral).not.toHaveBeenCalled();
    expect(forgetKept).not.toHaveBeenCalled();
  });

  it("one account's early press that never ends does not hold the next account's", async () => {
    const browser = renderSettings({ [A]: { forget: false }, [B]: { forget: false } });
    browser.store.isEphemeral.mockImplementation(async () => {
      if (browser.tokens.activeAccountId() === A) return new Promise<never>(() => {});
      await new Promise((resolve) => setTimeout(resolve, 200));
      return browser.own[B].isEphemeral();
    });
    switchInAnotherTab(B);
    switchInAnotherTab(A);
    await settle();
    click("settings.leaving.forget");
    await settle();
    switchInAnotherTab(B);
    click("settings.leaving.forget");
    await waitFor(async () => expect(await browser.own[B].isEphemeral()).toBe(true));
    expect(await browser.own[A].isEphemeral()).toBe(false);
  });

  /** The device lock's issue, held at the server until the test lets it land. */
  function heldIssue(ran: string[]) {
    let land = () => {};
    server.use(
      gqlLink.mutation("IssueDeviceLock", async ({ request }) => {
        sent.push(["IssueDeviceLock", accountOf(request)]);
        await new Promise<void>((resolve) => (land = resolve));
        ran.push("lock");
        return says({
          issueDeviceLock: {
            __typename: "IssueDeviceLockPayload",
            lock: { __typename: "DeviceLock", id: "lock-late", secret: toBase64(new Uint8Array(32).fill(7)) },
            userErrors: [],
          },
        });
      }),
    );
    return async () => {
      await act(async () => land());
      await settle();
    };
  }

  it("the forget switch, then a Sign out that clears: its lock lands first, and none stays behind the purge", async () => {
    const ran: string[] = [];
    const browser = await openSettings({ [A]: { key: false, forget: false }, [B]: {} });
    const land = heldIssue(ran);
    browser.store.purgeIfEphemeral.mockImplementation(async () => {
      ran.push("purge");
    });
    click("settings.leaving.forget");
    await waitFor(() => expect(operations()).toContain("IssueDeviceLock"));
    click("settings.leaving.leave");
    await settle();
    expect(ran).toEqual([]);
    await land();
    await waitFor(() => expect(browser.tokens.activeAccountId()).toBeNull());
    expect(ran).toEqual(["lock", "purge"]);
    expect(browser.held.has(A)).toBe(false);
    expect(operations()).toContain("DiscardDeviceLock");
  });

  it("the forget switch, then Erase everything: its lock lands first, and none stays behind the erase", async () => {
    const ran: string[] = [];
    const erase = async () => {
      ran.push("erase");
    };
    const browser = await openSettings({ [A]: { forget: false }, [B]: {} }, { erase, leave: vi.fn() });
    const land = heldIssue(ran);
    click("settings.leaving.forget");
    await waitFor(() => expect(operations()).toContain("IssueDeviceLock"));
    click("settings.clearing.erase");
    click("settings.dialog.erase");
    await settle();
    expect(ran).toEqual([]);
    await land();
    await waitFor(() => expect(browser.tokens.activeAccountId()).toBeNull());
    expect(ran).toEqual(["lock", "erase"]);
    expect(browser.held.has(A)).toBe(false);
  });

  /** An erase held under way until the test lets it end. */
  function heldErase() {
    let end = () => {};
    const erase = vi.fn(() => new Promise<void>((resolve) => (end = resolve)));
    return { erase, end: () => act(async () => end()) };
  }

  it("the forget switch pressed while everything is erased writes nothing behind the erase", async () => {
    const { erase, end } = heldErase();
    const browser = await openSettings({ [A]: { forget: false }, [B]: {} }, { erase, leave: vi.fn() });
    click("settings.clearing.erase");
    click("settings.dialog.erase");
    await waitFor(() => expect(erase).toHaveBeenCalled());
    click("settings.leaving.forget");
    await settle();
    expect(browser.store.setEphemeral).not.toHaveBeenCalled();
    expect(operations()).not.toContain("IssueDeviceLock");
    await end();
    await waitFor(() => expect(browser.tokens.activeAccountId()).toBeNull());
  });

  it("an early press answered only after the wait, the erase under way, writes nothing behind it", async () => {
    const { erase, end } = heldErase();
    const browser = await unreadChoice({ erase, leave: vi.fn() });
    click("settings.leaving.forget");
    click("settings.clearing.erase");
    click("settings.dialog.erase");
    await waitFor(() => expect(erase).toHaveBeenCalled(), { timeout: 5_000 });
    await browser.answer();
    expect(browser.store.setEphemeral).not.toHaveBeenCalled();
    expect(operations()).not.toContain("IssueDeviceLock");
    await end();
    await waitFor(() => expect(browser.tokens.activeAccountId()).toBeNull());
  }, 10_000);
});

// ---- a session that cannot be settled ---------------------------------------------------------

describe("a refresh that throws is a press that did not go through", () => {
  // A browser with its site data blocked may refuse the lock a refresh runs under.
  const refuseLocks = () =>
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: { request: () => Promise.reject(new DOMException("no", "SecurityError")) },
    });
  const allowLocks = () => Reflect.deleteProperty(navigator, "locks");
  afterEach(allowLocks);

  /** An access token whose lifetime is over as soon as it is kept. */
  const spent = () => {
    const claims = { sub: A, iat: 0, exp: 30.001 };
    return `e30.${btoa(JSON.stringify(claims)).replaceAll("=", "")}.x`;
  };

  it.each([
    [
      "Sign out everywhere else",
      "RevokeOtherSessions",
      () => click("settings.sessions.elsewhere"),
      "settings-elsewhere-retry",
    ],
    [
      "Revoke",
      "RevokeSession",
      () => fireEvent.click(secondSession().getByTestId("settings.sessions.session.revoke")),
      `settings-session-${A}-phone-retry`,
    ],
    [
      "Default license",
      "SetPreferences",
      () => {
        click("settings.writing.license");
        fireEvent.click(
          screen.getByTestId(byNode("settings.licenseSheet.credit.tier", "2")).querySelector("input") as HTMLInputElement,
        );
        click("settings.licenseSheet.foot.done");
      },
      "settings-license-retry",
    ],
    [
      "Always show",
      "SetPreferences",
      () => {
        click("settings.sensitive.unveil");
        click("settings.dialog.unveil");
      },
      "settings-unveil-retry",
    ],
  ])("%s: its line and Retry stand, nothing is left waiting, and Retry sends", async (_name, operation, press, retry) => {
    const { tokens } = await openSettings();
    act(() => tokens.save({ accessToken: spent(), refreshToken: `refresh-${A}`, accountId: A }));
    await settle();
    refuseLocks();
    press();
    expect(await screen.findByTestId(retry)).toBeInTheDocument();
    expect(sent).toEqual([]);
    expect(screen.getByTestId("settings.writing.license.value")).toHaveTextContent("Public domain");
    expect(accountFilterLevel()).toBeNull();
    allowLocks();
    click(retry);
    await waitFor(() => expect(sent).toEqual([[operation, A]]));
  });

  /** Settings with a session to be refreshed first, the browser refusing the lock once `raise` is done. */
  async function refusing(slot: Slot, raise: () => unknown, extra?: Extra) {
    const browser = await openSettings({ [A]: slot, [B]: {} }, extra);
    await raise();
    act(() => browser.tokens.save({ accessToken: spent(), refreshToken: `refresh-${A}`, accountId: A }));
    await settle();
    refuseLocks();
    return browser;
  }
  const askedToSignOut = async () => {
    click("settings.leaving.leave");
    await screen.findByTestId("settings.dialog");
    await settle();
  };
  const signedOut = ({ tokens }: { tokens: TokenStore }) =>
    waitFor(() => expect(tokens.activeAccountId()).toBeNull());

  it("Sign out ends the session and clears nothing", async () => {
    const browser = await refusing({ forget: false }, () => {});
    click("settings.leaving.leave");
    await signedOut(browser);
    expect(browser.store.purgeIfEphemeral).not.toHaveBeenCalled();
    expect(kept.drafts.clear).not.toHaveBeenCalled();
  });

  it("Sign out and clear, its dialog's answer, clears and ends the session", async () => {
    facts[A] = factsOf(A, { keyBackupCreatedAt: "2026-08-12T10:00:00Z" });
    const browser = await refusing({}, askedToSignOut);
    click("settings.dialog.leave");
    await signedOut(browser);
    expect(browser.store.purgeIfEphemeral).toHaveBeenCalled();
  });

  it("Erase them and sign out, its dialog's answer, clears and ends the session", async () => {
    const browser = await refusing({}, askedToSignOut);
    click("settings.dialog.erase");
    await signedOut(browser);
    expect(browser.store.purgeIfEphemeral).toHaveBeenCalled();
  });

  it("Sign out, keep them locked, no lock to be had: the reader stays, free to press again", async () => {
    const browser = await refusing({}, askedToSignOut);
    click("settings.dialog.lock");
    await waitFor(() => expect(screen.getByTestId("settings.dialog.lock")).toHaveTextContent("Retry"));
    expect(browser.tokens.activeAccountId()).toBe(A);
    expect([...browser.sealed.keys()]).toEqual([]);
    expect(screen.getByTestId("settings.leaving.leave")).not.toHaveAttribute("aria-busy", "true");
  });

  it("Erase everything erases and leaves", async () => {
    const erase = vi.fn(async () => {});
    const leave = vi.fn();
    const browser = await refusing({}, () => click("settings.clearing.erase"), { erase, leave });
    click("settings.dialog.erase");
    await signedOut(browser);
    expect(erase).toHaveBeenCalled();
    expect(leave).toHaveBeenCalledWith("/login");
  });
});
