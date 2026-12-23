import "@testing-library/jest-dom/vitest";
// jsdom ships no IndexedDB; the identity store needs one wherever the
// registration runtime mounts.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { cleanup } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach } from "vitest";

import { resetSeenRecordForTests } from "@/lib/history/seen-record";
import { safeStorage } from "@/lib/safe-storage";
import { resetSeenSyncForTests } from "@/lib/history/seen-sync";
import { resetKeptPicksForTests } from "@/lib/stance/kept-picks";
import { resetDidntSignForTests } from "@/lib/didnt-sign/rows";
import { resetExpiredCardsForTests } from "@/lib/didnt-sign/expired-cards";
import { resetSettlingForTests } from "@/lib/stance/settling";
import { resetCarriedSnackbarForTests } from "@/lib/ui/carried-snackbar";
import { resetProfileChangeForTests } from "@/lib/profile/profile-change";
import { resetAnnouncerForTests } from "@/lib/release/newer-version-announcer";
import { forgetAllOrigins } from "@/lib/reel/origin-memory";
import { resetReaderStateForTests } from "@/lib/session/reader-state";
import { resetClipMemoryForTests } from "@/lib/ui2/media/clip-memory";
import { resetDeviceStopsForTests } from "@/lib/ui2/media/device-stops";
import { resetClipReturnsForTests } from "@/lib/ui2/media/stage";
import { resetElementPoolForTests } from "@/lib/ui2/media/video-stage";

import { setDefaultXhrForTests } from "@/lib/api/bounded-fetch";

import { installTestFetch, resetRequestCountForTests, takeRunaway } from "./fetch";
import { beginPageForTests, endPageForTests, FetchBackedXhr } from "./fetch-xhr";
import { installMediaEnvironment, resetMediaEnvironmentForTests } from "./media-env";

afterEach(cleanup);

// jsdom implements neither IntersectionObserver nor media playback, and the
// video surface is built on both. What a test changes in that environment —
// the page's visibility, the autoplay policy — is put back after it.
installMediaEnvironment();
afterEach(resetMediaEnvironmentForTests);

// The reading session's clip memory is module state: a clip one test played
// would otherwise reach the next test's frame without its still. Cleared
// BEFORE each test rather than after, because the unmounting `cleanup` above
// is itself a writer — players record where they stood on the way out.
beforeEach(resetClipMemoryForTests);
// The same for the clips' parked elements (`video-stage.ts`): the players the
// unmounting `cleanup` takes down park theirs on the way out.
beforeEach(resetElementPoolForTests);
// And the clips the device stopped (`device-stops.ts`).
beforeEach(resetDeviceStopsForTests);
// And how each post's page left its clip (`stage.ts`).
beforeEach(resetClipReturnsForTests);
// The device's seen record is module state over its own IndexedDB store: a
// card one test saw would otherwise be cut from the next test's ranked feed.
// Each test gets a fresh record over a fresh store, and a page load that has
// synced no account yet.
beforeEach(() => {
  const store = new IDBFactory();
  resetSeenRecordForTests(() => store);
  resetSeenSyncForTests();
});
// The kept picks are module state over their own custody: a pick one test
// kept would otherwise wait on the next test's anchor. A fresh custody each
// test, nothing settling, and no snackbar carried over from the last.
beforeEach(() => {
  const custody = new IDBFactory();
  resetKeptPicksForTests(() => custody);
  // The `Didn't sign` rows ride the same tier: a row one test wrote must not
  // stand behind the next test's feed card.
  resetDidntSignForTests(() => custody);
  // So do the did-not-land cards a row turned into (`expired-cards.ts`).
  resetExpiredCardsForTests(() => custody);
  resetSettlingForTests();
  resetCarriedSnackbarForTests();
  // A profile change one test left signing must not stand under the next head.
  resetProfileChangeForTests();
});
// The newer-version announcer's one read and one decision are per page load:
// each test is a fresh load.
beforeEach(resetAnnouncerForTests);
// The list a stream was opened from is module state (`origin-memory.ts`): a
// clip one test tapped would otherwise hand the next test's Saved, History or
// tag page its list instead of a read.
beforeEach(forgetAllOrigins);
// The reader's account state is the session's one account read, module state
// (`reader-state.ts`): an applicant one test staged must not lock the next.
beforeEach(resetReaderStateForTests);
// THE SESSION LIVES IN BROWSER STORAGE (`token-store.ts`: the refresh token and
// the active account in localStorage; `held-link.ts`: the held invite in
// sessionStorage), and jsdom keeps one storage per test FILE. A session one
// test saved would otherwise sign in the next test's fresh token store, so a
// "guest" test ran signed in. Each test starts with both stores empty — the
// real ones and `safe-storage.ts`'s memory fallback alike. Vitest runs a setup
// file's hooks around every test of every file (Vitest docs, `setupFiles`).
beforeEach(() => {
  safeStorage("local").clear();
  safeStorage("session").clear();
});

// Pointer Events, which the stance pad is built on. Each stand-in below runs
// only where jsdom lacks the member. jsdom 31.1 added pointer capture over
// one simulated mouse whose pointer id is 1: capturing or releasing any other
// id throws NotFoundError, as a browser does for a pointer that is not
// active (Pointer Events, setPointerCapture), and hasPointerCapture is always
// false. So a test gesture that reaches a capture uses pointerId 1; a second
// contact (a pinch, an outside press) keeps its own id and must not capture.
// Before 31.1, capture is a bookkeeping stand-in: there is no second element
// to steal the events in a test.
if (typeof window !== "undefined" && window.PointerEvent === undefined) {
  class JsdomPointerEvent extends MouseEvent {
    readonly pointerId: number;
    readonly pointerType: string;
    readonly isPrimary: boolean;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
      this.pointerType = init.pointerType ?? "mouse";
      this.isPrimary = init.isPrimary ?? true;
    }
  }
  window.PointerEvent = JsdomPointerEvent as unknown as typeof PointerEvent;
}
if (typeof Element !== "undefined" && Element.prototype.setPointerCapture === undefined) {
  const captured = new WeakMap<Element, Set<number>>();
  Element.prototype.setPointerCapture = function (this: Element, pointerId: number) {
    const ids = captured.get(this) ?? new Set<number>();
    ids.add(pointerId);
    captured.set(this, ids);
  };
  Element.prototype.releasePointerCapture = function (this: Element, pointerId: number) {
    captured.get(this)?.delete(pointerId);
  };
  Element.prototype.hasPointerCapture = function (this: Element, pointerId: number) {
    return captured.get(this)?.has(pointerId) ?? false;
  };
}

// jsdom implements no ResizeObserver, which `react-easy-crop` observes its
// container with. jsdom also reports every element as 0x0, so a real
// implementation would have nothing to report: the stub is inert on purpose and
// the crop suite drives the cropper through its callbacks rather than through
// layout.
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

// jsdom ships HTMLDialogElement without its methods (jsdom#3294), so
// the native-<dialog> contract the join prompt relies on is filled in:
// showModal opens, close flips `open` and fires the close event.
if (typeof HTMLDialogElement !== "undefined" && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.show = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (
    this: HTMLDialogElement,
    returnValue?: string,
  ) {
    if (returnValue !== undefined) this.returnValue = returnValue;
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
}

// Multipart under jsdom, requests a test leaves in flight, and a test that
// sends in a loop (fetch.ts): each test counts its own requests, and one that
// ran past the limit fails by name.
installTestFetch();
beforeEach(() => resetRequestCountForTests());
// Uploads ride XMLHttpRequest (`api/bounded-fetch.ts`); here they go through
// the same `fetch`, which carries jsdom's multipart to msw (fetch-xhr.ts).
beforeEach(() =>
  setDefaultXhrForTests(() => new FetchBackedXhr() as unknown as XMLHttpRequest),
);
// A request still running when the file ends goes with its page, firing
// nothing into a torn-down environment (fetch-xhr.ts). A setup file's
// `afterAll` is registered first, so under Vitest's default `stack` hook order
// it runs last, after the file's own (Vitest docs, `sequence.hooks`).
beforeAll(beginPageForTests);
afterAll(endPageForTests);
afterEach(() => {
  const runaway = takeRunaway();
  if (runaway !== null) throw new Error(runaway);
});
