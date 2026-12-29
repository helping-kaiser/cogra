// The request bound through the browser's real request chain
// (`authorizedLink`): a GraphQL operation and a picture upload that never get
// an answer end, after the bound, on the failure path a dropped connection
// already takes — `failed`, read as no answer — and nothing is sent twice.
// jakob's 1.6.18 is the upload case: a profile picture whose answer never
// reached the page left `Signing…` standing without end.

import { ApolloClient, InMemoryCache } from "@apollo/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MeDocument } from "@/__generated__/graphql";
import { authorizedLink } from "./apollo-link";
import { REQUEST_IDLE_BOUND_MS, answerWaitAfterSendMs, setDefaultXhrForTests } from "./api/bounded-fetch";
import { uploadMedia } from "./api/media-api";
import { answerLost, fetchOutcome } from "./api/outcome";
import { createPartUploader } from "./api/part-uploader";
import { UNREACHABLE_UPLOAD, uploadEncodedPicture } from "./profile/avatar-upload";
import type { AuthGuard } from "./session/guard";
import type { TokenStore } from "./session/token-store";
import { FakeXhr } from "@/test/fake-xhr";
import { echoedMedia } from "@/test/media-echo";

const store = { accessToken: () => "t0ken", activeAccountId: () => null } as unknown as TokenStore;
const passThrough = { run: (block: () => Promise<unknown>) => block() } as unknown as AuthGuard;

/** A network on which nothing ever answers: fetch hangs until aborted, XHR never moves. */
function silentNetwork() {
  const fetches: AbortSignal[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (_input: unknown, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          const signal = init?.signal;
          if (!signal) return;
          fetches.push(signal);
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        }),
    ),
  );
  setDefaultXhrForTests(() => new FakeXhr() as unknown as XMLHttpRequest);
  return { fetches };
}

function client() {
  return new ApolloClient({
    cache: new InMemoryCache(),
    link: authorizedLink(store, "/graphql", () => Promise.resolve()),
  });
}

function track<T>(promise: Promise<T>) {
  const state: { settled: boolean; value?: T } = { settled: false };
  void promise.then((value) => Object.assign(state, { settled: true, value }));
  return state;
}

/** Every request the page made, whichever transport it rode. */
function requestsMade(net: { fetches: AbortSignal[] }) {
  return net.fetches.length + FakeXhr.made.reduce((sum, xhr) => sum + xhr.sends, 0);
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeXhr.reset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("no answer reaches the device", () => {
  it("a GraphQL read ends as failed, read as no answer, after the bound", async () => {
    const net = silentNetwork();
    const read = track(
      fetchOutcome(() => client().query({ query: MeDocument, fetchPolicy: "network-only" })),
    );
    await vi.advanceTimersByTimeAsync(REQUEST_IDLE_BOUND_MS - 1);
    expect(read.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(read.settled).toBe(true);
    expect(read.value!.kind).toBe("failed");
    expect(answerLost(read.value!)).toBe(true);
    expect(net.fetches[0]!.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(10 * REQUEST_IDLE_BOUND_MS);
    expect(requestsMade(net)).toBe(1);
  });

  it("a picture upload that never moves ends as failed after the bound, aborted, sent once", async () => {
    const net = silentNetwork();
    const blob = new Blob([new Uint8Array(64)], { type: "image/webp" });
    const upload = track(uploadMedia(client(), { blob }));
    await vi.advanceTimersByTimeAsync(REQUEST_IDLE_BOUND_MS);
    expect(upload.settled).toBe(true);
    expect(upload.value!.kind).toBe("failed");
    expect(answerLost(upload.value!)).toBe(true);
    expect(FakeXhr.made[0]!.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(10 * REQUEST_IDLE_BOUND_MS);
    expect(requestsMade(net)).toBe(1);
  });

  it("a profile picture whose answer never comes ends as today's unreachable problem (1.6.18)", async () => {
    silentNetwork();
    const bytes = 109_088;
    const blob = new Blob([new Uint8Array(bytes)], { type: "image/webp" });
    const encoded = { kind: "encoded", blob, uploadDigest: "00" } as const;
    const picture = track(uploadEncodedPicture(client(), passThrough, encoded, () => true));
    await vi.advanceTimersByTimeAsync(0);
    const xhr = FakeXhr.made[0]!;
    xhr.bodySent();
    // The multipart body is the picture plus the `operations` and `map` fields.
    await vi.advanceTimersByTimeAsync(answerWaitAfterSendMs(bytes + 1024));
    expect(picture.settled).toBe(true);
    expect(picture.value).toEqual({ kind: "problem", message: UNREACHABLE_UPLOAD, refused: false });
    expect(xhr.aborted).toBe(true);
    expect(xhr.sends).toBe(1);
  });

  it("a slow picture upload that keeps moving for minutes still lands", async () => {
    silentNetwork();
    const blob = new Blob([new Uint8Array(109_088)], { type: "image/webp" });
    const upload = track(uploadMedia(client(), { blob }));
    await vi.advanceTimersByTimeAsync(0);
    const xhr = FakeXhr.made[0]!;
    for (let i = 0; i < 10; i += 1) {
      await vi.advanceTimersByTimeAsync(29_000);
      xhr.progressUp();
    }
    xhr.bodySent();
    await vi.advanceTimersByTimeAsync(29_000);
    const media = echoedMedia("m1");
    xhr.answer(
      200,
      JSON.stringify({ data: { uploadMedia: { __typename: "UploadMediaPayload", media, userErrors: [] } } }),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(upload.settled).toBe(true);
    expect(upload.value!.kind).toBe("success");
    expect(xhr.aborted).toBe(false);
  });

  it("a resumable part that never moves is cut at the bound and handed to the part's own retry", async () => {
    const net = silentNetwork();
    const uploader = createPartUploader({
      origin: "",
      accessToken: () => "t0ken",
      refresh: async () => false,
      sleep: async () => {},
      random: () => 0,
    });
    void uploader.sendAll("u1", new Blob([new Uint8Array(10)]), 10, 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeXhr.made).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(REQUEST_IDLE_BOUND_MS);
    expect(FakeXhr.made[0]!.aborted).toBe(true);
    // The part route re-sends a part on a transport fault by design
    // (part-uploader.ts); the bound only turns a silent stall into one.
    expect(FakeXhr.made.length).toBeGreaterThanOrEqual(2);
    expect(net.fetches).toHaveLength(0);
  });
});
