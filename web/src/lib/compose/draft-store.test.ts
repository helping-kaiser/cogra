// @vitest-environment jsdom

import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";

import { idbTransact } from "@/lib/idb-transact";
import {
  STORE,
  createComposeDraftStore,
  draftIsWorthKeeping,
  draftSummary,
  open,
  type ComposeDraftStore,
} from "./draft-store";
import { emptyWizard, postRequestOf, wizardReducer, type WizardState } from "./wizard";
import { intentOf } from "./same-signing";
import { newTagDraft } from "@/lib/topics/draft";

/** The digests a finished upload is held to — custody of the draft it belongs to. */
const KNOWN = { digest: "11".repeat(32), uploadDigest: "22".repeat(32), mime: "image/webp" };

const ACCOUNT_A = "11111111-1111-4111-8111-111111111111";
const ACCOUNT_B = "22222222-2222-4222-8222-222222222222";

function draft(...changes: ((s: WizardState) => WizardState)[]): WizardState {
  return changes.reduce((state, change) => change(state), emptyWizard());
}

const picked = (id: string) => (state: WizardState) =>
  wizardReducer(state, {
    type: "pick",
    assets: [{ id, file: new Blob([new Uint8Array([7]) as BlobPart]) }],
  });

let account: string | null;
let composeDraftStore: ComposeDraftStore;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  account = ACCOUNT_A;
  composeDraftStore = createComposeDraftStore({ activeAccountId: () => account });
});

describe("the local draft", () => {
  it("is absent until something is saved", async () => {
    expect(await composeDraftStore.load()).toBeNull();
  });

  it("brings the pictures back, not just the words", async () => {
    const state = draft(picked("a0"), (s) =>
      wizardReducer(s, { type: "title", title: "Salt maps of the coast road" }),
    );
    await composeDraftStore.save(state);

    const restored = await composeDraftStore.load();
    expect(restored!.title).toBe("Salt maps of the coast road");
    expect(restored!.assets).toHaveLength(1);
    expect(restored!.assets[0]!.file).toBeInstanceOf(Blob);
    expect(await restored!.assets[0]!.file.text()).toBe(await state.assets[0]!.file.text());
  });

  it("resumes on the step the draft was left on", async () => {
    const state = draft(picked("a0"), (s) => wizardReducer(s, { type: "advance" }));
    expect(state.step).toBe("crop");
    await composeDraftStore.save(state);
    expect((await composeDraftStore.load())!.step).toBe("crop");
  });

  it("restarts an upload that the reload interrupted", async () => {
    const state = draft(
      picked("a0"),
      picked("a1"),
      (s) => wizardReducer(s, { type: "upload", id: "a0", upload: { kind: "uploading" } }),
      (s) => wizardReducer(s, { type: "upload", id: "a1", upload: { kind: "encoding" } }),
    );
    await composeDraftStore.save(state);

    const restored = await composeDraftStore.load();
    expect(restored!.assets.map((a) => a.upload)).toEqual([
      { kind: "waiting" },
      { kind: "waiting" },
    ]);
  });

  it("keeps an id an upload already earned, because the asset row is immutable", async () => {
    const state = draft(picked("a0"), (s) =>
      wizardReducer(s, { type: "upload", id: "a0", upload: { kind: "done", mediaId: "m-1", media: KNOWN } }),
    );
    await composeDraftStore.save(state);
    expect((await composeDraftStore.load())!.assets[0]!.upload).toEqual({
      kind: "done",
      mediaId: "m-1",
      media: KNOWN,
    });
  });

  // The intent check holds a restored draft's pictures to the digests they
  // were uploaded with, so those digests are custody of the draft: they come
  // back with it, and they leave with it on sign-out (the draft's own fate).
  it("the_upload_digest_survives_a_restart_with_the_draft", async () => {
    const state = draft(picked("a0"), (s) =>
      wizardReducer(s, { type: "upload", id: "a0", upload: { kind: "done", mediaId: "m-1", media: KNOWN } }),
    );
    await composeDraftStore.save(state);
    const restored = (await composeDraftStore.load())!.assets[0]!.upload;
    expect(restored.kind === "done" ? restored.media?.uploadDigest : null).toBe(KNOWN.uploadDigest);
  });

  // Sign-out clears the draft through this store (draft-custody.ts); the
  // digests ride inside the draft record, so nothing of them outlives it.
  it("the_upload_digest_leaves_with_the_draft_on_sign_out", async () => {
    const state = draft(picked("a0"), (s) =>
      wizardReducer(s, { type: "upload", id: "a0", upload: { kind: "done", mediaId: "m-1", media: KNOWN } }),
    );
    await composeDraftStore.save(state);
    await composeDraftStore.clear();
    expect(await composeDraftStore.load()).toBeNull();
  });

  it("re-sends an upload saved before the upload digest existed rather than signing it blind", async () => {
    const state = draft(picked("a0"), (s) =>
      wizardReducer(s, { type: "upload", id: "a0", upload: { kind: "done", mediaId: "m-1" } }),
    );
    await composeDraftStore.save(state);
    expect((await composeDraftStore.load())!.assets[0]!.upload).toEqual({ kind: "waiting" });
  });

  // `autoCover` carries a Blob exactly like `cover` does, and needs the same
  // bytes-on-disk treatment — the in-memory IndexedDB this suite runs
  // against does not clone Blobs, so a field left unconverted would come
  // back broken rather than merely untested.
  it("brings the silent auto-cover back the same way a chosen one comes back", async () => {
    const state = draft(
      (s) =>
        wizardReducer(s, { type: "pick", assets: [{ id: "v0", file: new Blob(["v"]), kind: "video" }] }),
      (s) =>
        wizardReducer(s, {
          type: "autoCover",
          cover: { id: "auto0", file: new Blob(["frame-one"]), frame: 0, upload: { kind: "uploading" } },
        }),
    );
    await composeDraftStore.save(state);

    const restored = await composeDraftStore.load();
    expect(restored!.autoCover).not.toBeNull();
    expect(restored!.autoCover!.file).toBeInstanceOf(Blob);
    expect(await restored!.autoCover!.file.text()).toBe("frame-one");
    // In flight when the tab closed, so it starts again rather than being
    // trusted to have landed.
    expect(restored!.autoCover!.upload).toEqual({ kind: "waiting" });

    const done = draft(
      () => state,
      (s) =>
        wizardReducer(s, {
          type: "autoCoverUpload",
          upload: { kind: "done", mediaId: "m-auto0", media: KNOWN },
        }),
    );
    await composeDraftStore.save(done);
    expect((await composeDraftStore.load())!.autoCover!.upload).toEqual({
      kind: "done",
      mediaId: "m-auto0",
      media: KNOWN,
    });
  });

  // A draft saved before this field existed carries no `autoCover` key at
  // all — `undefined`, not `null` — and `restored()` has to read that as
  // "none" rather than handing the wizard a field its own type promises will
  // never be missing.
  it("reads a draft with no auto-cover field at all as having none", async () => {
    const legacyState: Record<string, unknown> = { ...emptyWizard(), cover: null };
    delete legacyState.autoCover;
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open("cogra.compose", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("draft");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction("draft", "readwrite");
        tx.objectStore("draft").put(
          { schema: 1, savedAt: "2026-09-01T00:00:00Z", state: legacyState },
          ACCOUNT_A,
        );
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onabort = () => reject(tx.error);
      };
    });

    expect((await composeDraftStore.load())!.autoCover).toBeNull();
  });

  it("replaces rather than accumulates, and clears on demand", async () => {
    await composeDraftStore.save(draft(picked("a0")));
    await composeDraftStore.save(draft(picked("b0"), picked("b1")));
    expect((await composeDraftStore.load())!.assets).toHaveLength(2);

    await composeDraftStore.clear();
    expect(await composeDraftStore.load()).toBeNull();
  });

  // The published draft that came back. `save` has to read every picked blob
  // before it can write, so a save that began before the post was signed is
  // still reading when `clear` runs — and its write lands afterwards.
  it("does not let a save that began before the clear write the draft back", async () => {
    let release!: (bytes: ArrayBuffer) => void;
    const held = new Promise<ArrayBuffer>((resolve) => {
      release = resolve;
    });
    const state = draft(picked("a0"));
    const slow = {
      type: "image/webp",
      arrayBuffer: () => held,
    } as unknown as Blob;
    const saving = composeDraftStore.save({
      ...state,
      assets: [{ ...state.assets[0]!, file: slow }],
    });

    await composeDraftStore.clear();
    release(new Uint8Array([7]).buffer);
    await saving;

    expect(await composeDraftStore.load()).toBeNull();
  });

  it("still saves normally once the cleared draft has been replaced by a new one", async () => {
    await composeDraftStore.save(draft(picked("a0")));
    await composeDraftStore.clear();

    await composeDraftStore.save(draft(picked("b0")));
    expect((await composeDraftStore.load())!.assets).toHaveLength(1);
  });

  // A shared browser is the case: one reader's unpublished words and pictures
  // must not be waiting in the composer for whoever signs in next.
  it("belongs to the account that wrote it", async () => {
    await composeDraftStore.save(
      draft((s) => wizardReducer(s, { type: "title", title: "A's unpublished post" })),
    );

    account = ACCOUNT_B;
    expect(await composeDraftStore.load()).toBeNull();
    await composeDraftStore.save(
      draft((s) => wizardReducer(s, { type: "title", title: "B's own" })),
    );

    account = ACCOUNT_A;
    expect((await composeDraftStore.load())!.title).toBe("A's unpublished post");
  });

  it("clears its own account's draft and leaves the other's", async () => {
    await composeDraftStore.save(draft(picked("a0")));
    account = ACCOUNT_B;
    await composeDraftStore.save(draft(picked("b0")));

    account = ACCOUNT_A;
    await composeDraftStore.clear();
    expect(await composeDraftStore.load()).toBeNull();

    account = ACCOUNT_B;
    expect((await composeDraftStore.load())!.assets).toHaveLength(1);
  });

  it("has nowhere to put a draft with nobody signed in", async () => {
    account = null;
    await composeDraftStore.save(draft(picked("a0")));
    expect(await composeDraftStore.load()).toBeNull();
  });

  // SignOutConfirm.md:41, :79: a caller holding one account's words names it,
  // and what it writes never reaches the account that came after.
  it("a save for an account no longer active lands in nobody's slot", async () => {
    account = ACCOUNT_B;
    await composeDraftStore.save(draft((s) => wizardReducer(s, { type: "title", title: "B's own" })));
    await composeDraftStore.save(draft(picked("a0")), ACCOUNT_A);
    expect((await composeDraftStore.load())!.title).toBe("B's own");
    account = ACCOUNT_A;
    expect(await composeDraftStore.load()).toBeNull();
  });

  // A late write of plaintext would undo a device lock (sign-out-custody §3.5).
  it("nor in any slot at all", async () => {
    account = ACCOUNT_B;
    await composeDraftStore.save(draft(picked("a0")), ACCOUNT_A);
    const keys = await idbTransact(open(indexedDB), STORE, "readonly", "the test", (store) => {
      const all = store.getAllKeys();
      return () => all.result;
    });
    expect(keys).toEqual([]);
  });

  it("a clear for an account no longer active clears nobody's draft", async () => {
    await composeDraftStore.save(draft(picked("a0")));
    account = ACCOUNT_B;
    await composeDraftStore.save(draft(picked("b0")));
    await composeDraftStore.clear(ACCOUNT_A);
    expect(await composeDraftStore.load()).not.toBeNull();
    account = ACCOUNT_A;
    expect(await composeDraftStore.load()).not.toBeNull();
  });

  it("a load for an account reads that account's draft, whoever is active", async () => {
    await composeDraftStore.save(draft((s) => wizardReducer(s, { type: "title", title: "A's own" })));
    account = ACCOUNT_B;
    await composeDraftStore.save(draft((s) => wizardReducer(s, { type: "title", title: "B's own" })));
    expect((await composeDraftStore.load(ACCOUNT_A))!.title).toBe("A's own");
  });

  // The pre-multi-account record belonged to whoever was signed in when it was
  // written, and nothing ties it to an account — so it is dropped rather than
  // handed to the next reader to open the composer.
  it("drops the pre-account record instead of adopting it", async () => {
    const legacy = new Promise<void>((resolve, reject) => {
      const open = indexedDB.open("cogra.compose", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("draft");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction("draft", "readwrite");
        tx.objectStore("draft").put(
          { schema: 1, savedAt: "2026-09-01T00:00:00Z", state: emptyWizard() },
          "current",
        );
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onabort = () => reject(tx.error);
      };
    });
    await legacy;

    expect(await composeDraftStore.load()).toBeNull();
    account = ACCOUNT_B;
    expect(await composeDraftStore.load()).toBeNull();
  });
});

describe("what the draft card says", () => {
  it("prefers the title, then the first line of the words", () => {
    expect(draftSummary(draft((s) => wizardReducer(s, { type: "title", title: "Salt maps" }))).title).toBe(
      "Salt maps",
    );
    const words = draft(
      (s) => wizardReducer(s, { type: "mode", mode: "words" }),
      (s) => wizardReducer(s, { type: "words", words: "Three weekends\nof walking" }),
    );
    expect(draftSummary(words).title).toBe("Three weekends");
    expect(draftSummary(words).detail).toBe("Words — saved on this device, for now");
    expect(draftSummary(emptyWizard()).title).toBe("Untitled");
  });

  it("counts the pictures in the singular and the plural", () => {
    expect(draftSummary(draft(picked("a"))).detail).toBe("1 picture — saved on this device, for now");
    expect(draftSummary(draft(picked("a"), picked("b"))).detail).toBe(
      "2 pictures — saved on this device, for now",
    );
  });

  it("is not worth offering back when it holds nothing", () => {
    expect(draftIsWorthKeeping(emptyWizard())).toBe(false);
    expect(draftIsWorthKeeping(draft(picked("a")))).toBe(true);
    expect(
      draftIsWorthKeeping(draft((s) => wizardReducer(s, { type: "description", description: "x" }))),
    ).toBe(true);
  });
});

// A Retry after a reload asks the same signing only if the request rebuilt
// from the restored draft is byte-identical to the first prepare's
// (same-signing.ts `intentOf`). These pin when it is — and when it is not.
describe("the signing attempt across a reload", () => {
  const ATTEMPT = { node: "post-1", writes: ["w1", "w2"], intent: "x" };

  it("rides the draft and comes back with it", async () => {
    await composeDraftStore.save({ ...draft(), attempt: ATTEMPT });
    expect((await composeDraftStore.load())!.attempt).toEqual(ATTEMPT);
  });

  it("an older draft without one reads as none", async () => {
    const { attempt: _dropped, ...older } = draft();
    void _dropped;
    await composeDraftStore.save(older as WizardState);
    expect((await composeDraftStore.load())!.attempt).toBeNull();
  });

  it("a media post's request is byte-identical after the reload, so Retry asks the same signing", async () => {
    const state = draft(
      picked("a0"),
      picked("a1"),
      (s) => wizardReducer(s, { type: "upload", id: "a0", upload: { kind: "done", mediaId: "m-1", media: KNOWN } }),
      (s) => wizardReducer(s, { type: "upload", id: "a1", upload: { kind: "done", mediaId: "m-2", media: KNOWN } }),
      (s) => wizardReducer(s, { type: "title", title: "Salt maps" }),
      (s) => wizardReducer(s, { type: "tags", tags: [newTagDraft("coast")] }),
    );
    await composeDraftStore.save(state);
    const restored = (await composeDraftStore.load())!;
    expect(intentOf(postRequestOf(restored))).toBe(intentOf(postRequestOf(state)));
  });

  it("a finished upload saved without its digests goes up again, so its request differs: the changed path", async () => {
    const state = draft(picked("a0"), (s) =>
      wizardReducer(s, { type: "upload", id: "a0", upload: { kind: "done", mediaId: "m-1" } }),
    );
    await composeDraftStore.save(state);
    const restored = (await composeDraftStore.load())!;
    expect(intentOf(postRequestOf(restored))).not.toBe(intentOf(postRequestOf(state)));
  });
});
