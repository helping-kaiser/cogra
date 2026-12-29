// A KEY THE CEREMONY WROTE IS NEVER FORGOTTEN BY IT. Keeping the key is three
// custody writes in a row: the key, then the old key's parked backup and its
// handshakes go. Another tab can sign a second account in between any two of
// them, and "the act goes on under the account that pressed it"
// (SignOutConfirm.md:39): the first account comes back to a key that is
// attached and backed up, or to one it can still back up in settings.
//
// Driven over the real custody store. The other tab acts at the database's own
// commits, so nothing here knows which store object the ceremony writes with.

import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ActorKey } from "@/lib/crypto/actor-key";
import { fromBase64, randomBytes, toBase64 } from "@/lib/crypto/bytes";
import { Proposal, StructuralBody } from "@/lib/crypto/handshake";
import { ActId, AddrId } from "@/lib/crypto/identifiers";
import { openKeyBackup, RecoveryCode } from "@/lib/crypto/key-backup";
import { createBackupManager } from "@/lib/identity/backup";
import { createIdentityStore } from "@/lib/identity/store";
import type { AuthGuard } from "@/lib/session/guard";
import { tokenStore } from "@/lib/session/token-store";
import { createStubStanceData } from "@/lib/stance/stub-stance-data";
import { CarriedSnackbar } from "@/lib/ui/carried-snackbar";
import { signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeFlow } from "@/test/registration";
import { KEY_MADE_AND_BACKED_UP, KeyCeremonyView } from "./key-ceremony-view";

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

let run = 0;
let A: string;
let B: string;

/** The custody of `account`, whoever is signed in. */
const custodyOf = (account: string) => createIdentityStore({ activeAccountId: () => account });

const publicOf = (key: ActorKey) => toBase64(key.publicKeyBytes());

/**
 * A slot in what may be printed: public halves, a mark for the parked backup,
 * the handshakes by key. The keys are read raw, not through `handshakeIds`:
 * that listing leaves out a record it does not recognise, and here it answered
 * none for a record that stands.
 */
async function held(account: string) {
  const custody = custodyOf(account);
  const [key, seed, blob, handshakes] = [
    await custody.actorKey(),
    await custody.actorSeed(),
    await custody.pendingBackupBlob(),
    (await custody.keyMaterial()).handshakes.map(([id]) => String(id)),
  ];
  return {
    key: key === null ? null : publicOf(key),
    seedOf: seed === null ? null : publicOf(await ActorKey.fromSeed(seed)),
    blob: blob === null ? null : blob[0],
    handshakes,
  };
}

/** An unattached key of the account's own, with a parked backup and a handshake it pre-signed. */
async function place(account: string, mark: number) {
  const custody = custodyOf(account);
  const key = await custody.saveActor(randomBytes(32), true);
  await custody.savePendingBackupBlob(Uint8Array.of(mark));
  const body = new StructuralBody({
    author: await key.address(),
    seq: 1n,
    family: "registration",
    middle: null,
    target: new AddrId("bb".repeat(20)),
    pD: 0.5,
    pI: 0.25,
    settlementRef: null,
    license: null,
    assertedParents: [new ActId("cc".repeat(20), 4n, "opinion")],
  });
  await custody.saveHandshake(`staged-${mark}`, await key.preSign(new Proposal(body, Uint8Array.of(mark), [])));
  return held(account);
}

/** The server's side of A's account. */
let server: { attached: string | null; approved: boolean; attaches: string[]; uploads: string[]; askedBy: Set<string> };

const asked = (request: Request) => server.askedBy.add(request.headers.get("authorization") ?? "nobody");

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
  gqlLink.query("ApplicationStatus", ({ request }) => {
    asked(request);
    return HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: A,
          accountState: "APPLICANT",
          actorPubkey: server.attached,
          application: {
            __typename: "Application",
            id: "app-1",
            handle: "ada",
            emailVerified: true,
            keyAttached: server.attached !== null,
            approvedAt: server.approved ? "2026-12-02T00:00:00Z" : null,
            landedAt: null,
            createdAt: "2026-12-01T00:00:00Z",
          },
          stagedWrites: { __typename: "StagedWriteConnection", edges: [] },
        },
      },
    });
  }),
  gqlLink.mutation("AttachActorKey", ({ request, variables }) => {
    asked(request);
    const key = (variables as { input: { actorPubkey: string } }).input.actorPubkey;
    server.attaches.push(key);
    if (!server.approved) server.attached = key;
    return HttpResponse.json({
      data: {
        attachActorKey: {
          __typename: "AttachActorKeyPayload",
          user: server.approved ? null : { __typename: "User", id: A },
          userErrors: server.approved
            ? [{ __typename: "UserError", message: "no", code: "FORBIDDEN", field: null }]
            : [],
        },
      },
    });
  }),
  gqlLink.mutation("CreateKeyBackupChallenge", ({ request }) => {
    asked(request);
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
  gqlLink.mutation("UploadKeyBackup", ({ request, variables }) => {
    asked(request);
    server.uploads.push((variables as { input: { blob: string } }).input.blob);
    return HttpResponse.json({
      data: { uploadKeyBackup: { __typename: "UploadKeyBackupPayload", ok: true, userErrors: [] } },
    });
  }),
);

/** The public half of the key a sealed backup opens to under `code`. */
const sealedUnder = async (blob: string, code: string) =>
  publicOf(await ActorKey.fromSeed(await openKeyBackup(fromBase64(blob), RecoveryCode.fromInput(code))));

/** What the registration loop's repair attach does on the first account's return (registration-signer.ts:81). */
async function repairAttach() {
  server.attached = (await held(A)).key;
}

/** Where in the keep the other tab acts: one custody write, as it starts or as it lands. */
type Point = { readonly write: "actor" | "pendingBackup" | "handshake"; readonly when: "starts" | "lands" };
const POINTS: readonly (readonly [string, Point])[] = [
  ["while the key is being written", { write: "actor", when: "starts" }],
  ["once the key is written", { write: "actor", when: "lands" }],
  ["while the old backup goes", { write: "pendingBackup", when: "starts" }],
  ["once the old backup is gone", { write: "pendingBackup", when: "lands" }],
  ["while the old handshakes go", { write: "handshake", when: "starts" }],
  ["once the old handshakes are gone", { write: "handshake", when: "lands" }],
];

let plan: { at: Point; act: () => void } | null;

function watchCustody() {
  const open = IDBDatabase.prototype.transaction;
  vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementation(function (this: IDBDatabase, stores, mode, options) {
    const tx = open.call(this, stores, mode, options);
    const next = plan;
    if (next !== null && mode === "readwrite" && [stores].flat().join() === next.at.write) {
      plan = null;
      if (next.at.when === "starts") next.act();
      else tx.addEventListener("complete", next.act);
    }
    return tx;
  });
}

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 150)));

let aBefore: Awaited<ReturnType<typeof held>>;
let bBefore: Awaited<ReturnType<typeof held>>;

beforeEach(async () => {
  replace.mockClear();
  run += 1;
  A = `acct-a${run}`;
  B = `acct-b${run}`;
  server = { attached: null, approved: false, attaches: [], uploads: [], askedBy: new Set() };
  plan = null;
  aBefore = await place(A, 1);
  bBefore = await place(B, 2);
  expect([aBefore.handshakes, bBefore.handshakes]).toEqual([[`${A}/staged-1`], [`${B}/staged-2`]]);
  watchCustody();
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
  return renderWithProviders(
    <>
      <KeyCeremonyView />
      <CarriedSnackbar />
    </>,
    { store: tokenStore, flow: fakeFlow().flow, stanceData: createStubStanceData({ noBackup: true }) },
  );
}

/** Up to the code screen, the code typed back; answers the code. */
async function codeTypedBack(): Promise<string> {
  fireEvent.click(screen.getByTestId("keyCeremony.create"));
  fireEvent.click(screen.getByTestId("key_confirm_show"));
  const code = (await screen.findByTestId("recoveryCode.code.value")).textContent ?? "";
  fireEvent.change(screen.getByTestId("recoveryCode.code.confirm.input"), { target: { value: code } });
  return code;
}
const pressDone = () => fireEvent.click(screen.getByTestId("recoveryCode.code.done"));

/** Presses, and lets the other tab act at `point`; settled once this tab's press has ended. */
async function pressedWhile(point: Point, press: () => void, elsewhere: () => void) {
  plan = { at: point, act: elsewhere };
  press();
  await waitFor(() => expect(plan).toBeNull());
  await settle();
}

/** The second account signs in at `point`, and this tab hears of it only after its press has ended. */
async function switchedDuring(point: Point, press: () => void) {
  let hear = () => {};
  await pressedWhile(point, press, () => {
    hear = writeFromAnotherTab(B);
  });
  hear();
}

/** The second account's slot is as it was, and the server was asked nothing in its name. */
async function bUntouched() {
  expect(await held(B)).toEqual(bBefore);
  expect([...server.askedBy]).not.toContain(`Bearer access-${B}`);
}

describe.each(POINTS)("another tab signs in %s", (_, point) => {
  it("SignOutConfirm.md:39 the keep is finished in the presser's own slot, and in no other", async () => {
    open();
    await codeTypedBack();
    await switchedDuring(point, pressDone);

    const slot = await held(A);
    expect(slot.key).not.toBe(aBefore.key);
    expect(slot).toEqual({ key: slot.key, seedOf: slot.key, blob: null, handshakes: [] });
    expect(server.attaches).toEqual([]);
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByTestId("carried-snackbar")).toBeNull();
    await bUntouched();
  });

  it.each([
    ["with no repair attach in between", async () => {}],
    ["after the repair attach", repairAttach],
  ])("RecoveryCode.md:33 the first account's next press attaches and backs up that key, %s", async (_, meanwhile) => {
    open();
    const code = await codeTypedBack();
    await switchedDuring(point, pressDone);
    const kept = (await held(A)).key;

    switchInAnotherTab(A);
    await meanwhile();
    pressDone();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));

    expect((await screen.findByTestId("carried-snackbar")).textContent).toContain(KEY_MADE_AND_BACKED_UP);
    expect(server.attached).toBe(kept);
    expect(server.uploads).toHaveLength(1);
    expect(await sealedUnder(server.uploads[0]!, code)).toBe(kept);
    await waitFor(async () => expect(await held(A)).toEqual({ key: kept, seedOf: null, blob: null, handshakes: [] }));
    await bUntouched();
  });

  it("RecoveryCode.md:41 approved on another key meanwhile, the next press puts back what stood", async () => {
    open();
    await codeTypedBack();
    await switchedDuring(point, pressDone);

    server.attached = publicOf(await ActorKey.generate());
    server.approved = true;
    switchInAnotherTab(A);
    pressDone();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));

    expect(await held(A)).toEqual(aBefore);
    expect(server.uploads).toEqual([]);
    expect(screen.queryByTestId("carried-snackbar")).toBeNull();
    await bUntouched();
  });

  it("after a reload the kept key is whole, and settings can still make its code", async () => {
    const { client } = open();
    await codeTypedBack();
    await switchedDuring(point, pressDone);
    cleanup();
    switchInAnotherTab(A);
    await repairAttach();

    const kept = server.attached;
    expect(await held(A)).toEqual({ key: kept, seedOf: kept, blob: null, handshakes: [] });
    const guard: AuthGuard = { run: (send) => send(), prime: async () => {}, refresh: async () => false };
    const made = await createBackupManager({ client, guard, store: custodyOf(A) }).enable();
    if (made.kind !== "prepared") throw new Error(`settings answered ${made.kind}`);
    expect((await made.backup.upload()).kind).toBe("uploaded");
    expect(await sealedUnder(server.uploads[0]!, made.backup.code)).toBe(kept);
    await bUntouched();
  });

  it("KeyDecline.md:15 `I accept the risk` pressed again after the repair attach stays on that one key", async () => {
    const decline = () => {
      fireEvent.click(screen.getByTestId("keyCeremony.later"));
      fireEvent.click(screen.getByTestId("backup_decline_confirm"));
    };
    open();
    await switchedDuring(point, decline);
    const kept = (await held(A)).key;

    switchInAnotherTab(A);
    await repairAttach();
    decline();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));

    expect(await held(A)).toEqual({ key: kept, seedOf: kept, blob: null, handshakes: [] });
    expect(new Set([server.attached, ...server.attaches])).toEqual(new Set([kept]));
    await bUntouched();
  });
});

it("a sign-out in another tab once the key is written leaves the same next press", async () => {
  open();
  const code = await codeTypedBack();
  await pressedWhile({ write: "actor", when: "lands" }, pressDone, signOutInAnotherTab);
  const kept = (await held(A)).key;

  switchInAnotherTab(A);
  await repairAttach();
  pressDone();
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));

  expect((await screen.findByTestId("carried-snackbar")).textContent).toContain(KEY_MADE_AND_BACKED_UP);
  expect(server.uploads).toHaveLength(1);
  expect(await sealedUnder(server.uploads[0]!, code)).toBe(kept);
});

it("one account throughout: the keep, the attach, the upload and the wipe are as they were", async () => {
  open();
  const code = await codeTypedBack();
  pressDone();
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));

  const { key } = await held(A);
  expect(key).not.toBe(aBefore.key);
  expect(server.attaches).toEqual([key]);
  expect(await sealedUnder(server.uploads[0]!, code)).toBe(key);
  await waitFor(async () => expect(await held(A)).toEqual({ key, seedOf: null, blob: null, handshakes: [] }));
  await bUntouched();
});
