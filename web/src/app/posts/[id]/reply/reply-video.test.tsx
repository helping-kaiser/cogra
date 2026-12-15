// A comment's video, as an author drives it — ReplyVideo taken 1:1.
//
// Its own file because of the mock below: jsdom decodes no video, so the probe
// and the frame capture are stubbed while the container sniff and the 50 MiB
// cap are left real, since those are the rules this composer is meant to apply.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTokenStore } from "@/lib/session/token-store";
import { captureFrameZero } from "@/lib/ui2/media/video";
import { fakeIdentityStore } from "@/test/identity";
import { echoedMedia } from "@/test/media-echo";
import { fakeWriteSigner } from "@/test/registration";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { ReplyWizard } from "./reply-wizard-view";

const FRAME = new Blob([new Uint8Array([9]) as BlobPart], { type: "image/png" });
// A frame distinct from `FRAME` above, so a test can tell the row's offers
// apart from the silent still's own extraction by which blob rode the upload.
const FRAME_ZERO = new Blob([new Uint8Array([0]) as BlobPart], { type: "image/png" });

vi.mock("@/lib/ui2/media/video", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ui2/media/video")>();
  return {
    ...actual,
    probeVideo: vi.fn(async () => ({ durationMs: 18_000, width: 1080, height: 1080 })),
    captureFrames: vi.fn(async () => [FRAME, FRAME, FRAME]),
    // The silent still's own, independent extraction (FRAME 1 MEANS FRAME 0,
    // STRICTLY, jakob 2026-09-24).
    captureFrameZero: vi.fn(async () => FRAME_ZERO),
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

// The remux is covered on its own in `strip-video.test.ts`, and Node cannot run
// a real one — left unmocked it fails the upload, and a FAILED tile correctly
// hides its duration and its remove button, which is not what these assert.
vi.mock("@/lib/ui2/media/strip-video", () => ({
  stripVideoMetadata: vi.fn(async () => ({
    blob: new Blob([new Uint8Array(new ArrayBuffer(8)) as BlobPart], { type: "video/mp4" }),
    tookMs: 3,
  })),
}));

// The compression likewise, answering as a browser without WebCodecs does: the
// picked bytes, unchanged, and weighed at the pick as they are.
// `compress-video.test.ts` covers its decisions.
vi.mock("@/lib/ui2/media/compress-video", () => ({
  compressVideo: vi.fn(async (blob: Blob) => ({
    blob,
    path: "unsupported",
    tookMs: 0,
    videoCodec: null,
  })),
  clipOutlook: vi.fn(async () => "as-picked"),
}));

const server = startMswServer();

const uploadOk = (id = "m1") =>
  gqlLink.mutation("UploadMedia", () =>
    HttpResponse.json({
      data: {
        uploadMedia: {
          __typename: "UploadMediaPayload",
          media: echoedMedia(id),
          userErrors: [],
        },
      },
    }),
  );

// The device's upload digest, pinned so the server above can echo it
// (test/media-echo.ts).
vi.mock("@/lib/api/media-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/media-api")>()),
  uploadDigestOf: async () => "ee".repeat(32),
}));

const target = {
  id: "post-1",
  kind: "post" as const,
  label: "The long way home",
  authorHandle: "ada",
  authorName: "Ada Okonkwo",
  avatarUrl: null,
  snippet: "The light does something at the third headland",
};

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" });
  return store;
}

/**
 * jsdom has no canvas and no WebP encoder, so the COVER's encode is stubbed.
 * Without it the cover fails, which fails the video with it — and a failed tile
 * correctly hides its duration and its remove button, which several of these
 * assert the presence of.
 */
function installEncoder() {
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 1080, height: 1080, close: () => {} })),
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
      return new Blob([new Uint8Array(new ArrayBuffer(8)) as BlobPart], { type });
    }
  }
  vi.stubGlobal("OffscreenCanvas", Canvas);
}

beforeEach(() => {
  installEncoder();
  Object.defineProperty(URL, "createObjectURL", { value: () => "blob:x", configurable: true });
  Object.defineProperty(URL, "revokeObjectURL", { value: () => {}, configurable: true });
});

/**
 * A `createObjectURL` that tells blobs apart, for the tests below that need
 * to prove the tile's face is specifically `captureFrameZero`'s bytes and not
 * the row's own `frames[0]` opening offer — the shared mock above deliberately
 * cannot distinguish them, since every other test only cares that SOME
 * preview exists.
 */
function distinctObjectUrls() {
  let next = 0;
  const known = new WeakMap<Blob, string>();
  Object.defineProperty(URL, "createObjectURL", {
    value: (blob: Blob) => {
      const existing = known.get(blob);
      if (existing !== undefined) return existing;
      const minted = `blob:${next}`;
      next += 1;
      known.set(blob, minted);
      return minted;
    },
    configurable: true,
  });
}

afterEach(() => vi.unstubAllGlobals());

/** A real MP4 header, so the container sniff passes for the right reason. */
function mp4Bytes(): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(32));
  const write = (text: string, at: number) => {
    for (let i = 0; i < 4; i += 1) bytes[at + i] = text.charCodeAt(i);
  };
  bytes[3] = 16;
  write("ftyp", 4);
  write("isom", 8);
  return bytes;
}

function aVideo(sizeBytes?: number): File {
  const made = new File([mp4Bytes() as BlobPart], "clip.mp4", { type: "video/mp4" });
  if (sizeBytes !== undefined) Object.defineProperty(made, "size", { value: sizeBytes });
  return made;
}

const aPicture = () =>
  new File([new Uint8Array([1, 2, 3]) as BlobPart], "shot.jpg", { type: "image/jpeg" });

function draw() {
  const onLeave = vi.fn();
  const onSigned = vi.fn();
  renderWithProviders(
    <ReplyWizard
      target={target}
      store={fakeIdentityStore({ keyOnDevice: true })}
      onLeave={onLeave}
      onSigned={onSigned}
    />,
    { store: signedInStore(), writeSigner: fakeWriteSigner() },
  );
  return { onLeave, onSigned };
}

/** The clip's tile carries a generated id, so it is found by its remove label. */
function removeClip() {
  return screen.getByLabelText("Remove this video");
}

async function pickFiles(files: readonly File[]) {
  const input = await screen.findByTestId("reply-media-input");
  Object.defineProperty(input, "files", { value: files, configurable: true });
  fireEvent.change(input);
  // The screening reads bytes before anything joins the comment.
  await act(async () => {});
}

function write(words: string) {
  fireEvent.change(screen.getByTestId("reply-words"), { target: { value: words } });
}

describe("a comment's video", () => {
  it("takes the body whole and offers its face inline", async () => {
    draw();
    await pickFiles([aVideo()]);

    // No stage between: the cover row is in the composer the author is on —
    // and it OFFERS, it does not choose (HT-COVER). A comment's clip goes
    // faceless just as a post's does until a tile is tapped.
    expect(await screen.findByTestId("reply-cover-frame-0")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByTestId("reply-cover-picture")).toBeInTheDocument();
  });

  // THE JOURNEY THE OLD NET NEVER WALKED (HT-COVER): every offer lands and
  // not one of them becomes the face on its own.
  it("keeps the clip faceless when no offer is tapped", async () => {
    draw();
    await pickFiles([aVideo()]);

    await screen.findByTestId("reply-cover-frame-0");
    for (const tile of screen.getAllByTestId(/^reply-cover-frame-/)) {
      expect(tile).toHaveAttribute("aria-pressed", "false");
    }
    expect(screen.getByTestId("reply-cover-picture")).toHaveAttribute("aria-pressed", "false");
  });

  // The other half of the words' height rule: with a 220dp frame, its cover
  // row and the pill below them, the words take their natural height and the
  // spacer takes the slack instead (`ReplyComposeStep.kt:79-95`).
  it("hands the column's slack to the spacer once the clip needs the room", async () => {
    draw();
    await pickFiles([aVideo()]);
    await screen.findByTestId("reply-cover-frame-0");

    const words = screen.getByTestId("reply-words");
    expect(words.className).not.toContain("flex-1");
    const column = screen.getByTestId("reply-compose");
    const growing = Array.from(column.children).filter((child) =>
      child.className.split(/\s+/).includes("flex-1"),
    );
    expect(growing).toHaveLength(1);
    expect(growing[0]).not.toBe(words);
  });

  it("asks for one description of the clip, and none of its cover", async () => {
    draw();
    await pickFiles([aVideo()]);

    const counter = await screen.findByTestId("reply-describe-counter");
    expect(counter).toHaveTextContent("Describe the video");
    expect(counter.parentElement).toHaveTextContent("0 of 1 described");
  });

  // THE PREVIEW FACE IS THE STORED FACE (jakob 2026-09-24, backlog item 106):
  // the composer's own tile stands the clip on `captureFrameZero`'s own frame
  // 0 while no cover is chosen, never the row's own `frames[0]` ~1s "opening"
  // offer — FRAME and FRAME_ZERO are deliberately different blobs above, so
  // this pins the right bytes for the right reason.
  it("shows the clip's frame 0 on the composer's own tile, not the row's ~1s offer", async () => {
    distinctObjectUrls();
    draw();
    await pickFiles([aVideo()]);
    await screen.findByTestId("reply-cover-frame-0");

    const tile = screen.getByTestId(/^reply-media-.*-image$/);
    expect(tile).toHaveAttribute("src", URL.createObjectURL(FRAME_ZERO));
    expect(tile.getAttribute("src")).not.toBe(URL.createObjectURL(FRAME));
  });

  // Same ruling, the describe sheet's own face: it must not fall back to
  // nothing (or to the row's ~1s offer) while a coverless clip's frame 0 is
  // sitting right there.
  it("shows the clip's frame 0 in the describe sheet when no cover is chosen", async () => {
    distinctObjectUrls();
    draw();
    await pickFiles([aVideo()]);
    await screen.findByTestId("reply-cover-frame-0");
    fireEvent.click(screen.getByTestId("reply-describe-counter"));

    const sheet = await screen.findByTestId("reply-describe-sheet");
    const image = sheet.querySelector("img");
    expect(image).not.toBeNull();
    expect(image!.getAttribute("src")).toBe(URL.createObjectURL(FRAME_ZERO));
    expect(image!.getAttribute("src")).not.toBe(URL.createObjectURL(FRAME));
  });

  // CW-16 (2026-09-08 UI audit): the sheet the counter opens is the video
  // shape, not the picture one — its own title and the play disc on the
  // clip's cover frame, never a per-picture walk.
  it("opens the video shape of the describe sheet, not the picture one", async () => {
    draw();
    await pickFiles([aVideo()]);
    fireEvent.click(await screen.findByTestId("reply-describe-counter"));

    const sheet = await screen.findByTestId("reply-describe-sheet");
    expect(sheet).toHaveAttribute("aria-label", "Describe the video");
    expect(screen.getByText("What's in the video")).toBeInTheDocument();
    expect(screen.getByTestId("reply-describe-sheet-play-disc")).toBeInTheDocument();
  });

  it("shows the clip's length on the composer's own tile", async () => {
    server.use(uploadOk());
    draw();
    await pickFiles([aVideo()]);
    // Authoring-side only — the thread's copy wears no duration at all. The
    // tile's id is generated, so the length is found by what it says.
    expect(await screen.findByText("0:18")).toBeInTheDocument();
  });

  it("offers no way to add once a video is the body", async () => {
    draw();
    await pickFiles([aVideo()]);
    await screen.findByTestId("reply-cover-frame-0");
    expect(screen.queryByTestId("reply-add-media")).toBeNull();
  });

  it("returns the composer to words when the clip is removed", async () => {
    server.use(uploadOk());
    draw();
    await pickFiles([aVideo()]);
    await screen.findByTestId("reply-cover-frame-0");
    fireEvent.click(removeClip());
    // ReplyVideo's remove-× leads back to ReplyCompose.
    expect(await screen.findByTestId("reply-add-media")).toHaveTextContent(
      "+ Add pictures or a video",
    );
    expect(screen.queryByTestId("reply-cover-frame-0")).toBeNull();
  });

  it("refuses a clip over the comment's own cap, in the board's words", async () => {
    draw();
    await pickFiles([aVideo(60 * 1024 * 1024)]);

    // Read raw: jest-dom's toHaveTextContent folds a no-break space into a
    // plain one, and the size never parting from its unit is the point (C5).
    expect((await screen.findByTestId("reply-refusals")).textContent).toContain(
      "That video is too big — a comment's video can be up to 50\u00A0MB.",
    );
    // And the composer is untouched: a refused file never joined it.
    expect(screen.getByTestId("reply-add-media")).toBeInTheDocument();
  });

  it("refuses a video beside pictures, keeping what was already picked", async () => {
    draw();
    await pickFiles([aPicture()]);
    await pickFiles([aVideo()]);

    expect(await screen.findByTestId("reply-refusals")).toHaveTextContent(
      "A comment carries pictures or one video, not both.",
    );
    expect(screen.getByTestId("reply-add-media")).toHaveTextContent("+ Add pictures · 1 of 4");
  });

  it("keeps refusal lines until each is dismissed", async () => {
    draw();
    await pickFiles([
      new File([new Uint8Array(4) as BlobPart], "notes.txt", { type: "text/plain" }),
      new File([new Uint8Array(4) as BlobPart], "readme.md", { type: "text/markdown" }),
    ]);

    const list = await screen.findByTestId("reply-refusals");
    expect(list.querySelectorAll("li")).toHaveLength(2);
    fireEvent.click(screen.getAllByText("Remove it")[0]!);
    expect(screen.getByTestId("reply-refusals").querySelectorAll("li")).toHaveLength(1);
  });

  it("still reaches the seal on words alone when nothing attached", async () => {
    // ReplyMediaErrors' Next: "the words alone — nothing was attached".
    draw();
    await pickFiles([new File([new Uint8Array(4) as BlobPart], "n.txt", { type: "text/plain" })]);
    write("the words stand on their own");
    fireEvent.click(screen.getByTestId("reply-next"));
    expect(await screen.findByTestId("reply-seal")).toBeInTheDocument();
  });

  // THE HAND TEST OF 2026-11-17: a cover picked from the device failed, and
  // Retry never recovered it — every Retry read the same picked handle again —
  // while removing it and picking the same picture again went up at once.
  describe("a cover picked from the device", () => {
    function countedUploads() {
      const sent = { count: 0 };
      server.use(
        gqlLink.mutation("UploadMedia", () => {
          sent.count += 1;
          return HttpResponse.json({
            data: {
              uploadMedia: {
                __typename: "UploadMediaPayload",
                media: echoedMedia(`m${sent.count}`),
                userErrors: [],
              },
            },
          });
        }),
      );
      return sent;
    }

    async function chooseCoverPicture(face: File) {
      const input = screen.getByTestId("reply-cover-file-input");
      Object.defineProperty(input, "files", { value: [face], configurable: true });
      fireEvent.change(input);
      await act(async () => {});
    }

    it("goes up, with its clip, after its picked handle stops reading", async () => {
      const face = aPicture();
      vi.stubGlobal(
        "createImageBitmap",
        vi.fn(async (source: Blob) => {
          if (source === face) throw new DOMException("could not be read", "NotReadableError");
          return { width: 1080, height: 1080, close: () => {} };
        }),
      );
      const sent = countedUploads();
      draw();
      write("A clip with a face.");
      await pickFiles([aVideo()]);
      // The silent still and the clip go up first.
      await waitFor(() => expect(sent.count).toBe(2));

      await chooseCoverPicture(face);

      // The chosen face and the clip again — and no fault line to retry.
      await waitFor(() => expect(sent.count).toBe(4));
      expect(screen.queryByTestId(/^reply-media-error-/)).toBeNull();
    });

    it("lands the pair on Retry when the cover's read failed once", async () => {
      const reading = { fails: false };
      vi.stubGlobal(
        "createImageBitmap",
        vi.fn(async () => {
          if (reading.fails) throw new DOMException("could not be read", "NotReadableError");
          return { width: 1080, height: 1080, close: () => {} };
        }),
      );
      const sent = countedUploads();
      draw();
      write("A clip with a face.");
      await pickFiles([aVideo()]);
      await waitFor(() => expect(sent.count).toBe(2));

      reading.fails = true;
      await chooseCoverPicture(aPicture());
      const line = await screen.findByTestId(/^reply-media-error-/);
      expect(line).toHaveTextContent("The cover didn't upload.");

      reading.fails = false;
      fireEvent.click(screen.getByTestId(/^reply-media-retry-/));
      await waitFor(() => expect(sent.count).toBe(4));
      await waitFor(() => expect(screen.queryByTestId(/^reply-media-error-/)).toBeNull());
    });
  });

  // The feed-video rulings, 2026-09-23, sharpened 2026-09-24 ("FRAME 1 MEANS
  // FRAME 0, STRICTLY"): a clip that reaches upload with no chosen cover
  // gets its own frame 0 uploaded silently, through the same leg a chosen
  // cover would ride — HERE, "the cover step is skipped" structurally,
  // since a comment's video never had one to walk at all.
  describe("the silent auto-cover", () => {
    it("uploads the clip's own frame 0 as its cover when nothing is chosen", async () => {
      let calls = 0;
      server.use(
        gqlLink.mutation("UploadMedia", () => {
          calls += 1;
          return HttpResponse.json({
            data: {
              uploadMedia: {
                __typename: "UploadMediaPayload",
                media: echoedMedia(`m${calls}`),
                userErrors: [],
              },
            },
          });
        }),
      );
      const clip = aVideo();
      draw();
      await pickFiles([clip]);
      // No offer tapped — the row stays exactly as "keeps the clip faceless
      // when no offer is tapped" pins it. The still still goes up.
      await screen.findByTestId("reply-cover-frame-0");

      // Two uploads land — the silent frame-0 still, then the clip itself —
      // where a coverless clip would have sent only the one.
      await waitFor(() => expect(calls).toBe(2));
      // And the row itself never learns of it: no offer reads as chosen.
      for (const tile of screen.getAllByTestId(/^reply-cover-frame-/)) {
        expect(tile).toHaveAttribute("aria-pressed", "false");
      }
      // THE RIGHT EXTRACTION RAN: the silent still is `captureFrameZero`'s
      // own read of the clip, never the row's tray capture.
      expect(captureFrameZero).toHaveBeenCalledWith(clip);
    });

    it("ships the clip with no still at all when its own frame-0 extraction finds nothing", async () => {
      // The row's own offers still succeed — a failure in the silent
      // extraction alone must not touch what the tray shows to tap.
      vi.mocked(captureFrameZero).mockResolvedValueOnce(null);
      let calls = 0;
      server.use(
        gqlLink.mutation("UploadMedia", () => {
          calls += 1;
          return HttpResponse.json({
            data: {
              uploadMedia: {
                __typename: "UploadMediaPayload",
                media: echoedMedia(`m${calls}`, { mimeType: "video/mp4" }),
                userErrors: [],
              },
            },
          });
        }),
      );
      draw();
      await pickFiles([aVideo()]);

      // The clip's own upload still lands — only the cover leg was skipped.
      await screen.findByTestId("reply-cover-frame-0");
      await waitFor(() => expect(calls).toBe(1));
      // Settled: a second wait would only prove nothing else arrives.
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(calls).toBe(1);
      expect(screen.queryByTestId("reply-transport-error")).toBeNull();
    });
  });
});
