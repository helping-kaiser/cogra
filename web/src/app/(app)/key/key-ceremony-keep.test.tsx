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
import { accountOf } from "@/lib/session/access-expiry";
import type { AuthGuard } from "@/lib/session/guard";
import { tokenStore } from "@/lib/session/token-store";
import { createStubStanceData } from "@/lib/stance/stub-stance-data";
import { CarriedSnackbar, carrySnackbar } from "@/lib/ui/carried-snackbar";
import { NO_ANSWER_LINE, NOT_THROUGH_LINE } from "@/lib/ui/error-messages";
import { accessTokenLasting } from "@/test/access-token";
import { type Hear, signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { setsPageVisibility } from "@/test/media-env";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeFlow } from "@/test/registration";
import { KEY_MADE_AND_BACKED_UP, KEY_MADE_NO_BACKUP, KeyCeremonyView, VOID_RECOVERY_CODE } from "./key-ceremony-view";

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

type Answered = "lost" | "INTERNAL" | "SIGNATURE_INVALID" | void;

/** The server's side of A's account. */
let server: {
  attached: string | null;
  approved: boolean;
  /** The attach reaches nobody. */
  offline: boolean;
  attaches: string[];
  uploads: string[];
  /** What happens while an upload is out; a `lost` one reaches nobody, any other word is the refusal's code. */
  whileUploading: (() => Promise<Answered>) | null;
  /** The same for an attach, which the server took before this but for a refused one. */
  whileAttaching: (() => Promise<Answered>) | null;
  /** Attaches let go of, by whatever held them. */
  attachesAnswered: number;
  refusesAttach: boolean;
  /** What happens while the account status is out; it answers as the account stood when asked, and a `lost` one reaches nobody. */
  whileAsked: (() => Promise<"lost" | void>) | null;
  askedBy: Set<string>;
};

const refusal = (field: string, payload: string, nothing: object, code: string) => ({
  data: {
    [field]: {
      __typename: payload,
      ...nothing,
      userErrors: [{ __typename: "UserError", message: "no", code, field: null }],
    },
  },
});

const asked = (request: Request) => server.askedBy.add(request.headers.get("authorization") ?? "nobody");

/** The access token the server hands `account`; as here, one that names nobody. */
let accessTokenOf = (account: string) => `access-${account}`;

const msw = startMswServer(
  gqlLink.mutation("RefreshSession", ({ variables }) => {
    const id = String((variables.input as { refreshToken: string }).refreshToken).replace(/^refresh-/, "");
    return HttpResponse.json({
      data: {
        refreshSession: {
          __typename: "AuthPayload",
          auth: {
            __typename: "AuthSession",
            accessToken: accessTokenOf(id),
            refreshToken: `refresh-${id}`,
            user: { __typename: "User", id },
          },
          userErrors: [],
        },
      },
    });
  }),
  gqlLink.query("ApplicationStatus", async ({ request }) => {
    asked(request);
    const { attached } = server;
    if ((await server.whileAsked?.()) === "lost") return HttpResponse.error();
    return HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: A,
          accountState: "APPLICANT",
          actorPubkey: attached,
          application: {
            __typename: "Application",
            id: "app-1",
            handle: "ada",
            emailVerified: true,
            keyAttached: attached !== null,
            approvedAt: server.approved ? "2026-12-02T00:00:00Z" : null,
            landedAt: null,
            createdAt: "2026-12-01T00:00:00Z",
          },
          stagedWrites: { __typename: "StagedWriteConnection", edges: [] },
        },
      },
    });
  }),
  gqlLink.mutation("AttachActorKey", async ({ request, variables }) => {
    asked(request);
    if (server.offline) return HttpResponse.error();
    const key = (variables as { input: { actorPubkey: string } }).input.actorPubkey;
    server.attaches.push(key);
    if (!server.approved && !server.refusesAttach) server.attached = key;
    const said = await server.whileAttaching?.();
    server.attachesAnswered += 1;
    if (said === "lost") return HttpResponse.error();
    if (said !== undefined) return HttpResponse.json(refusal("attachActorKey", "AttachActorKeyPayload", { user: null }, said));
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
  gqlLink.mutation("UploadKeyBackup", async ({ request, variables }) => {
    asked(request);
    const said = await server.whileUploading?.();
    if (said === "lost") return HttpResponse.error();
    if (said !== undefined) return HttpResponse.json(refusal("uploadKeyBackup", "UploadKeyBackupPayload", { ok: null }, said));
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

/** The stores one read of the slot's whole custody spans. */
const CUSTODY = "actor,pendingBackup,handshake";

/** Where in the press the other tab acts: one custody write, or one read, as it starts or as it lands. */
type Point = {
  readonly write: "actor" | "pendingBackup" | "handshake" | typeof CUSTODY;
  readonly when: "starts" | "lands";
  readonly reads?: true;
};
const POINTS: readonly (readonly [string, Point])[] = [
  ["while the key is being written", { write: "actor", when: "starts" }],
  ["once the key is written", { write: "actor", when: "lands" }],
  ["while the old backup goes", { write: "pendingBackup", when: "starts" }],
  ["once the old backup is gone", { write: "pendingBackup", when: "lands" }],
  ["while the old handshakes go", { write: "handshake", when: "starts" }],
  ["once the old handshakes are gone", { write: "handshake", when: "lands" }],
];

/** `stalls`: this tab hears that its write landed only once the other tab is through. */
let plan: { at: Point; act: () => void | Promise<void>; stalls?: boolean } | null;
/** The other tab's part, once begun. */
let elsewhereDone: Promise<void> | null;

function watchCustody() {
  const open = IDBDatabase.prototype.transaction;
  vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementation(function (this: IDBDatabase, stores, mode, options) {
    const tx = open.call(this, stores, mode, options);
    const next = plan;
    if (next !== null && mode === (next.at.reads ? "readonly" : "readwrite") && [stores].flat().join() === next.at.write) {
      plan = null;
      const elsewhere = () => (elsewhereDone = Promise.resolve(next.act()));
      if (next.at.when === "starts") void elsewhere();
      else if (next.stalls !== true) tx.addEventListener("complete", () => void elsewhere());
      else {
        Object.defineProperty(tx, "oncomplete", {
          set: (heard: () => void) => tx.addEventListener("complete", () => void elsewhere().then(heard)),
        });
      }
    }
    return tx;
  });
}

/** The next `times` reads of the key, or of what `of` names, fail. */
function readsFail(times: number, of: Point["write"] = "actor") {
  plan = {
    at: { write: of, when: "starts", reads: true },
    act: () => {
      if (times > 1) readsFail(times - 1, of);
      throw new DOMException("the connection is gone", "InvalidStateError");
    },
  };
}

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 150)));

let aBefore: Awaited<ReturnType<typeof held>>;
let bBefore: Awaited<ReturnType<typeof held>>;

beforeEach(async () => {
  replace.mockClear();
  run += 1;
  A = `acct-a${run}`;
  B = `acct-b${run}`;
  server = {
    attached: null,
    approved: false,
    offline: false,
    attaches: [],
    uploads: [],
    whileUploading: null,
    whileAttaching: null,
    attachesAnswered: 0,
    refusesAttach: false,
    whileAsked: null,
    askedBy: new Set(),
  };
  accessTokenOf = (account) => `access-${account}`;
  plan = null;
  elsewhereDone = null;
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

/** `stanceData` null leaves the app's own, which asks the server. */
function open(
  from: string | null = null,
  stanceData: ReturnType<typeof createStubStanceData> | null = createStubStanceData({ noBackup: true }),
  flow = fakeFlow().flow,
) {
  return renderWithProviders(
    <>
      <KeyCeremonyView from={from} />
      <CarriedSnackbar />
    </>,
    { store: tokenStore, flow, stanceData: stanceData ?? undefined },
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
async function pressedWhile(point: Point, press: () => void, elsewhere: () => void | Promise<void>, stalls = false) {
  plan = { at: point, act: elsewhere, stalls };
  press();
  await waitFor(() => expect(elsewhereDone).not.toBeNull());
  await elsewhereDone;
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

// ANOTHER TAB OF THE SAME ACCOUNT PUTS ITS OWN KEY WHERE THIS CEREMONY'S STOOD.
// That key stands with all that is its own, and this ceremony ends as over an
// account whose key is attached (KeyCeremony.md:35).

type Slot = Awaited<ReturnType<typeof held>>;

/** The other tab's key in the first account's slot, with a parked backup and a handshake it signed. */
async function replaced(attached = true): Promise<Slot> {
  const theirs = await place(A, 3);
  if (attached) server.attached = theirs.key;
  return theirs;
}

const decline = () => {
  fireEvent.click(screen.getByTestId("keyCeremony.later"));
  fireEvent.click(screen.getByTestId("backup_decline_confirm"));
};

/** Back where the ceremony began, the code just written down opening nothing. */
async function endsVoid(theirs: Slot, home = "/") {
  await waitFor(() => expect(replace).toHaveBeenCalledWith(home));
  expect((await screen.findByTestId("carried-snackbar")).textContent).toContain(VOID_RECOVERY_CODE);
  expect(screen.queryByTestId("backup_code_fault")).toBeNull();
  expect(await held(A)).toEqual(theirs);
  expect(server.uploads).toEqual([]);
}

/** The declined road's: the same, and not a word. */
async function endsSilently(theirs: Slot, home = "/") {
  await waitFor(() => expect(replace).toHaveBeenCalledWith(home));
  await settle();
  expect(screen.queryByTestId("carried-snackbar")).toBeNull();
  expect(await held(A)).toEqual(theirs);
}

describe.each([
  ["the key's write", { write: "actor", when: "lands" }],
  ["the old backup's removal", { write: "pendingBackup", when: "lands" }],
] as const)("this tab stalls after %s while another replaces the key", (_, point) => {
  /** The replacement during the stall; with `leaves`, the second account signs in after it. */
  async function replacedInStall(press: () => void, { leaves, attached }: { leaves: boolean; attached: boolean }) {
    let theirs: Slot | null = null;
    let hear = () => {};
    await pressedWhile(
      point,
      press,
      async () => {
        theirs = await replaced(attached);
        if (leaves) hear = writeFromAnotherTab(B);
      },
      true,
    );
    hear();
    return theirs as unknown as Slot;
  }

  it.each([
    ["the second account signed in since", true],
    ["the first account still signed in", false],
  ])("nothing of that key's own is cleared, %s", async (_, leaves) => {
    open();
    await codeTypedBack();
    const theirs = await replacedInStall(pressDone, { leaves, attached: true });
    expect(await held(A)).toEqual(theirs);
    await bUntouched();
  });

  it("RecoveryCode.md:37 with the first account still signed in, the press itself ends void", async () => {
    open();
    await codeTypedBack();
    await endsVoid(await replacedInStall(pressDone, { leaves: false, attached: true }));
  });

  it.each([
    ["attached", true],
    ["not attached yet", false],
  ])("RecoveryCode.md:37 the first account's next press ends void over that key, %s", async (_, attached) => {
    open();
    await codeTypedBack();
    const theirs = await replacedInStall(pressDone, { leaves: true, attached });
    switchInAnotherTab(A);
    pressDone();
    await endsVoid(theirs);
    await bUntouched();
  });

  it.each([
    ["attached", true],
    ["not attached yet", false],
  ])("KeyDecline.md:25 `I accept the risk` pressed again ends without a word over that key, %s", async (_, attached) => {
    open();
    const theirs = await replacedInStall(decline, { leaves: true, attached });
    switchInAnotherTab(A);
    decline();
    await endsSilently(theirs);
    await bUntouched();
  });
});

describe("another tab replaces a key this ceremony kept whole", () => {
  const LANDED: Point = { write: "actor", when: "lands" };

  it.each([
    ["attached", true],
    ["not attached yet", false],
  ])("RecoveryCode.md:37 after a switch in the keep, that key %s: the next press ends void", async (_, attached) => {
    open();
    await codeTypedBack();
    await switchedDuring(LANDED, pressDone);
    const theirs = await replaced(attached);
    switchInAnotherTab(A);
    pressDone();
    await endsVoid(theirs);
  });

  it("RecoveryCode.md:37 with one account throughout, after an attach that reached nobody", async () => {
    server.offline = true;
    open();
    await codeTypedBack();
    pressDone();
    await screen.findByTestId("backup_code_fault");
    const theirs = await replaced();
    server.offline = false;
    pressDone();
    await endsVoid(theirs);
  });

  it("KeyDecline.md:25 the declined road ends without a word", async () => {
    server.offline = true;
    open();
    decline();
    await screen.findByTestId("key_decline_line");
    const theirs = await replaced();
    server.offline = false;
    fireEvent.click(screen.getByTestId("backup_decline_confirm"));
    await endsSilently(theirs);
  });

  it("RecoveryCode.md:37 opened from settings, the code road ends void there", async () => {
    server.offline = true;
    open("settings");
    await codeTypedBack();
    pressDone();
    await screen.findByTestId("backup_code_fault");
    const theirs = await replaced();
    server.offline = false;
    pressDone();
    await endsVoid(theirs, "/settings");
    expect(replace).not.toHaveBeenCalledWith("/");
  });

  it("KeyDecline.md:25 opened from settings, the declined road ends there without a word", async () => {
    server.offline = true;
    open("settings");
    decline();
    await screen.findByTestId("key_decline_line");
    const theirs = await replaced();
    server.offline = false;
    fireEvent.click(screen.getByTestId("backup_decline_confirm"));
    await endsSilently(theirs, "/settings");
    expect(replace).not.toHaveBeenCalledWith("/");
  });
});

// THE SEED GOES ONCE ITS BACKUP IS UP, and only the seed that backup holds.
describe("the wipe after the upload", () => {
  it.each([
    ["not attached yet", false],
    ["attached", true],
  ])("KeyCeremony.md:35 another tab's key put there while the upload is out keeps its seed, %s", async (_, attached) => {
    let theirs: Slot | null = null;
    server.whileUploading = async () => {
      theirs = await replaced(attached);
    };
    open();
    await codeTypedBack();
    pressDone();
    await waitFor(() => expect(server.uploads).toHaveLength(1));
    await settle();
    expect(theirs).not.toBeNull();
    expect(await held(A)).toEqual(theirs);
  });

  // Green with or without the look at the slot: it guards against a look that
  // refuses the wipe because the retry itself saved no key.
  it("RecoveryCode.md:43 a retry after an upload that reached nobody still wipes the seed", async () => {
    server.whileUploading = async () => "lost";
    open();
    const code = await codeTypedBack();
    pressDone();
    await screen.findByTestId("backup_code_fault");
    const { key, seedOf } = await held(A);
    expect(seedOf).toBe(key);

    server.whileUploading = null;
    pressDone();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(await sealedUnder(server.uploads[0]!, code)).toBe(key);
    await waitFor(async () => expect(await held(A)).toEqual({ key, seedOf: null, blob: null, handshakes: [] }));
  });

  it("SignOutConfirm.md:39 another account signing in while the slot is looked at keeps its own seed", async () => {
    let hear = () => {};
    server.whileUploading = async () => {
      plan = { at: { write: "actor", when: "starts", reads: true }, act: () => void (hear = writeFromAnotherTab(B)) };
    };
    open();
    await codeTypedBack();
    pressDone();
    await waitFor(() => expect(server.uploads).toHaveLength(1));
    await settle();
    // The slot was looked at before the wipe, and the other account came in then.
    expect(plan).toBeNull();
    await bUntouched();
    hear();
  });
});

it.each([
  ["once the key is written", { write: "actor", when: "lands" }],
  ["once the old backup is gone", { write: "pendingBackup", when: "lands" }],
] as const)("RecoveryCode.md:43 a slot emptied %s: the next press keeps and backs up that key", async (_, point) => {
  open();
  const code = await codeTypedBack();
  await pressedWhile(
    point,
    pressDone,
    () => custodyOf(A).restoreKeyMaterial({ account: A, actor: undefined, blob: undefined, handshakes: [] }),
    true,
  );
  await screen.findByTestId("backup_code_fault");
  expect(await held(A)).toEqual({ key: null, seedOf: null, blob: null, handshakes: [] });

  pressDone();
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
  const { key } = await held(A);
  expect(server.attached).toBe(key);
  expect(await sealedUnder(server.uploads[0]!, code)).toBe(key);
  await waitFor(async () => expect(await held(A)).toEqual({ key, seedOf: null, blob: null, handshakes: [] }));
});

// WHAT THE READER IS TOLD IS READ OFF THE SLOT AS IT STANDS AT THE ANSWER. The
// ceremony's own steps look at it no more once the key is attached, so the
// other tab's key may have come since.
const emptied = () =>
  custodyOf(A).restoreKeyMaterial({ account: A, actor: undefined, blob: undefined, handshakes: [] });

/** Nothing said and nowhere gone: no snackbar, no fault line on either road. */
function saidNothing() {
  expect(replace).not.toHaveBeenCalled();
  expect(screen.queryByTestId("carried-snackbar")).toBeNull();
  expect(screen.queryByTestId("backup_code_fault")).toBeNull();
  expect(screen.queryByTestId("key_decline_line")).toBeNull();
}

describe("the code road's answer once the key was attached", () => {
  /** The code road's press, with `during` while its upload is out. */
  async function pressedWithUpload(during: () => Promise<Answered>, from: string | null = null) {
    server.whileUploading = during;
    open(from);
    await codeTypedBack();
    pressDone();
  }

  /** `endsVoid`, whatever was uploaded: the other key stands, and no line or Retry. */
  async function isToldVoid(home = "/") {
    await waitFor(() => expect(replace).toHaveBeenCalledWith(home));
    const said = (await screen.findByTestId("carried-snackbar")).textContent;
    expect(said).toContain("That code doesn't work for this account. You can make a new one in settings.");
    expect(said).not.toContain(KEY_MADE_AND_BACKED_UP);
    expect(screen.queryByTestId("backup_code_fault")).toBeNull();
    expect(screen.queryByText("Retry")).toBeNull();
  }

  it.each([
    ["attached", true, null, "/"],
    ["not attached yet", false, null, "/"],
    ["attached, opened from settings", true, "settings", "/settings"],
  ])("RecoveryCode.md:37 a backup that landed over another tab's key ends void, that key %s", async (_, attached, from, home) => {
    let theirs: Slot | null = null;
    await pressedWithUpload(async () => {
      theirs = await replaced(attached);
    }, from);
    await isToldVoid(home);
    expect(server.uploads).toHaveLength(1);
    expect(await held(A)).toEqual(theirs);
  });

  it.each(["SIGNATURE_INVALID", "INTERNAL", "lost"] as const)(
    "RecoveryCode.md:37 an upload answered %s over another tab's key ends void at that press",
    async (answered) => {
      let theirs: Slot | null = null;
      await pressedWithUpload(async () => {
        theirs = await replaced();
        return answered;
      });
      await isToldVoid();
      expect(await held(A)).toEqual(theirs);
    },
  );

  it("RecoveryCode.md:37 a key replaced after a fault: the retry the server refuses for good ends void", async () => {
    await pressedWithUpload(async () => "lost");
    expect((await screen.findByTestId("backup_code_fault")).textContent).toContain(NO_ANSWER_LINE);
    const theirs = await replaced();
    server.whileUploading = async () => "SIGNATURE_INVALID";
    pressDone();
    await isToldVoid();
    expect(await held(A)).toEqual(theirs);
  });

  it.each([
    ["this press's key still in the slot", async () => {}],
    ["an emptied slot", emptied],
  ])("RecoveryCode.md:45 a refused upload over %s keeps its line, and the press stays the retry", async (_, meanwhile) => {
    await pressedWithUpload(async () => {
      await meanwhile();
      return "SIGNATURE_INVALID";
    });
    expect((await screen.findByTestId("backup_code_fault")).textContent).toContain(NOT_THROUGH_LINE);
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByTestId("carried-snackbar")).toBeNull();

    server.whileUploading = null;
    pressDone();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect((await screen.findByTestId("carried-snackbar")).textContent).toContain(KEY_MADE_AND_BACKED_UP);
  });

  it("RecoveryCode.md:33 a backup that landed over an emptied slot reads as before", async () => {
    await pressedWithUpload(emptied);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect((await screen.findByTestId("carried-snackbar")).textContent).toContain(KEY_MADE_AND_BACKED_UP);
  });

  it.each(["SIGNATURE_INVALID", undefined] as const)(
    "SignOutConfirm.md:41 another account in by the answer (%s) is told nothing of it",
    async (answered) => {
      let hear = () => {};
      let theirs: Slot | null = null;
      await pressedWithUpload(async () => {
        theirs = await replaced();
        hear = writeFromAnotherTab(B);
        return answered;
      });
      await waitFor(() => expect(theirs).not.toBeNull());
      await settle();
      hear();
      saidNothing();
      expect(await held(A)).toEqual(theirs);
      await bUntouched();
    },
  );

  it("SignOutConfirm.md:41 another account signing in while the slot is looked at is told nothing", async () => {
    let hear = () => {};
    await pressedWithUpload(async () => {
      await replaced();
      plan = { at: { write: "actor", when: "starts", reads: true }, act: () => void (hear = writeFromAnotherTab(B)) };
      return "SIGNATURE_INVALID";
    });
    await waitFor(() => expect(server.attaches).toHaveLength(1));
    await settle();
    // The slot was looked at once the refusal was in, and the other account came in then.
    expect(plan).toBeNull();
    hear();
    saidNothing();
    await bUntouched();
  });
});

describe("the declined road's answer", () => {
  /** The declined road's press, with `during` while its attach is out. */
  function pressedWithAttach(during: () => Promise<Answered>, { refused = false, from = null as string | null } = {}) {
    server.refusesAttach = refused;
    server.whileAttaching = during;
    open(from);
    decline();
  }

  it.each([
    ["attached", true, null, "/"],
    ["not attached yet", false, null, "/"],
    ["attached, opened from settings", true, "settings", "/settings"],
  ])("KeyDecline.md:25 an attach that landed under another tab's key ends without a word, that key %s", async (_, attached, from, home) => {
    let theirs: Slot | null = null;
    pressedWithAttach(async () => {
      theirs = await replaced(attached);
    }, { from });
    await waitFor(() => expect(replace).toHaveBeenCalledWith(home));
    await endsSilently(theirs as unknown as Slot, home);
  });

  it.each(["INTERNAL", "lost"] as const)(
    "KeyDecline.md:25 an attach answered %s over another tab's key ends without a word",
    async (answered) => {
      let theirs: Slot | null = null;
      pressedWithAttach(
        async () => {
          theirs = await replaced();
          return answered;
        },
        { refused: true },
      );
      await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
      await endsSilently(theirs as unknown as Slot);
      expect(screen.queryByTestId("key_decline_line")).toBeNull();
      expect(screen.queryByText("Retry")).toBeNull();
    },
  );

  it.each([
    ["this press's key still in the slot", async () => {}],
    ["an emptied slot", emptied],
  ])("KeyDecline.md:21 a refused attach over %s keeps its line and Retry", async (_, meanwhile) => {
    pressedWithAttach(
      async () => {
        await meanwhile();
        return "INTERNAL";
      },
      { refused: true },
    );
    expect((await screen.findByTestId("key_decline_line")).textContent).toContain(NOT_THROUGH_LINE);
    expect(screen.getByTestId("backup_decline_confirm").textContent).toBe("Retry");
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByTestId("carried-snackbar")).toBeNull();
  });

  it.each([
    ["this press's key still in the slot", async () => {}],
    ["an emptied slot", emptied],
  ])("KeyDecline.md:15 an attach that landed over %s says so as before", async (_, meanwhile) => {
    pressedWithAttach(meanwhile);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect((await screen.findByTestId("carried-snackbar")).textContent).toContain(KEY_MADE_NO_BACKUP);
  });

  it("SignOutConfirm.md:41 another account signing in while the slot is looked at is told nothing", async () => {
    let hear = () => {};
    pressedWithAttach(async () => {
      await replaced();
      plan = { at: { write: "actor", when: "starts", reads: true }, act: () => void (hear = writeFromAnotherTab(B)) };
    });
    await waitFor(() => expect(server.attaches).toHaveLength(1));
    await settle();
    expect(plan).toBeNull();
    hear();
    saidNothing();
    await bUntouched();
  });
});

// A LOOK THAT CANNOT READ THE SLOT IS TAKEN ONCE MORE: one failed read is no
// answer about the slot.
describe("the slot cannot be read as the answer is in", () => {
  it.each([
    ["refused", "SIGNATURE_INVALID", 1],
    // The look before the wipe reads first, and fails too.
    ["landed", undefined, 2],
  ] as const)("RecoveryCode.md:37 an upload that was %s over another tab's key still ends void", async (_, answered, fails) => {
    let theirs: Slot | null = null;
    server.whileUploading = async () => {
      theirs = await replaced();
      readsFail(fails);
      return answered;
    };
    open();
    await codeTypedBack();
    pressDone();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect((await screen.findByTestId("carried-snackbar")).textContent).toContain(VOID_RECOVERY_CODE);
    expect(plan).toBeNull();
    expect(await held(A)).toEqual(theirs);
  });

  it.each([
    ["landed", undefined],
    ["was refused", "INTERNAL"],
  ] as const)("KeyDecline.md:25 an attach that %s under another tab's key still ends without a word", async (_, answered) => {
    let theirs: Slot | null = null;
    server.refusesAttach = answered !== undefined;
    server.whileAttaching = async () => {
      theirs = await replaced();
      readsFail(1);
      return answered;
    };
    open();
    decline();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    await endsSilently(theirs as unknown as Slot);
    expect(plan).toBeNull();
  });

  it("RecoveryCode.md:37 unreadable twice, the line stands and the next press ends void", async () => {
    server.whileUploading = async () => {
      await replaced();
      readsFail(2);
      return "SIGNATURE_INVALID";
    };
    open();
    await codeTypedBack();
    pressDone();
    expect((await screen.findByTestId("backup_code_fault")).textContent).toContain(NOT_THROUGH_LINE);
    server.whileUploading = async () => "SIGNATURE_INVALID";
    pressDone();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect((await screen.findByTestId("carried-snackbar")).textContent).toContain(VOID_RECOVERY_CODE);
  });
});

// "GIVEN THE KEY THIS DEVICE HOLDS" (KeyDecline.md:15, :17): the slot's own key
// decides, whose seed stays beside it until a backup of that key is up. The
// account's backup may be of another key.
describe("which line a taken decline says", () => {
  /** The account's backup as the ceremony opens, and as it is asked again; `asked` counts. */
  function backupReads(opening: boolean | null, again: () => boolean | null) {
    const stanceData = createStubStanceData();
    const reads = { stanceData, asked: 0 };
    stanceData.keyBackedUp = async () => (reads.asked++ === 0 ? opening : again());
    return reads;
  }

  const said = async () => (await screen.findByTestId("carried-snackbar")).textContent;

  /** Another tab's key attached since the ceremony opened: the decline keeps nothing over it. */
  async function openedOverTheirs(
    opening: boolean | null,
    again: () => boolean | null,
    { backed = false }: { backed?: boolean } = {},
  ) {
    const reads = backupReads(opening, again);
    open(null, reads.stanceData);
    await settle();
    await replaced();
    if (backed) await custodyOf(A).clearActorSeed();
    return { reads, theirs: await held(A) };
  }

  it.each([
    ["is there by now", false, true],
    ["was there at the opening and is there still", true, true],
    ["was there at the opening and the read does not answer", true, null],
    ["was not there and the read does not answer", false, null],
    ["is still not there", false, false],
  ])("KeyDecline.md:15 kept no key, the slot's key with its seed, and the account's backup %s", async (_, opening, again) => {
    const { theirs } = await openedOverTheirs(opening, () => again);
    decline();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(await said()).toContain(KEY_MADE_NO_BACKUP);
    expect(await held(A)).toEqual(theirs);
  });

  it.each([
    ["is there by now", false, true],
    ["was there at the opening and the read does not answer", true, null],
    ["was not there and the read does not answer", false, null],
  ])("KeyDecline.md:17 kept no key, the slot's key without its seed, and the account's backup %s", async (_, opening, again) => {
    const { theirs } = await openedOverTheirs(opening, () => again, { backed: true });
    decline();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(await said()).toContain(KEY_MADE_AND_BACKED_UP);
    expect(await held(A)).toEqual(theirs);
  });

  // A SEED CAN GO WITHOUT A BACKUP OF ITS KEY: another account's upload from
  // settings wipes whoever is active as it answers (backup.ts:164-165). An
  // account that has no backup at all has none of this key.
  it("KeyDecline.md:15 kept no key, the slot's key without its seed, and the account has no backup", async () => {
    const { reads, theirs } = await openedOverTheirs(false, () => false, { backed: true });
    decline();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(await said()).toContain(KEY_MADE_NO_BACKUP);
    expect(reads.asked).toBe(2);
    expect(await held(A)).toEqual(theirs);
  });

  it("SignOutConfirm.md:41 another account signing in while the account is asked over a key without its seed is told nothing", async () => {
    let hear: (() => void) | null = null;
    await openedOverTheirs(
      false,
      () => {
        hear = writeFromAnotherTab(B);
        return true;
      },
      { backed: true },
    );
    decline();
    await settle();
    expect(hear).not.toBeNull();
    (hear as unknown as () => void)();
    saidNothing();
    await bUntouched();
  });

  it("control: over a key without its seed, a backup read that throws leaves the line backed up", async () => {
    await openedOverTheirs(
      false,
      () => {
        throw new Error("no answer");
      },
      { backed: true },
    );
    decline();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(await said()).toContain(KEY_MADE_AND_BACKED_UP);
  });

  it("SignOutConfirm.md:41 signed out unheard while the account is asked: nothing said to nobody, and said at the return", async () => {
    let asked = 0;
    await openedOverTheirs(
      false,
      () => {
        asked += 1;
        if (asked === 1) {
          window.localStorage.removeItem("cogra.refreshToken");
          window.localStorage.removeItem("cogra.activeAccount");
        }
        return true;
      },
      { backed: true },
    );
    decline();
    await settle();
    expect(asked).toBeGreaterThan(0);
    fireEvent.focus(window);
    await settle();
    saidNothing();

    writeFromAnotherTab(A);
    fireEvent.focus(window);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(await said()).toContain(KEY_MADE_AND_BACKED_UP);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  // The app's own chain under the page: its store, its guard, its link and its
  // read of the account's backup, with tokens that name their account as the
  // server's do.
  it("control: KeyDecline.md:17 the account back unheard with the other one's token in hand: that one's backup is not asked for it", async () => {
    accessTokenOf = (account) => accessTokenLasting(900, { sub: account });
    act(() => tokenStore.save({ accessToken: accessTokenOf(A), refreshToken: `refresh-${A}`, accountId: A }));
    const askedAs: (string | null)[] = [];
    msw.use(
      gqlLink.query("KeyBackupState", ({ request }) => {
        const by = accountOf((request.headers.get("authorization") ?? "").replace("Bearer ", ""));
        askedAs.push(by);
        return HttpResponse.json({
          data: { me: { __typename: "User", id: by, keyBackupCreatedAt: by === A ? "2026-12-01T00:00:00Z" : null } },
        });
      }),
    );
    server.attached = aBefore.key;
    await custodyOf(A).clearActorSeed();
    let answer: (() => void) | null = null;
    server.whileAsked = () => new Promise<void>((resolve) => (answer = resolve));
    open(null, null);
    await waitFor(() => expect(askedAs).toEqual([A]));
    decline();
    await waitFor(() => expect(answer).not.toBeNull());

    switchInAnotherTab(B);
    await waitFor(() => expect(askedAs).toEqual([A, B]));
    await settle();
    writeFromAnotherTab(A);
    // Compared here, so that no token is ever printed.
    expect(accountOf(tokenStore.accessToken() ?? "") === B).toBe(true);
    (answer as unknown as () => void)();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(await said()).toContain(KEY_MADE_AND_BACKED_UP);
    expect(askedAs).toEqual([A, B]);
  });

  // WHERE THE SLOT DOES NOT SAY, the account's backup is the next best answer.
  it.each([
    ["is there by now", false, true, KEY_MADE_AND_BACKED_UP],
    ["was there at the opening and the read does not answer", true, null, KEY_MADE_AND_BACKED_UP],
    ["was not there and the read does not answer", false, null, KEY_MADE_NO_BACKUP],
    ["is still not there", false, false, KEY_MADE_NO_BACKUP],
  ])("KeyDecline.md:17 kept no key, the slot's custody unreadable, and the account's backup %s", async (_, opening, again, line) => {
    const { reads, theirs } = await openedOverTheirs(opening, () => again);
    readsFail(2, CUSTODY);
    decline();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(plan).toBeNull();
    expect(await said()).toContain(line);
    expect(reads.asked).toBe(2);
    expect(await held(A)).toEqual(theirs);
  });

  it("KeyDecline.md:17 kept no key and the slot emptied since: the account's backup says", async () => {
    const { reads } = await openedOverTheirs(false, () => true);
    server.whileAsked = emptied;
    decline();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(await said()).toContain(KEY_MADE_AND_BACKED_UP);
    expect(reads.asked).toBe(2);
  });

  // A "no" said over a slot that could not be read is not one about its key.
  it("KeyDecline.md:17 the account had no backup while the slot was unreadable, and the key is backed up by the return: a read without an answer says so", async () => {
    let asked = 0;
    await openedOverTheirs(false, () => {
      asked += 1;
      if (asked > 1) return null;
      // Another account comes in, unheard, once this answer is in.
      plan = { at: { write: "actor", when: "starts", reads: true }, act: () => void writeFromAnotherTab(B) };
      return false;
    });
    readsFail(2, CUSTODY);
    decline();
    await settle();
    expect([asked > 0, plan]).toEqual([true, null]);
    saidNothing();

    await custodyOf(A).clearActorSeed();
    writeFromAnotherTab(A);
    fireEvent.focus(window);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(await said()).toContain(KEY_MADE_AND_BACKED_UP);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("a backup read that throws is one that did not answer, and the dialog is not locked by it", async () => {
    await openedOverTheirs(true, () => {
      throw new Error("no answer");
    });
    readsFail(2, CUSTODY);
    decline();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(plan).toBeNull();
    expect(await said()).toContain(KEY_MADE_AND_BACKED_UP);
  });

  it("SignOutConfirm.md:41 another account signing in while the backup is asked is told nothing", async () => {
    let hear: (() => void) | null = null;
    await openedOverTheirs(false, () => {
      hear = writeFromAnotherTab(B);
      return true;
    });
    readsFail(2, CUSTODY);
    decline();
    await settle();
    expect(plan).toBeNull();
    expect(hear).not.toBeNull();
    (hear as unknown as () => void)();
    saidNothing();
    await bUntouched();
  });

  it("KeyDecline.md:15 a custody read that fails once is taken again, and the account is not asked", async () => {
    const { reads } = await openedOverTheirs(false, () => true);
    readsFail(1, CUSTODY);
    decline();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(plan).toBeNull();
    expect(await said()).toContain(KEY_MADE_NO_BACKUP);
    expect(reads.asked).toBe(1);
  });

  it("KeyDecline.md:15 a key this decline kept, its custody unreadable, has no backup", async () => {
    server.whileAttaching = async () => readsFail(2, CUSTODY);
    open(null, createStubStanceData({ noBackup: false }));
    decline();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(plan).toBeNull();
    expect(await said()).toContain(KEY_MADE_NO_BACKUP);
  });

  it("SignOutConfirm.md:41 another account signing in while the custody is read is told nothing", async () => {
    let hear = () => {};
    await openedOverTheirs(false, () => true);
    plan = { at: { write: CUSTODY, when: "starts", reads: true }, act: () => void (hear = writeFromAnotherTab(B)) };
    decline();
    await settle();
    expect(plan).toBeNull();
    hear();
    saidNothing();
    await bUntouched();
  });

  it("KeyDecline.md:15 a key this decline kept has no backup, whatever an earlier key's says", async () => {
    open(null, createStubStanceData({ noBackup: false }));
    decline();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect((await screen.findByTestId("carried-snackbar")).textContent).toContain(KEY_MADE_NO_BACKUP);
    expect(server.attached).toBe((await held(A)).key);
  });

  it("KeyDecline.md:15 the same at the retry of an attach that reached nobody", async () => {
    server.offline = true;
    open(null, createStubStanceData({ noBackup: false }));
    decline();
    await screen.findByTestId("key_decline_line");
    server.offline = false;
    fireEvent.click(screen.getByTestId("backup_decline_confirm"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect((await screen.findByTestId("carried-snackbar")).textContent).toContain(KEY_MADE_NO_BACKUP);
  });

  /** A decline whose attach lands while its answer, and the status read after it, are lost. */
  async function landedUnheard(stanceData: ReturnType<typeof createStubStanceData>) {
    server.whileAttaching = async () => {
      server.whileAsked = async () => "lost";
      return "lost";
    };
    const { client } = open(null, stanceData);
    decline();
    await screen.findByTestId("key_decline_line");
    server.whileAttaching = null;
    server.whileAsked = null;
    const { key, seedOf } = await held(A);
    expect([server.attached, seedOf]).toEqual([key, key]);
    return client;
  }

  it("KeyDecline.md:17 a key this decline kept, backed up from settings before the Retry", async () => {
    const client = await landedUnheard(createStubStanceData({ noBackup: false }));
    const guard: AuthGuard = { run: (send) => send(), prime: async () => {}, refresh: async () => false };
    const made = await createBackupManager({ client, guard, store: custodyOf(A) }).enable();
    if (made.kind !== "prepared") throw new Error(`settings answered ${made.kind}`);
    expect((await made.backup.upload()).kind).toBe("uploaded");

    fireEvent.click(screen.getByTestId("backup_decline_confirm"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(await said()).toContain(KEY_MADE_AND_BACKED_UP);
  });

  it("KeyDecline.md:15 a key this decline kept, its seed wiped before the Retry, in an account with no backup", async () => {
    await landedUnheard(createStubStanceData({ noBackup: true }));
    await custodyOf(A).clearActorSeed();
    fireEvent.click(screen.getByTestId("backup_decline_confirm"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(await said()).toContain(KEY_MADE_NO_BACKUP);
  });

  it("KeyDecline.md:15 declined again after a reload, over the key the first decline kept, with an older key's backup", async () => {
    await landedUnheard(createStubStanceData({ noBackup: false }));
    cleanup();
    open(null, createStubStanceData({ noBackup: false }));
    await settle();
    decline();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(await said()).toContain(KEY_MADE_NO_BACKUP);
  });
});

// "ANOTHER TAB REPLACED THE ACCOUNT'S KEY WHILE THE STEPS RAN" (KeyDecline.md:25)
// also where this ceremony kept none: the key it first saw in the slot is the
// account's, and another one stands there at the answer.
describe("a decline that kept no key, over a slot another tab changes while it runs", () => {
  it.each([
    ["the account runs on the first key, the other attached", undefined, true],
    ["the account runs on the first key, the other not attached yet", undefined, false],
    ["the status is not read, the other attached", "lost", true],
    ["the status is not read, the other not attached yet", "lost", false],
  ] as const)("KeyDecline.md:25 ends without a word, %s", async (_, answered, attached) => {
    server.attached = aBefore.key;
    let theirs: Slot | null = null;
    server.whileAsked = async () => {
      server.whileAsked = null;
      theirs = await replaced(attached);
      return answered;
    };
    open();
    decline();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    await endsSilently(theirs as unknown as Slot);
    expect(screen.queryByTestId("key_decline_line")).toBeNull();
    expect(server.attaches).toEqual([]);
  });

  it("KeyDecline.md:19 the first key still there: a status that is not read keeps its line and Retry", async () => {
    server.attached = aBefore.key;
    server.whileAsked = async () => "lost";
    open();
    decline();
    expect((await screen.findByTestId("key_decline_line")).textContent).not.toBe("");
    expect(screen.getByTestId("backup_decline_confirm").textContent).toBe("Retry");
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByTestId("carried-snackbar")).toBeNull();
  });
});

// THE ACCOUNT CAN GO AWAY AND COME BACK WHILE ITS PRESS IS OUT. Its dialog closed
// with it, so a second press can stand beside the first, over the same key.
describe("a second press of the account while its first is out", () => {
  /** Attaches the server took, each held until `answers[n]` lets the n-th go. */
  function attachesHeld() {
    const answers: ((said: Answered) => void)[] = [];
    server.whileAttaching = () => new Promise<Answered>((resolve) => answers.push(resolve));
    return answers;
  }

  /** One press out. */
  async function pressedOnce(from: string | null = null, flow = fakeFlow(), stanceData?: ReturnType<typeof createStubStanceData>) {
    const answers = attachesHeld();
    open(from, stanceData, flow.flow);
    decline();
    await waitFor(() => expect(answers).toHaveLength(1));
    return answers;
  }

  /** The first press out, the account gone and back since. */
  async function pressedAndBack(stanceData?: ReturnType<typeof createStubStanceData>, from: string | null = null) {
    const answers = await pressedOnce(from, undefined, stanceData);
    switchInAnotherTab(B);
    switchInAnotherTab(A);
    expect(screen.queryByTestId("key_decline")).toBeNull();
    return answers;
  }

  async function pressedTwice(stanceData?: ReturnType<typeof createStubStanceData>, from: string | null = null) {
    const answers = await pressedAndBack(stanceData, from);
    decline();
    await waitFor(() => expect(answers).toHaveLength(2));
    return answers;
  }

  /** Other words over the ending's: one said again would take their place. */
  const READ = "read and gone";

  /** The ending is said, and not again whatever comes and goes after it. */
  async function toldOnce(line: string, home = "/") {
    await waitFor(() => expect(replace).toHaveBeenCalledWith(home));
    expect((await screen.findByTestId("carried-snackbar")).textContent).toContain(line);
    act(() => carrySnackbar(READ));
    switchInAnotherTab(B);
    switchInAnotherTab(A);
    fireEvent.focus(window);
    await settle();
    expect(screen.getByTestId("carried-snackbar").textContent).toContain(READ);
    expect(replace).toHaveBeenCalledTimes(1);
  }

  it("KeyDecline.md:13 the first press's fault leaves the second one's dialog as it is", async () => {
    server.refusesAttach = true;
    const answers = await pressedTwice();
    answers[0]!("INTERNAL");
    await settle();
    expect(screen.queryByTestId("key_decline_line")).toBeNull();
    fireEvent.click(screen.getByTestId("backup_decline_confirm"));
    fireEvent.click(screen.getByTestId("backup_decline_cancel"));
    await settle();
    expect(answers).toHaveLength(2);
    expect(screen.getByTestId("key_decline")).toBeInTheDocument();

    answers[1]!("INTERNAL");
    expect((await screen.findByTestId("key_decline_line")).textContent).toContain(NOT_THROUGH_LINE);
    expect(screen.getByTestId("backup_decline_confirm").textContent).toBe("Retry");
  });

  it.each([
    ["the first answered first", 0, 1],
    ["the second answered first", 1, 0],
  ])("KeyDecline.md:15 both land, %s: the ceremony ends once, by the second", async (_, earlier, later) => {
    const answers = await pressedTwice();
    answers[earlier]!(undefined);
    await settle();
    expect(replace).toHaveBeenCalledTimes(earlier);
    answers[later]!(undefined);
    await settle();
    expect(replace).toHaveBeenCalledTimes(1);
    expect((await screen.findByTestId("carried-snackbar")).textContent).toContain(KEY_MADE_NO_BACKUP);
  });

  it("KeyDecline.md:15 the first landed and the second's answers lost: the ending is said, and no fault line stands", async () => {
    const answers = await pressedTwice();
    answers[0]!(undefined);
    await settle();
    expect(replace).not.toHaveBeenCalled();
    server.whileAsked = async () => "lost";
    answers[1]!("lost");
    await settle();
    expect(screen.queryByTestId("key_decline_line")).toBeNull();
    fireEvent.click(screen.getByTestId("backup_decline_cancel"));
    await toldOnce(KEY_MADE_NO_BACKUP);
  });

  it("KeyDecline.md:15 the second ended in a fault and the first landed after: said once, and its line goes", async () => {
    const answers = await pressedTwice();
    server.whileAsked = async () => "lost";
    answers[1]!("lost");
    await screen.findByTestId("key_decline_line");
    server.whileAsked = null;
    answers[0]!(undefined);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(screen.queryByTestId("key_decline_line")).toBeNull();
    await toldOnce(KEY_MADE_NO_BACKUP);
  });

  it("KeyDecline.md:15 the account said it has no backup to the first, and does not answer the second", async () => {
    const stanceData = createStubStanceData();
    let backup: boolean | null = false;
    let reads = 0;
    stanceData.keyBackedUp = async () => {
      reads += 1;
      return backup;
    };
    const answers = await pressedTwice(stanceData);
    await custodyOf(A).clearActorSeed();
    const before = reads;
    answers[0]!(undefined);
    await settle();
    expect(reads).toBe(before + 1);
    expect(replace).not.toHaveBeenCalled();
    backup = null;
    answers[1]!(undefined);
    await toldOnce(KEY_MADE_NO_BACKUP);
  });

  it("KeyDecline.md:15 a press made after another one's ending, before the page has gone, says and attaches nothing more", async () => {
    const answers = await pressedAndBack();
    fireEvent.click(screen.getByTestId("keyCeremony.later"));
    answers[0]!(undefined);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect((await screen.findByTestId("carried-snackbar")).textContent).toContain(KEY_MADE_NO_BACKUP);
    act(() => carrySnackbar(READ));
    fireEvent.click(screen.getByTestId("backup_decline_confirm"));
    await settle();
    expect(screen.getByTestId("carried-snackbar").textContent).toContain(READ);
    expect(server.attaches).toHaveLength(1);
  });

  // "hidden under another account and there again when it returns" (SignOutConfirm.md:41).
  describe("a taken ending that finds another account in", () => {
    /** How this tab learns that the first account is back. */
    const RETURNS: readonly (readonly [string, () => Hear])[] = [
      ["heard of", () => (switchInAnotherTab(A), () => {})],
      ["not heard of, the window focused", () => returnedUnheard(() => fireEvent.focus(window))],
      ["not heard of, the tab shown", () => returnedUnheard(() => fireEvent(document, new Event("visibilitychange")))],
      ["not heard of, the page shown again", () => returnedUnheard(() => fireEvent(window, new Event("pageshow")))],
    ];

    function returnedUnheard(arrives: () => void): Hear {
      const hear = writeFromAnotherTab(A);
      arrives();
      return hear;
    }

    it.each(RETURNS)("one press landed: said once its account is back, %s", async (_, comesBack) => {
      const answers = await pressedOnce();
      switchInAnotherTab(B);
      answers[0]!(undefined);
      await settle();
      fireEvent.focus(window);
      await settle();
      saidNothing();

      const hear = comesBack();
      await toldOnce(KEY_MADE_NO_BACKUP);
      hear();
      await settle();
      expect(replace).toHaveBeenCalledTimes(1);
      await bUntouched();
    });

    it.each(RETURNS)("the first dropped for the second, which landed there: said once its account is back, %s", async (_, comesBack) => {
      const answers = await pressedTwice();
      answers[0]!(undefined);
      await settle();
      switchInAnotherTab(B);
      answers[1]!(undefined);
      await settle();
      saidNothing();

      const hear = comesBack();
      await toldOnce(KEY_MADE_NO_BACKUP);
      hear();
      await settle();
      expect(replace).toHaveBeenCalledTimes(1);
      await bUntouched();
    });

    /** Pressed, and landed under another account; no event of either change comes, only what a render reads off the store. */
    async function landedUnheardOf(from: string | null = null, flow = fakeFlow()) {
      const answers = await pressedOnce(from, flow);
      writeFromAnotherTab(B);
      answers[0]!(undefined);
      await settle();
      saidNothing();
      writeFromAnotherTab(A);
      return flow;
    }

    it.each([
      ["Go back", "backup_decline_cancel"],
      ["control: a new press", "backup_decline_confirm"],
    ])("nothing heard of either change, opening the dialog again gives the ending, %s after it: said once", async (_, control) => {
      await landedUnheardOf();
      fireEvent.click(screen.getByTestId("keyCeremony.later"));
      fireEvent.click(screen.getByTestId(control));
      await toldOnce(KEY_MADE_NO_BACKUP);
      expect(server.attaches).toHaveLength(1);
    });

    it("KeyDecline.md:15 the registration loop finds the key attached first: the page leaves with the line, where it began", async () => {
      const flow = await landedUnheardOf("settings");
      act(() => flow.emit({ kind: "awaitingApproval", emailVerified: true, keyAttached: true, keyOnDevice: true }));
      await toldOnce(KEY_MADE_NO_BACKUP, "/settings");
      expect(replace).not.toHaveBeenCalledWith("/");
    });

    const ATTACHED = { kind: "awaitingApproval", emailVerified: true, keyAttached: true, keyOnDevice: true } as const;

    it.each([
      [
        "nobody",
        () => {
          window.localStorage.removeItem("cogra.refreshToken");
          window.localStorage.removeItem("cogra.activeAccount");
        },
      ],
      ["another account", () => void writeFromAnotherTab(B)],
    ])("KeyDecline.md:15 the registration loop found the key attached, and %s is signed in unheard as the attach answers: said at the return", async (_, leaves) => {
      const flow = fakeFlow();
      const answers = await pressedOnce("settings", flow);
      act(() => flow.emit(ATTACHED));
      leaves();
      answers[0]!(undefined);
      await settle();
      saidNothing();

      writeFromAnotherTab(A);
      fireEvent.focus(window);
      await toldOnce(KEY_MADE_NO_BACKUP, "/settings");
    });

    it("KeyDecline.md:15 the other account's own loop finds its key attached: the ending still waits for the return", async () => {
      const flow = fakeFlow();
      const answers = await pressedOnce("settings", flow);
      switchInAnotherTab(B);
      answers[0]!(undefined);
      await settle();
      act(() => flow.emit(ATTACHED));
      await settle();
      saidNothing();

      switchInAnotherTab(A);
      await toldOnce(KEY_MADE_NO_BACKUP, "/settings");
    });

    /**
     * Landed under another account over a key whose seed is gone, the account
     * back and asked about its backup; `answer` says that there is one, to this
     * and to every later question.
     */
    async function askedAtTheReturn() {
      const stanceData = createStubStanceData();
      const asked: ((backup: boolean) => void)[] = [];
      let holds = false;
      stanceData.keyBackedUp = () => (holds ? new Promise((resolve) => asked.push(resolve)) : Promise.resolve(true));
      const answers = await pressedOnce(null, undefined, stanceData);
      switchInAnotherTab(B);
      answers[0]!(undefined);
      await settle();
      await custodyOf(A).clearActorSeed();
      holds = true;
      switchInAnotherTab(A);
      // The page's own question as the account comes in, and the ending's.
      await waitFor(() => expect(asked).toHaveLength(2));
      return async () => {
        holds = false;
        for (const resolve of asked.splice(0)) resolve(true);
        await settle();
      };
    }

    it("the tab hidden while the ending is read: said once the reader is there to read it", async () => {
      const answer = await askedAtTheReturn();
      act(() => setsPageVisibility("hidden"));
      await answer();
      saidNothing();
      act(() => setsPageVisibility("visible"));
      await toldOnce(KEY_MADE_AND_BACKED_UP);
    });

    it("RecoveryCode.md:37 a code screen opened while the ending is read: it stays, and ends void", async () => {
      const answer = await askedAtTheReturn();
      const code = await codeTypedBack();
      await answer();
      saidNothing();
      expect(screen.getByTestId("recoveryCode.code.value").textContent === code).toBe(true);
      pressDone();
      await toldOnce(VOID_RECOVERY_CODE);
    });

    /** `Show my code` pressed, its key held in the making; the answer lets it be made. */
    async function showPressed() {
      const derive = crypto.subtle.deriveBits.bind(crypto.subtle);
      let made: (() => void) | null = null;
      vi.spyOn(crypto.subtle, "deriveBits").mockImplementationOnce(async (...how) => {
        await new Promise<void>((resolve) => (made = resolve));
        return derive(...how);
      });
      fireEvent.click(screen.getByTestId("keyCeremony.create"));
      fireEvent.click(screen.getByTestId("key_confirm_show"));
      await waitFor(() => expect(made).not.toBeNull());
      return made as unknown as () => void;
    }

    it("RecoveryCode.md:37 the code's key still in the making as the ending is read: the code screen comes and stays", async () => {
      const answer = await askedAtTheReturn();
      const make = await showPressed();
      await answer();
      saidNothing();
      make();
      await screen.findByTestId("recoveryCode.code.value");
      await settle();
      saidNothing();
    });

    it("control: the account away before its code could show: no code screen comes, and the ending is said at the return", async () => {
      const answers = await pressedAndBack();
      const make = await showPressed();
      switchInAnotherTab(B);
      answers[0]!(undefined);
      await settle();
      make();
      await settle();
      expect(screen.queryByTestId("recoveryCode.code.value")).toBeNull();
      saidNothing();
      switchInAnotherTab(A);
      await toldOnce(KEY_MADE_NO_BACKUP);
    });

    // The page is drawn for the account all along, so neither its return nor
    // the dialog's opening is seen: only the closing asks.
    it("control: KeyDecline.md:15 the account away and back unheard while the ending is read: Go back gives it", async () => {
      const answer = await askedAtTheReturn();
      writeFromAnotherTab(B);
      await answer();
      writeFromAnotherTab(A);
      fireEvent.click(screen.getByTestId("keyCeremony.later"));
      await settle();
      saidNothing();
      fireEvent.click(screen.getByTestId("backup_decline_cancel"));
      await toldOnce(KEY_MADE_AND_BACKED_UP);
    });

    it("the account back while the tab is hidden: said once the reader is there to read it", async () => {
      const answers = await pressedOnce();
      switchInAnotherTab(B);
      answers[0]!(undefined);
      await settle();
      act(() => setsPageVisibility("hidden"));
      switchInAnotherTab(A);
      await settle();
      saidNothing();
      act(() => setsPageVisibility("visible"));
      await toldOnce(KEY_MADE_NO_BACKUP);
    });

    it("KeyDecline.md:17 the key was backed up from settings since: the line is read as it is said", async () => {
      const answers = await pressedOnce(null, undefined, createStubStanceData({ noBackup: false }));
      switchInAnotherTab(B);
      answers[0]!(undefined);
      await settle();
      await custodyOf(A).clearActorSeed();
      switchInAnotherTab(A);
      await toldOnce(KEY_MADE_AND_BACKED_UP);
    });

    it("KeyDecline.md:25 another tab's key stands there by the return: ends without a word", async () => {
      const answers = await pressedOnce();
      switchInAnotherTab(B);
      answers[0]!(undefined);
      await settle();
      const theirs = await replaced();
      switchInAnotherTab(A);
      await endsSilently(theirs);
      expect(replace).toHaveBeenCalledTimes(1);
    });

    it("KeyDecline.md:23 approved meanwhile: into the feed at the return, without a word", async () => {
      const answers = await pressedTwice(undefined, "settings");
      server.attached = bBefore.key;
      server.approved = true;
      answers[0]!(undefined);
      await settle();
      expect(replace).not.toHaveBeenCalled();
      switchInAnotherTab(B);
      answers[1]!(undefined);
      await settle();
      switchInAnotherTab(A);
      await endsSilently(aBefore);
      expect(replace).toHaveBeenCalledTimes(1);
    });

    it("control: a code screen the account opened since stays as it is", async () => {
      const answers = await pressedAndBack();
      const code = await codeTypedBack();
      switchInAnotherTab(B);
      answers[0]!(undefined);
      await settle();
      switchInAnotherTab(A);
      fireEvent.focus(window);
      await settle();
      expect(server.attachesAnswered).toBe(1);
      expect(screen.getByTestId("recoveryCode.code.value").textContent === code).toBe(true);
      saidNothing();
    });
  });

  // "its Signed … snackbar and its result stand under that account alone, hidden
  // under another account and there again when it returns" (SignOutConfirm.md:41);
  // "NEVER the dialog closes silently" (KeyDecline.md:15).
  it("control: the account back without a second press is told that its key was made", async () => {
    const answers = await pressedAndBack();
    answers[0]!(undefined);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect((await screen.findByTestId("carried-snackbar")).textContent).toContain(KEY_MADE_NO_BACKUP);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("a fault that answers once its dialog is gone leaves no line in the next one", async () => {
    server.refusesAttach = true;
    const answers = await pressedAndBack();
    answers[0]!("INTERNAL");
    await settle();
    fireEvent.click(screen.getByTestId("keyCeremony.later"));
    expect(screen.queryByTestId("key_decline_line")).toBeNull();
    expect(screen.getByTestId("backup_decline_confirm").textContent).toBe("I accept the risk");
  });
});
