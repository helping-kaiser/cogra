// THE CEREMONY'S PRESSES BELONG TO THE ACCOUNT THAT OPENED IT
// (SignOutConfirm.md:39-43): another tab can sign a second account in between
// any two steps of a press, and from then on nothing more is sent, and nothing
// written to this device but the rest of a keep already begun, in the opener's
// own slot (:39; key-ceremony-keep.test.tsx). Driven through the real ceremony
// engine over a device whose slots resolve the account per call, as the custody
// store does.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ActorKey } from "@/lib/crypto/actor-key";
import { identityStore, type KeyMaterial } from "@/lib/identity/store";
import { tokenStore } from "@/lib/session/token-store";
import { createStubStanceData } from "@/lib/stance/stub-stance-data";
import { CarriedSnackbar } from "@/lib/ui/carried-snackbar";
import { switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeFlow } from "@/test/registration";
import { KeyCeremonyView } from "./key-ceremony-view";

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("@/lib/identity/store", async (load) => {
  const actual = await load<typeof import("@/lib/identity/store")>();
  return {
    ...actual,
    createIdentityStore: ({ activeAccountId }: { activeAccountId: () => string | null }) => ({
      ...actual.identityStore,
      ...deviceOf(activeAccountId),
      // The keep's own look at its slot is no step of the press.
      actorKey: async () => slots.get(activeAccountId() ?? "")?.key ?? null,
    }),
  };
});

const A = "acct-a";
const B = "acct-b";

/** Every step of the press that ends the code screen, in its order. */
const CODE_ROAD = [
  "actorKey",
  "ApplicationStatus",
  "keyMaterial",
  "saveActor",
  "clearPendingBackupBlob",
  "clearHandshakes",
  "actorKey again",
  "AttachActorKey",
  "CreateKeyBackupChallenge",
  "UploadKeyBackup",
  "clearActorSeed",
] as const;
type Step = (typeof CODE_ROAD)[number];
/** The declined offer's press ends at its attach. */
const DECLINE_ROAD = CODE_ROAD.slice(0, CODE_ROAD.indexOf("AttachActorKey") + 1);

/** Keeping the key is one act: a change of account anywhere in it stops the press at its end. */
const KEEP: readonly Step[] = ["saveActor", "clearPendingBackupBlob", "clearHandshakes"];
const stopsAfter = (step: Step): Step => (KEEP.includes(step) ? "clearHandshakes" : step);

type Slot = { key: ActorKey | null; seed: Uint8Array | null; blob: string | null; handshakes: number };

let slots: Map<string, Slot>;
/** Each step taken, with the account whose slot a device step resolved to. */
let taken: { step: Step; slot?: string | null }[];
/** What another tab does right after a step. */
let after: { step: Step; run: () => void } | null;
/** How the attach is answered. */
let attach: () => Record<string, unknown>;

function took(name: Step, slot?: string | null) {
  const step = name === "actorKey" && taken.some((one) => one.step === "actorKey") ? "actorKey again" : name;
  taken.push(slot === undefined ? { step } : { step, slot });
  if (after?.step === step) after.run();
}

const steps = () => taken.map(({ step }) => step);

/** The custody steps over the slot `account` names at each call. */
function deviceOf(account: () => string | null) {
  const mine = () => {
    const slot = slots.get(account() ?? "");
    if (slot === undefined) throw new Error("custody write without an active account");
    return slot;
  };
  const write = async (step: Step, change: (slot: Slot) => void) => {
    change(mine());
    took(step, account());
  };
  return {
    actorKey: async () => {
      const key = slots.get(account() ?? "")?.key ?? null;
      took("actorKey", account());
      return key;
    },
    keyMaterial: async () => {
      mine();
      took("keyMaterial", account());
      return {} as KeyMaterial;
    },
    saveActor: async (seed: Uint8Array) => {
      const slot = mine();
      const by = account();
      const key = await ActorKey.fromSeed(seed);
      slot.key = key;
      slot.seed = seed;
      took("saveActor", by);
      return key;
    },
    clearPendingBackupBlob: () => write("clearPendingBackupBlob", (slot) => (slot.blob = null)),
    clearHandshakes: () => write("clearHandshakes", (slot) => (slot.handshakes = 0)),
    clearActorSeed: () => write("clearActorSeed", (slot) => (slot.seed = null)),
  };
}

/** The page's own store resolves the account signed in, per call. */
function device() {
  const here = deviceOf(() => tokenStore.activeAccountId());
  vi.spyOn(identityStore, "actorKey").mockImplementation(here.actorKey);
  vi.spyOn(identityStore, "keyMaterial").mockImplementation(here.keyMaterial);
  vi.spyOn(identityStore, "clearActorSeed").mockImplementation(here.clearActorSeed);
  vi.spyOn(identityStore, "restoreKeyMaterial").mockRejectedValue(new Error("nothing here is rolled back"));
}

const ATTACHED = {
  data: {
    attachActorKey: { __typename: "AttachActorKeyPayload", user: { __typename: "User", id: A }, userErrors: [] },
  },
};
const REFUSED_TOKEN = { data: null, errors: [{ message: "no", extensions: { code: "UNAUTHENTICATED" } }] };

startMswServer(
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
  gqlLink.query("ApplicationStatus", () => {
    took("ApplicationStatus");
    return HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: A,
          accountState: "APPLICANT",
          actorPubkey: null,
          application: {
            __typename: "Application",
            id: "app-1",
            handle: "ada",
            emailVerified: true,
            keyAttached: false,
            approvedAt: null,
            landedAt: null,
            createdAt: "2026-12-01T00:00:00Z",
          },
          stagedWrites: { __typename: "StagedWriteConnection", edges: [] },
        },
      },
    });
  }),
  gqlLink.mutation("AttachActorKey", () => {
    took("AttachActorKey");
    return HttpResponse.json(attach());
  }),
  gqlLink.mutation("CreateKeyBackupChallenge", () => {
    took("CreateKeyBackupChallenge");
    return HttpResponse.json({
      data: {
        createKeyBackupChallenge: {
          __typename: "KeyBackupChallengePayload",
          challenge: btoa("q".repeat(32)),
          userErrors: [],
        },
      },
    });
  }),
  gqlLink.mutation("UploadKeyBackup", () => {
    took("UploadKeyBackup");
    return HttpResponse.json({
      data: { uploadKeyBackup: { __typename: "UploadKeyBackupPayload", ok: true, userErrors: [] } },
    });
  }),
);

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 120)));

let bSlot: Slot;
beforeEach(async () => {
  replace.mockClear();
  taken = [];
  after = null;
  attach = () => ATTACHED;
  // Both slots hold an unattached key of their own, so the press reads the
  // account's standing before it keeps anything.
  bSlot = { key: await ActorKey.generate(), seed: new Uint8Array(32).fill(2), blob: "b's blob", handshakes: 2 };
  slots = new Map([
    [A, { key: await ActorKey.generate(), seed: new Uint8Array(32).fill(1), blob: "a's blob", handshakes: 1 }],
    [B, { ...bSlot }],
  ]);
  device();
  act(() => {
    tokenStore.clear();
    tokenStore.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  act(() => tokenStore.clear());
});

function open() {
  renderWithProviders(
    <>
      <KeyCeremonyView />
      <CarriedSnackbar />
    </>,
    { store: tokenStore, flow: fakeFlow().flow, stanceData: createStubStanceData({ noBackup: true }) },
  );
}

/** Up to the code screen, the code typed back and its press ready. */
async function codeShown() {
  open();
  fireEvent.click(screen.getByTestId("keyCeremony.create"));
  fireEvent.click(screen.getByTestId("key_confirm_show"));
  const code = (await screen.findByTestId("recoveryCode.code.value")).textContent;
  fireEvent.change(screen.getByTestId("recoveryCode.code.confirm.input"), { target: { value: code } });
  expect(taken).toEqual([]);
}
const pressDone = () => fireEvent.click(screen.getByTestId("recoveryCode.code.done"));

function pressDecline() {
  fireEvent.click(screen.getByTestId("keyCeremony.later"));
  fireEvent.click(screen.getByTestId("backup_decline_confirm"));
}

const ROADS: readonly { road: string; steps: readonly Step[]; start: () => Promise<void> }[] = [
  {
    road: "the typed-back code",
    steps: CODE_ROAD,
    start: async () => {
      await codeShown();
      pressDone();
    },
  },
  {
    road: "I accept the risk",
    steps: DECLINE_ROAD,
    start: async () => {
      open();
      pressDecline();
    },
  },
];

/** Nothing of the first account's press reached the second one. */
function bUntouched() {
  expect(slots.get(B)).toEqual(bSlot);
  expect(taken.filter(({ slot }) => slot === B)).toEqual([]);
  expect(replace).not.toHaveBeenCalled();
  expect(screen.queryByTestId("carried-snackbar")).toBeNull();
}

describe.each(ROADS)("$road", ({ steps: road, start }) => {
  it("takes every step in the opener's own slot while nothing changes", async () => {
    await start();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(steps()).toEqual([...road]);
    expect(taken.filter(({ slot }) => slot !== undefined && slot !== A)).toEqual([]);
    expect(slots.get(B)).toEqual(bSlot);
  });

  it.each(road)("SignOutConfirm.md:41 stops where another tab signs in after %s", async (step) => {
    after = { step, run: () => void writeFromAnotherTab(B) };
    await start();
    await waitFor(() => expect(steps()).toContain(step));
    await settle();
    expect(steps()).toEqual(road.slice(0, road.indexOf(stopsAfter(step)) + 1));
    bUntouched();
  });

  it("stops the same way once this tab has heard of the change", async () => {
    after = { step: "saveActor", run: () => switchInAnotherTab(B) };
    await start();
    await waitFor(() => expect(steps()).toContain("saveActor"));
    await settle();
    expect(steps()).toEqual(road.slice(0, road.indexOf(stopsAfter("saveActor")) + 1));
    bUntouched();
  });

  it("never sends a refused attach again as the account that came after", async () => {
    attach = () => {
      writeFromAnotherTab(B);
      return REFUSED_TOKEN;
    };
    await start();
    await waitFor(() => expect(steps()).toContain("AttachActorKey"));
    await settle();
    expect(steps()).toEqual(CODE_ROAD.slice(0, CODE_ROAD.indexOf("AttachActorKey") + 1));
    bUntouched();
  });
});

describe("the code screen under another account", () => {
  it.each([
    ["heard of", () => switchInAnotherTab(B)],
    ["not heard of yet", () => void writeFromAnotherTab(B)],
  ])("SignOutConfirm.md:43 its press takes no step after a change %s, and says nothing", async (_, change) => {
    await codeShown();
    change();
    pressDone();
    await settle();
    expect(taken).toEqual([]);
    bUntouched();
    expect(screen.queryByTestId("backup_code_fault")).toBeNull();
  });

  it("its press goes through once the account that was shown the code is back", async () => {
    await codeShown();
    switchInAnotherTab(B);
    pressDone();
    await settle();
    switchInAnotherTab(A);
    pressDone();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(steps()).toEqual([...CODE_ROAD]);
    expect(slots.get(B)).toEqual(bSlot);
  });
});
