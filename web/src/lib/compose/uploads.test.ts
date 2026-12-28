// @vitest-environment jsdom

import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApolloClient, HttpLink, InMemoryCache } from "@apollo/client";
import { CombinedGraphQLErrors } from "@apollo/client/errors";
import { HttpResponse } from "msw/http";
import { CENTERED } from "@/lib/ui2/media/crop";
import { POST_VIDEO_MAX_BYTES } from "@/lib/ui2/media/caps";
import { createGuard, type AuthGuard } from "@/lib/session/guard";
import { createTokenStore } from "@/lib/session/token-store";
import type { Refresher } from "@/lib/session/refresher";
import { accessTokenLasting, longAgo } from "@/test/access-token";
import { gqlLink, startMswServer } from "@/test/msw";
import { COMMENT_SCALE, POST_SCALE } from "./pick";
import { ECHO_MISMATCH, runUpload, runVideoUpload } from "./uploads";
import { failed } from "@/lib/api/outcome";
import { UploadPartsError } from "@/lib/api/part-uploader";
import type { AssetUpload, CoverAsset, PickedAsset } from "./wizard";

const mswServer = startMswServer();

/** Over the server's ten-mebibyte still cap, which the device never weighs. */
const ELEVEN_MIB = 11 * 1024 * 1024;

// The remux is mocked: it is covered on its own in `strip-video.test.ts`, and
// Node cannot run a real one. What matters here is that the upload path calls
// it and sends ITS bytes rather than the picked ones.
const STRIPPED = new Blob([new Uint8Array(new ArrayBuffer(12)) as BlobPart], {
  type: "video/mp4",
});
const stripVideoMetadata = vi.hoisted(() => vi.fn());
vi.mock("@/lib/media/strip-video", () => ({ stripVideoMetadata }));

// The compression is mocked for the same reason, and by default declines — the
// picked bytes come back — which is what every browser without WebCodecs does.
// Its own decisions are `compress-video.test.ts`'s subject; what matters here
// is that its output, whatever it is, is what goes on to the strip.
const compressVideo = vi.hoisted(() => vi.fn());
vi.mock("@/lib/media/compress-video", () => ({ compressVideo }));

// The video's own upload passes through to the real one, unless a test hands
// it one answer: a parts run's failure, which no single-call clip reaches.
const nextVideoAnswer = vi.hoisted(() => ({ value: null as unknown }));
vi.mock("@/lib/api/media-api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/api/media-api")>();
  return {
    ...real,
    uploadVideo: (...args: Parameters<typeof real.uploadVideo>) => {
      const answer = nextVideoAnswer.value;
      nextVideoAnswer.value = null;
      return answer === null ? real.uploadVideo(...args) : Promise.resolve(answer);
    },
  };
});

/** A post — the destination the upload path is told about — and its video cap. */
const SCALE = POST_SCALE;
const CAP = POST_VIDEO_MAX_BYTES;

const asset: PickedAsset = {
  id: "a0",
  file: new Blob([new Uint8Array([1]) as BlobPart]),
  crop: CENTERED,
  altText: "paper against the salt crust",
  upload: { kind: "waiting" },
};

/** Collects the stages the run reports, which is the whole observable behaviour. */
function steps() {
  const seen: AssetUpload[] = [];
  return { seen, step: (next: AssetUpload) => seen.push(next) };
}

/** SHA-256 by Node's own crypto — independent of the code under test. */
function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** What `encodable()`'s canvas encodes to, and the mocked strip's output, hashed. */
const ENCODED_DIGEST = sha256(new Uint8Array(4));
const STRIPPED_DIGEST = sha256(new Uint8Array(12));

/** A finished upload as the device records it: its id and the digests it holds it to. */
function done(mediaId: string, digest = ENCODED_DIGEST, mime = "image/webp"): AssetUpload {
  return { kind: "done", mediaId, media: { digest, uploadDigest: digest, mime } };
}

function clientAnswering(data: unknown): ApolloClient {
  return { mutate: vi.fn(async () => ({ data })) } as unknown as ApolloClient;
}

/**
 * A server that records what it was sent and echoes its digest — the
 * honest echo every finished upload is checked against.
 */
async function echoed(id: string, variables: { input: { file: Blob } }) {
  const digest = sha256(new Uint8Array(await variables.input.file.arrayBuffer()));
  const mimeType = variables.input.file.type === "video/mp4" ? "video/mp4" : "image/webp";
  return { id, digest, uploadDigest: digest, mimeType };
}

function clientEchoing(id: string): ApolloClient {
  return {
    mutate: vi.fn(async ({ variables }) => ({
      data: { uploadMedia: { media: await echoed(id, variables), userErrors: [] } },
    })),
  } as unknown as ApolloClient;
}

/**
 * A guard that only passes the block through. The refresh-and-replay it adds
 * is `guard.test.ts`'s subject; here it would only hide which call was made.
 */
const guard: AuthGuard = { run: (block) => block(), prime: async () => {}, refresh: async () => false };

/**
 * The server's answer to a request that carried no access token, exactly as
 * the transport hands it up: a top-level UNAUTHENTICATED, not a userError.
 */
const unauthenticatedError = () =>
  new CombinedGraphQLErrors({
    errors: [{ message: "authentication required", extensions: { code: "UNAUTHENTICATED" } }],
  });

/**
 * A real guard over a refresher that always succeeds — the tab that heals.
 *
 * THE TAB ALREADY HOLDS A TOKEN, and that is what makes this the replay's own
 * scenario rather than the prime's. A tab holding nothing never reaches the
 * replay any more: `prime` fetches a token before the bytes go, precisely so a
 * body is not sent once to be refused and once to land. What still reaches the
 * replay is a token in hand that the server alone knows to be dead, one whose
 * session was ended elsewhere, and is what these two pin.
 */
function guardThatRefreshes() {
  const refresh = vi.fn<Refresher["refresh"]>().mockResolvedValue(true);
  const store = createTokenStore();
  store.save({ accessToken: "expired", refreshToken: "r", accountId: "acct-1" });
  return { guard: createGuard(store, { refresh }), refresh };
}

/** Refuses the first call the way an anonymous request is refused, then answers. */
function clientUnauthenticatedOnce(id: string): ApolloClient {
  let call = 0;
  return {
    mutate: vi.fn(async ({ variables }) => {
      call += 1;
      if (call === 1) throw unauthenticatedError();
      return { data: { uploadMedia: { media: await echoed(id, variables), userErrors: [] } } };
    }),
  } as unknown as ApolloClient;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  stripVideoMetadata.mockReset();
  stripVideoMetadata.mockResolvedValue({ blob: STRIPPED, tookMs: 12 });
  compressVideo.mockReset();
  compressVideo.mockImplementation(async (blob: Blob) => ({
    blob,
    path: "unsupported",
    tookMs: 0,
    videoCodec: null,
  }));
});

/** A canvas that encodes to fixed bytes, so the encode is not what is under test. */
function encodable() {
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 100, height: 100, close: () => {} })),
  );
  class Canvas {
    constructor(
      public width: number,
      public height: number,
    ) {}
    getContext() {
      return { drawImage: () => {} };
    }
    async convertToBlob({ type }: { type: string }) {
      return new Blob([new Uint8Array(4) as BlobPart], { type });
    }
  }
  vi.stubGlobal("OffscreenCanvas", Canvas);
}

describe("runUpload", () => {
  it("reports encoding, then uploading, then the id", async () => {
    encodable();
    const { seen, step } = steps();
    const client = clientEchoing("media-1");

    await runUpload(client, guard, asset, 4 / 5, step);

    expect(seen).toEqual([{ kind: "encoding" }, { kind: "uploading" }, done("media-1")]);
  });

  it("the_upload_echo_returns_the_upload_digest_the_device_computed", async () => {
    encodable();
    const { seen, step } = steps();

    await runUpload(clientEchoing("media-1"), guard, asset, 1, step);

    // The digest held is the hash of exactly the bytes that went — computed
    // here by Node's own crypto over the encoder's output, not by the code
    // under test.
    expect(seen.at(-1)).toEqual(done("media-1", ENCODED_DIGEST));
  });

  it("an_upload_whose_echo_differs_from_the_device_digest_is_refused_before_any_attach", async () => {
    encodable();
    const { seen, step } = steps();
    // The server recorded other bytes — its strip repaired these, or something
    // between the two changed them.
    const client = clientAnswering({
      uploadMedia: {
        media: { id: "media-1", digest: "ab".repeat(32), uploadDigest: "ab".repeat(32), mimeType: "image/webp" },
        userErrors: [],
      },
    });

    await runUpload(client, guard, asset, 1, step);

    expect(seen.at(-1)).toEqual({ kind: "failed", message: ECHO_MISMATCH, retryable: true });
    expect(seen.some((s) => s.kind === "done")).toBe(false);
  });

  // F2-3: the access token lives in this tab's memory alone, so a tab that
  // LOADED rather than signed in holds none — and in a composer the picture is
  // the first authenticated call the page makes, with no earlier refusal to
  // have woken the refresh. Unguarded, it went out anonymous, the refusal
  // stood, and the retry button re-sent the same anonymous request forever.
  it("refreshes and replays a picture the server refused as unauthenticated", async () => {
    encodable();
    const { guard: healing, refresh } = guardThatRefreshes();
    const client = clientUnauthenticatedOnce("media-2");
    const { seen, step } = steps();

    await runUpload(client, healing, asset, 1, step);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect((client.mutate as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(2);
    expect(seen.at(-1)).toEqual(done("media-2"));
  });

  it("carries the crop and the shape into the encode", async () => {
    encodable();
    const drawn: { w: number; h: number }[] = [];
    class Canvas {
      constructor(
        public width: number,
        public height: number,
      ) {
        drawn.push({ w: width, h: height });
      }
      getContext() {
        return { drawImage: () => {} };
      }
      async convertToBlob({ type }: { type: string }) {
        return new Blob([new Uint8Array(4) as BlobPart], { type });
      }
    }
    vi.stubGlobal("OffscreenCanvas", Canvas);

    await runUpload(
      clientAnswering({ uploadMedia: { media: { id: "m" }, userErrors: [] } }),
      guard,
      {
        ...asset,
        crop: {
          x: 0,
          y: 0,
          zoom: 2,
          area: { x: 25, y: 25, width: 50, height: 50 },
          areaPercent: { x: 25, y: 25, width: 50, height: 50 },
        },
      },
      1,
      steps().step,
    );

    // The rectangle the cropper measured is what is drawn — half the source,
    // at its own size because it is well inside the caps.
    expect(drawn).toEqual([{ w: 50, h: 50 }]);
  });

  it("sends the bytes and nothing the author typed", async () => {
    encodable();
    const client = clientAnswering({
      uploadMedia: { media: { id: "m" }, userErrors: [] },
    });

    await runUpload(client, guard, asset, 1, steps().step);

    // The description belongs to the placement, not to the asset: it
    // rides `AttachmentInput` at prepare, which is what lets the upload
    // start the moment the picture is picked.
    const variables = (client.mutate as ReturnType<typeof vi.fn>).mock.calls[0]![0].variables;
    expect(variables.input).toEqual({ file: expect.any(File) });
  });

  // The refusal is read off its CODE, never off `UserError.message` — which the
  // contract calls developer-facing fallback text. A rate limit clears, so it
  // stays retryable.
  it("reads the refusal off its code, and leaves it retryable", async () => {
    encodable();
    const client = clientAnswering({
      uploadMedia: {
        media: null,
        userErrors: [
          { message: "too many uploads, wait before retrying", code: "RATE_LIMITED", field: null },
        ],
      },
    });
    const { seen, step } = steps();

    await runUpload(client, guard, asset, 1, step);

    expect(seen.at(-1)).toEqual({
      kind: "failed",
      message: "Limit reached for now. Try again in a little while.",
      retryable: true,
      // Round 88 lane E (jakob 2026-12-16, point 25): marked limited, so the
      // row and the gate read the limit sentence in the fact's place.
      limited: true,
    });
  });

  it("marks an unreachable server retryable, and a picture whose read failed too", async () => {
    encodable();
    const unreachable = {
      mutate: vi.fn(async () => {
        throw new Error("offline");
      }),
    } as unknown as ApolloClient;
    const network = steps();
    await runUpload(unreachable, guard, asset, 1, network.step);
    expect(network.seen.at(-1)).toEqual({
      kind: "failed",
      message: "Couldn't reach the server.",
      retryable: true,
    });

    // A read that fails is RETRYABLE (hand test 2026-11-17): the picture was
    // read once already, so this is the moment's fault, and Retry runs the
    // same leg a fresh add would.
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => {
        throw new Error("cannot decode");
      }),
    );
    const broken = steps();
    await runUpload(clientAnswering({}), guard, asset, 1, broken.step);
    expect(broken.seen).toEqual([
      { kind: "encoding" },
      { kind: "failed", message: "This browser couldn't read that picture.", retryable: true },
    ]);
  });

  // THE RETRY IS A WHOLE NEW LEG. A read that failed once and reads now lands
  // on the second run over the same asset — no state from the failed run is
  // carried into it.
  it("lands on a second run over the same asset once the read succeeds", async () => {
    encodable();
    const decode = vi.mocked(createImageBitmap);
    decode.mockRejectedValueOnce(new DOMException("could not be read", "NotReadableError"));
    const client = clientEchoing("m-again");

    const first = steps();
    await runUpload(client, guard, asset, 1, first.step);
    expect(first.seen.at(-1)).toMatchObject({ kind: "failed", retryable: true });

    const second = steps();
    await runUpload(client, guard, asset, 1, second.step);
    expect(second.seen.at(-1)).toEqual(done("m-again"));
  });

  it("never rejects, whatever fails", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => {
        throw new Error("boom");
      }),
    );
    await expect(runUpload(clientAnswering({}), guard, asset, 1, () => {})).resolves.toBeUndefined();
  });

  // HT-17: a camera original far over ten mebibytes is uploaded happily once
  // the encode has shrunk it — the picked file is never weighed.
  it("never weighs the picked file", async () => {
    encodable();
    const client = clientEchoing("m");
    const huge: PickedAsset = {
      ...asset,
      file: new Blob([new Uint8Array(new ArrayBuffer(ELEVEN_MIB)) as BlobPart]),
    };
    const { seen, step } = steps();

    await runUpload(client, guard, huge, 1, step);

    expect(seen.at(-1)).toEqual(done("m"));
  });

  // ComposePickedErrors.md:15, ReplyPictures.md (round 87, jakob 2026-12-11):
  // a picture is weighed as CoGra encodes it and never refused for its size,
  // so even an encode over ten mebibytes goes to the server, whose own answer
  // is the only refusal.
  it("never refuses a picture for its size, an encode over ten mebibytes included", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width: 100, height: 100, close: () => {} })),
    );
    class Fat {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return { drawImage: () => {} };
      }
      async convertToBlob({ type }: { type: string }) {
        return new Blob([new Uint8Array(new ArrayBuffer(ELEVEN_MIB)) as BlobPart], {
          type,
        });
      }
    }
    vi.stubGlobal("OffscreenCanvas", Fat);
    const client = clientEchoing("m");
    const { seen, step } = steps();

    await runUpload(client, guard, asset, 1, step);

    expect(seen.at(-1)).toMatchObject({ kind: "done", mediaId: "m" });
    expect((client.mutate as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
  });
});

/** A real Apollo client over MSW — the network-boundary idiom `media-api.test.ts` uses. */
function apolloClient(): ApolloClient {
  return new ApolloClient({
    cache: new InMemoryCache(),
    link: new HttpLink({ uri: "http://localhost/graphql" }),
  });
}

function mediaFields(id: string, extra: Record<string, unknown> = {}) {
  return {
    __typename: "MediaAttachment",
    id,
    url: `https://media.example/${id}`,
    altText: null,
    status: "NORMAL",
    mimeType: "image/webp",
    options: { __typename: "MediaOptions", aspectRatio: "1:1", durationMs: null },
    coverMedia: null,
    coverTaken: false,
    state: "READY",
    failureReason: null,
    digest: ENCODED_DIGEST,
    uploadDigest: ENCODED_DIGEST,
    ...extra,
  };
}

const noSleep = async () => {};

// THE UPLOAD ITSELF ALREADY CARRIES `state` (media.graphql's UploadMedia).
// EVERY STILL COMES BACK READY, so the common case — every picture, every
// clip this browser could compress — takes today's path with no extra
// request; a PROCESSING answer is the fallback-browser-original path alone,
// and this suite drives it end to end against the generated operations
// rather than the hand-rolled `.mutate` stub the rest of the file uses,
// because the wait now spans a second operation (`MediaAttachmentStatus`).
describe("runUpload — waiting for a PROCESSING asset", () => {
  it("goes straight to done when the upload answers READY", async () => {
    encodable();
    mswServer.use(
      gqlLink.mutation("UploadMedia", () =>
        HttpResponse.json({
          data: {
            uploadMedia: {
              __typename: "UploadMediaPayload",
              media: mediaFields("m-ready"),
              userErrors: [],
            },
          },
        }),
      ),
    );
    const { seen, step } = steps();

    await runUpload(apolloClient(), guard, asset, 4 / 5, step, { sleep: noSleep });

    expect(seen).toEqual([{ kind: "encoding" }, { kind: "uploading" }, done("m-ready")]);
  });

  it("reports processing, then polls until READY", async () => {
    encodable();
    mswServer.use(
      gqlLink.mutation("UploadMedia", () =>
        HttpResponse.json({
          data: {
            uploadMedia: {
              __typename: "UploadMediaPayload",
              media: mediaFields("m-slow", { state: "PROCESSING" }),
              userErrors: [],
            },
          },
        }),
      ),
    );
    let polls = 0;
    const rendition = "cd".repeat(32);
    mswServer.use(
      gqlLink.query("MediaAttachmentStatus", () => {
        polls += 1;
        // At READY the asset serves its rendition; its upload digest is still
        // the bytes this device sent.
        const answer =
          polls < 2 ? { state: "PROCESSING" } : { state: "READY", digest: rendition };
        return HttpResponse.json({ data: { mediaAttachment: mediaFields("m-slow", answer) } });
      }),
    );
    const { seen, step } = steps();

    await runUpload(apolloClient(), guard, asset, 4 / 5, step, { sleep: noSleep });

    expect(seen).toEqual([
      { kind: "encoding" },
      { kind: "uploading" },
      { kind: "processing", mediaId: "m-slow" },
      {
        kind: "done",
        mediaId: "m-slow",
        media: { digest: rendition, uploadDigest: ENCODED_DIGEST, mime: "image/webp" },
      },
    ]);
    expect(polls).toBe(2);
  });

  // ComposeUploading.md:23 — a failed re-encode reads as a file the server
  // refused: the board's words, never the server's developer-facing reason.
  it("reads the board's refused line, not retryable, when the poll settles FAILED", async () => {
    encodable();
    mswServer.use(
      gqlLink.mutation("UploadMedia", () =>
        HttpResponse.json({
          data: {
            uploadMedia: {
              __typename: "UploadMediaPayload",
              media: mediaFields("m-bad", { state: "PROCESSING" }),
              userErrors: [],
            },
          },
        }),
      ),
      gqlLink.query("MediaAttachmentStatus", () =>
        HttpResponse.json({
          data: {
            mediaAttachment: mediaFields("m-bad", {
              state: "FAILED",
              failureReason: "This video's format isn't one the server can serve.",
            }),
          },
        }),
      ),
    );
    const { seen, step } = steps();

    await runUpload(apolloClient(), guard, asset, 4 / 5, step, { sleep: noSleep });

    expect(seen).toEqual([
      { kind: "encoding" },
      { kind: "uploading" },
      { kind: "processing", mediaId: "m-bad" },
      { kind: "failed", message: "One picture didn't upload.", retryable: false },
    ]);
  });

  it("a clip whose re-encode FAILED reads That video didn't upload., never the server's reason", async () => {
    mswServer.use(
      gqlLink.mutation("UploadMedia", () =>
        HttpResponse.json({
          data: {
            uploadMedia: {
              __typename: "UploadMediaPayload",
              media: mediaFields("m-clip", {
                state: "PROCESSING",
                mimeType: "video/mp4",
                uploadDigest: STRIPPED_DIGEST,
              }),
              userErrors: [],
            },
          },
        }),
      ),
      gqlLink.query("MediaAttachmentStatus", () =>
        HttpResponse.json({
          data: {
            mediaAttachment: mediaFields("m-clip", {
              state: "FAILED",
              mimeType: "video/mp4",
              uploadDigest: STRIPPED_DIGEST,
              failureReason: "ffmpeg exited with status 1",
            }),
          },
        }),
      ),
    );
    const clip: PickedAsset = {
      ...asset,
      id: "v-bad",
      file: new Blob([new Uint8Array([0, 0, 0, 24]) as BlobPart], { type: "video/mp4" }),
      kind: "video",
    };
    const { seen, step } = steps();

    await runVideoUpload(apolloClient(), guard, clip, null, step, () => {}, SCALE, {
      sleep: noSleep,
    });

    expect(seen.at(-1)).toEqual({
      kind: "failed",
      message: "That video didn't upload.",
      retryable: false,
    });
    expect(JSON.stringify(seen)).not.toContain("ffmpeg");
  });
});

// THE ORDER IS THE CHEAP LEG FIRST. Both are ordinary uploads — the poster
// rides `AttachmentInput` at prepare, not the clip's own call — so the order
// is about cost: a refused cover discovered after the whole clip has gone up
// costs the author the wait twice.
describe("runVideoUpload", () => {
  const clip: PickedAsset = {
    ...asset,
    id: "v0",
    file: new Blob([new Uint8Array([0, 0, 0, 24]) as BlobPart], { type: "video/mp4" }),
    kind: "video",
  };
  const cover: CoverAsset = {
    id: "c0",
    file: new Blob([new Uint8Array([2]) as BlobPart], { type: "image/png" }),
    frame: 0,
    upload: { kind: "waiting" },
  };

  /** Answers the cover call and the video call with different ids, in order, each echoing its bytes. */
  function clientAnsweringInTurn(...ids: readonly string[]): ApolloClient {
    let call = 0;
    return {
      mutate: vi.fn(async ({ variables }) => ({
        data: { uploadMedia: { media: await echoed(ids[call++]!, variables), userErrors: [] } },
      })),
    } as unknown as ApolloClient;
  }

  it("uploads the cover first, then the clip, as two standalone assets", async () => {
    encodable();
    const client = clientAnsweringInTurn("media-cover", "media-video");
    const video = steps();
    const poster = steps();

    await runVideoUpload(client, guard, clip, cover, video.step, poster.step, SCALE);

    const calls = (client.mutate as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls).toHaveLength(2);
    // Both go up as bytes alone: neither upload names the other. The clip
    // names the parent it is headed for, whose cap the server sizes it to; the
    // cover is a still, whose cap is the same at either, and names none.
    expect(calls[0]![0].variables.input).toEqual({ file: expect.any(File) });
    expect(calls[0]![0].variables.input.scale).toBeUndefined();
    expect(calls[1]![0].variables.input).toEqual({ file: expect.any(File), scale: "POST" });
    expect(poster.seen.at(-1)).toEqual(done("media-cover"));
    expect(video.seen.at(-1)).toEqual(done("media-video", STRIPPED_DIGEST, "video/mp4"));
  });

  // The cover is a still like any other and takes the same guard: it is the
  // FIRST call of the video sequence, so an unguarded one fails the video too.
  it("refreshes and replays a cover the server refused as unauthenticated", async () => {
    encodable();
    const { guard: healing, refresh } = guardThatRefreshes();
    const client = clientUnauthenticatedOnce("media-cover");
    const poster = steps();

    await runVideoUpload(client, healing, clip, cover, steps().step, poster.step, SCALE);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(poster.seen.at(-1)).toEqual(done("media-cover"));
  });

  // A FACELESS CLIP STILL GOES UP. The cover pick is optional, so `null` is a
  // settled answer rather than a not-yet — and a clip that waited for a face it
  // was never going to get sat at "waiting" forever with nothing on screen to
  // say so. This is that bug, pinned where it is decided.
  it("uploads a clip that has no cover, naming none", async () => {
    encodable();
    const client = clientAnsweringInTurn("media-video");
    const video = steps();
    const poster = steps();

    await runVideoUpload(client, guard, clip, null, video.step, poster.step, COMMENT_SCALE);

    const calls = (client.mutate as ReturnType<typeof vi.fn>).mock.calls;
    // One call, not two: there is no cover leg to run.
    expect(calls).toHaveLength(1);
    // The clip goes up as bytes and its destination, exactly as a covered one
    // does; what faceless means is that the placement names no poster at
    // prepare.
    expect(calls[0]![0].variables.input).toEqual({ file: expect.any(File), scale: "COMMENT" });
    expect(video.seen.at(-1)).toEqual(done("media-video", STRIPPED_DIGEST, "video/mp4"));
    // The cover reports nothing at all: there was no cover to report on.
    expect(poster.seen).toEqual([]);
  });

  // F3-2, the slow half. A tab that LOADED rather than signed in holds no
  // access token, and reads never wake the refresh because an anonymous reader
  // is answered with nulls rather than a refusal — so the upload was the call
  // that found out, after the whole clip had been transferred, and the replay
  // sent it again. Measured against the dev API: an anonymous `uploadMedia`
  // takes all 517,077 bytes of a 500 KB clip before answering UNAUTHENTICATED.
  it("gets a token in hand BEFORE the clip's bytes go, not after", async () => {
    encodable();
    const order: string[] = [];
    const client = {
      mutate: vi.fn(async () => {
        order.push("upload");
        return { data: { uploadMedia: { media: { id: "media-video" }, userErrors: [] } } };
      }),
    } as unknown as ApolloClient;
    const priming: AuthGuard = {
      run: (block) => block(),
      prime: async () => {
        order.push("prime");
      },
      refresh: async () => false,
    };

    await runVideoUpload(client, priming, clip, null, steps().step, steps().step, SCALE);

    expect(order).toEqual(["prime", "upload"]);
  });

  // The token's own claim says it is dead, so the refusal that would cost the
  // whole clip is known before its first byte goes.
  it.each(["rotates", "ends"] as const)(
    "sends a clip's bytes once from a tab whose token has expired, where the refresh %s the session",
    async (answer) => {
      encodable();
      const store = createTokenStore();
      const dead = longAgo(960, () => accessTokenLasting(900));
      longAgo(960, () => store.save({ accessToken: dead, refreshToken: "r", accountId: "acct-1" }));
      const refresh = vi.fn<Refresher["refresh"]>(async () => {
        if (answer === "ends") {
          store.clear();
          return false;
        }
        store.save({ accessToken: accessTokenLasting(900), refreshToken: "r2", accountId: "acct-1" });
        return true;
      });
      const sentAs: (string | null)[] = [];
      const client = {
        mutate: vi.fn(async ({ variables }) => {
          const token = store.accessToken();
          sentAs.push(token);
          if (token === null || token === dead) throw unauthenticatedError();
          return { data: { uploadMedia: { media: await echoed("media-video", variables), userErrors: [] } } };
        }),
      } as unknown as ApolloClient;
      const { seen, step } = steps();

      await runVideoUpload(client, createGuard(store, { refresh }), clip, null, step, steps().step, SCALE);

      expect(sentAs).toHaveLength(1);
      expect(sentAs[0]).not.toBe(dead);
      expect(seen.at(-1)?.kind).toBe(answer === "rotates" ? "done" : "failed");
    },
  );

  it("still strips a faceless clip before it goes", async () => {
    encodable();
    const client = clientAnsweringInTurn("media-video");

    await runVideoUpload(client, guard, clip, null, steps().step, steps().step, SCALE);

    expect(stripVideoMetadata).toHaveBeenCalledWith(clip.file);
    const sent = (client.mutate as ReturnType<typeof vi.fn>).mock.calls[0]![0].variables.input
      .file as File;
    expect(sent.size).toBe(STRIPPED.size);
  });

  it("sends the STRIPPED bytes, not the ones that were picked", async () => {
    encodable();
    const client = clientAnsweringInTurn("media-cover", "media-video");

    await runVideoUpload(client, guard, clip, cover, steps().step, steps().step, SCALE);

    expect(stripVideoMetadata).toHaveBeenCalledWith(clip.file);
    const sent = (client.mutate as ReturnType<typeof vi.fn>).mock.calls[1]![0].variables.input
      .file as File;
    expect(sent.type).toBe("video/mp4");
    expect(sent.name).toBe("upload.mp4");
    // The remuxed bytes, which is what makes the strip real rather than
    // decorative — uploading the picked file would carry its GPS tag along.
    expect(sent.size).toBe(STRIPPED.size);
  });

  it("refuses rather than uploading a video it could not strip", async () => {
    encodable();
    stripVideoMetadata.mockRejectedValueOnce(new Error("nope"));
    const client = clientAnsweringInTurn("media-cover", "media-video");
    const video = steps();

    await runVideoUpload(client, guard, clip, cover, video.step, steps().step, SCALE);

    // Falling back to the picked bytes would upload the file with its metadata
    // intact — the exact outcome the strip exists to prevent. And it is not
    // retryable: a second attempt cannot make the container readable.
    expect(video.seen.at(-1)).toEqual({
      kind: "failed",
      message: "This browser couldn't prepare that video.",
      retryable: false,
    });
    // The cover went up; the video never did.
    expect((client.mutate as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
  });

  // The reply's hand test (2026-11-17): a cover whose read failed kept failing
  // on every Retry. Its read failure is the picture's — retryable — and the
  // clip's Retry runs the pair again.
  it("says a cover that could not be read can be tried again, and the pair lands on the next run", async () => {
    encodable();
    vi.mocked(createImageBitmap).mockRejectedValueOnce(
      new DOMException("could not be read", "NotReadableError"),
    );
    const client = clientAnsweringInTurn("media-cover", "media-video");

    const video = steps();
    const poster = steps();
    await runVideoUpload(client, guard, clip, cover, video.step, poster.step, SCALE);
    expect(poster.seen.at(-1)).toEqual({
      kind: "failed",
      message: "This browser couldn't read that cover.",
      retryable: true,
    });
    expect(video.seen.at(-1)).toEqual({
      kind: "failed",
      message: "The cover didn't upload.",
      retryable: true,
    });

    const again = steps();
    const posterAgain = steps();
    await runVideoUpload(client, guard, clip, cover, again.step, posterAgain.step, SCALE, {
      sleep: async () => {},
    });
    expect(posterAgain.seen.at(-1)).toMatchObject({ kind: "done", mediaId: "media-cover" });
    expect(again.seen.at(-1)).toMatchObject({ kind: "done", mediaId: "media-video" });
  });

  it("compresses first, for the destination's cap, and strips what the compression made", async () => {
    encodable();
    const encoded = new Blob([new Uint8Array(new ArrayBuffer(5)) as BlobPart], {
      type: "video/mp4",
    });
    compressVideo.mockResolvedValueOnce({
      blob: encoded,
      path: "encoded",
      tookMs: 900,
      videoCodec: "hevc",
    });
    const client = clientAnsweringInTurn("media-cover", "media-video");

    await runVideoUpload(client, guard, clip, cover, steps().step, steps().step, SCALE);

    // Identity, not equality: two Blobs compare equal structurally, and what
    // matters is WHICH bytes each step was handed.
    expect(compressVideo).toHaveBeenCalledOnce();
    expect(compressVideo.mock.calls[0]![0]).toBe(clip.file);
    expect(compressVideo.mock.calls[0]![1]).toBe(CAP);
    // The strip runs on the ENCODED bytes — the metadata promise holds on the
    // compressed path exactly as on the plain one.
    expect(stripVideoMetadata).toHaveBeenCalledOnce();
    expect(stripVideoMetadata.mock.calls[0]![0]).toBe(encoded);
  });

  // THE CAP IS WEIGHED ON WHAT IS SENT (jakob 2026-09-23). The pick lets an
  // over-cap clip in wherever this browser can encode it down, so the size
  // question is answered here, on the stripped bytes, in the destination's
  // own video sentence.
  it("refuses in the destination's words when what would be sent is over its cap", async () => {
    encodable();
    const over = { size: CAP + 1, type: "video/mp4" } as Blob;
    stripVideoMetadata.mockResolvedValueOnce({ blob: over, tookMs: 12 });
    const client = clientAnsweringInTurn("media-video");
    const video = steps();

    await runVideoUpload(client, guard, clip, null, video.step, steps().step, SCALE);

    expect(video.seen.at(-1)).toEqual({
      kind: "failed",
      message: POST_SCALE.tooBigVideo,
      retryable: false,
    });
    expect((client.mutate as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0);
  });

  // THE SERVER ADMITS H.264 ALONE. An iPhone's HEVC clip that this browser
  // did not, in the end, encode would spend the whole upload to earn that
  // refusal — so it is said here, before a byte goes.
  it("refuses a picture that is not H.264 and was not encoded here", async () => {
    encodable();
    compressVideo.mockImplementationOnce(async (blob: Blob) => ({
      blob,
      path: "unsupported",
      tookMs: 3,
      videoCodec: "hevc",
    }));
    const client = clientAnsweringInTurn("media-video");
    const video = steps();

    await runVideoUpload(client, guard, clip, null, video.step, steps().step, SCALE);

    expect(video.seen.at(-1)).toEqual({
      kind: "failed",
      message: "This browser couldn't prepare that video.",
      retryable: false,
    });
    expect(stripVideoMetadata).not.toHaveBeenCalled();
    expect((client.mutate as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0);
  });

  it("offers a retry when that encode failed mid-way rather than being refused", async () => {
    encodable();
    compressVideo.mockImplementationOnce(async (blob: Blob) => ({
      blob,
      path: "failed",
      tookMs: 3,
      videoCodec: "hevc",
    }));
    const video = steps();

    await runVideoUpload(
      clientAnsweringInTurn("media-video"),
      guard,
      clip,
      null,
      video.step,
      steps().step,
      SCALE,
    );

    expect(video.seen.at(-1)).toMatchObject({ kind: "failed", retryable: true });
  });

  it("sends an H.264 clip that was not encoded, as it always has", async () => {
    encodable();
    compressVideo.mockImplementationOnce(async (blob: Blob) => ({
      blob,
      path: "unsupported",
      tookMs: 3,
      videoCodec: "avc",
    }));
    const video = steps();

    await runVideoUpload(
      clientAnsweringInTurn("media-video"),
      guard,
      clip,
      null,
      video.step,
      steps().step,
      SCALE,
    );

    expect(video.seen.at(-1)).toEqual(done("media-video", STRIPPED_DIGEST, "video/mp4"));
  });

  it("weighs a comment's clip against a comment's cap", async () => {
    encodable();
    const between = { size: COMMENT_SCALE.videoMaxBytes + 1, type: "video/mp4" } as Blob;
    stripVideoMetadata.mockResolvedValueOnce({ blob: between, tookMs: 12 });
    const video = steps();

    await runVideoUpload(
      clientAnsweringInTurn("media-video"),
      guard,
      clip,
      null,
      video.step,
      steps().step,
      COMMENT_SCALE,
    );

    expect(compressVideo.mock.calls[0]![1]).toBe(COMMENT_SCALE.videoMaxBytes);
    expect(video.seen.at(-1)).toMatchObject({ kind: "failed", message: COMMENT_SCALE.tooBigVideo });
  });

  it("sends a clip that lands exactly at the cap", async () => {
    encodable();
    // A cap the stripped test bytes meet exactly: the cap is inclusive.
    const tight = { ...SCALE, videoMaxBytes: STRIPPED.size };
    const video = steps();

    await runVideoUpload(
      clientAnsweringInTurn("media-video"),
      guard,
      clip,
      null,
      video.step,
      steps().step,
      tight,
    );

    expect(video.seen.at(-1)).toEqual(done("media-video", STRIPPED_DIGEST, "video/mp4"));
  });

  it("reports the compression as the same `encoding` stage, adding no state", async () => {
    encodable();
    const client = clientAnsweringInTurn("media-video");
    const video = steps();

    await runVideoUpload(client, guard, clip, null, video.step, steps().step, SCALE);

    expect(video.seen.map((s) => s.kind)).toEqual(["encoding", "uploading", "done"]);
  });

  it("fails the video when the cover fails, because the video cannot exist without it", async () => {
    encodable();
    const client = clientAnswering({
      uploadMedia: {
        media: null,
        userErrors: [{ message: "the file is larger than 10485760 bytes", code: "BAD_INPUT", field: ["file"] }],
      },
    });
    const video = steps();
    const poster = steps();

    await runVideoUpload(client, guard, clip, cover, video.step, poster.step, SCALE);

    // The refusal on the cover, named as a cover rather than as a file…
    expect(poster.seen.at(-1)).toEqual({
      kind: "failed",
      message: "That cover wasn't accepted — try a different one.",
      retryable: true,
    });
    // …and a video that never went up at all.
    expect(video.seen.at(-1)).toEqual({
      kind: "failed",
      message: "The cover didn't upload.",
      retryable: true,
    });
    expect((client.mutate as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
  });

  it("never rejects, whatever fails", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => {
        throw new Error("boom");
      }),
    );
    await expect(
      runVideoUpload(clientAnswering({}), guard, clip, cover, () => {}, () => {}, SCALE),
    ).resolves.toBeUndefined();
  });
});

// A PARTS RUN THAT GAVE UP ON THE RATE LIMIT IS TOLD BY ITS TYPE
// (`UploadPartsError.limited`), never by comparing its sentence: the clip
// reads limited (round 88 lane E, jakob 2026-12-16, point 25), and any other
// parts failure keeps its own sentence unmarked.
describe("runVideoUpload — a parts run's failure", () => {
  const clip: PickedAsset = {
    ...asset,
    id: "v0",
    file: new Blob([new Uint8Array([0, 0, 0, 24]) as BlobPart], { type: "video/mp4" }),
    kind: "video",
  };

  it.each([
    ["limited", { message: "The upload kept meeting the rate limit.", limited: true }, { limited: true }],
    ["refused", { message: "The server would not take that video.", limited: false }, {}],
    // The field decides, whatever the sentence reads.
    ["limited, in other words", { message: "Slow down.", limited: true }, { limited: true }],
    ["not limited, in the limit's words", { message: "The upload kept meeting the rate limit.", limited: false }, {}],
  ])("reads the run's limit off its field: %s", async (_name, failure, mark) => {
    encodable();
    nextVideoAnswer.value = failed(new UploadPartsError(failure));
    const video = steps();

    await runVideoUpload(apolloClient(), guard, clip, null, video.step, steps().step, SCALE);

    expect(video.seen.at(-1)).toEqual({ kind: "failed", message: failure.message, retryable: true, ...mark });
  });
});
