// @vitest-environment node
//
// The pick screening: which files get in, which are refused, and in whose
// words. The board's two sentences are asserted VERBATIM — copy a reader sees
// is part of the contract, and a paraphrase that drifts from
// ComposePickedErrors is a defect no type checker would catch.

import { beforeEach, describe, expect, it, vi } from "vitest";

// The encode's outlook is mocked at its module: what it asks of mediabunny and
// WebCodecs is `compress-video.test.ts`'s subject. By default it answers as a
// browser with no encoder does — the picked bytes are what will be weighed.
const clipOutlook = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ui2/media/compress-video", () => ({ clipOutlook }));

beforeEach(() => {
  clipOutlook.mockReset();
  clipOutlook.mockResolvedValue("as-picked");
});

import {
  COMMENT_VIDEO_MAX_BYTES,
  PICTURE_MAX_BYTES,
  POST_VIDEO_MAX_BYTES,
  megabytes,
} from "@/lib/ui2/media/caps";
import {
  ANIMATED_GIF,
  COMMENT_SCALE,
  MIXED_BODY,
  ONE_VIDEO,
  POST_SCALE,
  screenPick,
  TOO_BIG_PICTURE,
  TOO_BIG_VIDEO_COMMENT,
  TOO_BIG_VIDEO_POST,
  TOO_MANY_POST,
  UNREADABLE,
} from "./pick";

const EMPTY = { hasVideo: false, count: 0 };

function file(name: string, type: string, bytes: Uint8Array<ArrayBuffer>, size?: number): File {
  const made = new File([bytes as BlobPart], name, { type });
  if (size !== undefined) Object.defineProperty(made, "size", { value: size });
  return made;
}

/** A clip whose `ftyp` names `brand` as the major one. */
function movie(name: string, type: string, brand: string, size?: number): File {
  const bytes = new Uint8Array(new ArrayBuffer(32));
  bytes[3] = 16;
  for (const [i, ch] of [..."ftyp"].entries()) bytes[4 + i] = ch.charCodeAt(0);
  for (const [i, ch] of [...brand].entries()) bytes[8 + i] = ch.charCodeAt(0);
  return file(name, type, bytes, size);
}

function mp4(size?: number): File {
  return movie("clip.mp4", "video/mp4", "isom", size);
}

/** What an iPhone records: QuickTime, major brand `qt  `. */
function mov(size?: number): File {
  return movie("IMG_0001.MOV", "video/quicktime", "qt  ", size);
}

function picture(name = "shot.jpg", size?: number): File {
  return file(name, "image/jpeg", new Uint8Array(new ArrayBuffer(8)), size);
}

/** A GIF with `frames` image descriptors, built to GIF89a. */
function gifFile(frames: number): File {
  const out: number[] = [];
  for (const ch of "GIF89a") out.push(ch.charCodeAt(0));
  out.push(1, 0, 1, 0, 0x00, 0, 0);
  for (let i = 0; i < frames; i += 1) {
    out.push(0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0x00);
    out.push(2, 3, 0x44, 0x01, 0x00, 0);
  }
  out.push(0x3b);
  const bytes = new Uint8Array(new ArrayBuffer(out.length)).map((_, i) => out[i]!);
  return file("loop.gif", "image/gif", bytes);
}

describe("the board's own words", () => {
  // The picture sentence is the upload's (ComposeUploading.md, ReplyPictures.md);
  // the pick's list never says it ("takes a picture far over the upload cap").
  it("states the caps in MB while the checks stay MiB", () => {
    // Item 31 round 2: the readable number under-promises, so it can never
    // refuse a file the product would have taken.
    expect(TOO_BIG_PICTURE).toBe("That picture is too big — a picture can be up to 10 MB.");
    expect(UNREADABLE).toBe("That file isn't a picture or a video CoGra can read.");
    // CW-10: the post's own video, not the bare "a video" ComposePickedErrors
    // used to say before the conformance round.
    expect(TOO_BIG_VIDEO_POST).toBe(
      "That video is too big — a post's video can be up to 100 MB.",
    );
    expect(megabytes(POST_VIDEO_MAX_BYTES)).toBe("100 MB");
    // …and the enforced figure is the larger, mebibyte one.
    expect(POST_VIDEO_MAX_BYTES).toBe(100 * 1024 * 1024);
    expect(PICTURE_MAX_BYTES).toBe(10 * 1024 * 1024);
  });
});

describe("screenPick — the post's ten", () => {
  it("refuses the eleventh picture in words, never dropping it in silence", async () => {
    // ComposePick.md / ComposePickedErrors.md: the tray holds ten, so a
    // picture past them reads the count line and the rest still join.
    const outcome = await screenPick([picture("i.jpg"), picture("j.jpg"), picture("k.jpg")], {
      hasVideo: false,
      count: 8,
    });
    expect(outcome.accepted.map((f) => f.name)).toEqual(["i.jpg", "j.jpg"]);
    expect(outcome.refusals.map((r) => [r.name, r.reason])).toEqual([["k.jpg", TOO_MANY_POST]]);
    expect(TOO_MANY_POST).toBe("That's more than a post carries — up to ten pictures.");
  });

  it("refuses every picture offered to a full tray", async () => {
    const outcome = await screenPick([picture("x.jpg")], { hasVideo: false, count: 10 });
    expect(outcome.accepted).toEqual([]);
    expect(outcome.refusals.map((r) => r.reason)).toEqual([TOO_MANY_POST]);
  });
});

describe("screenPick", () => {
  it("takes the pictures that pass and refuses only the ones that do not", async () => {
    // THE BATCH CARRIES ON. This is the ComposePickedErrors shape: two
    // accepted beside one refusal, not a whole batch lost to one bad file.
    const outcome = await screenPick(
      [
        picture("a.jpg"),
        picture("b.jpg"),
        file("notes.txt", "text/plain", new Uint8Array(new ArrayBuffer(4))),
      ],
      EMPTY,
    );

    expect(outcome.accepted.map((f) => f.name)).toEqual(["a.jpg", "b.jpg"]);
    expect(outcome.refusals.map((r) => [r.name, r.reason])).toEqual([
      ["notes.txt", UNREADABLE],
    ]);
    // CW-09: a refusal carries the file itself, so the pick step can preview
    // a refused picture's own bytes rather than showing a bare line.
    expect(outcome.refusals[0]!.file.name).toBe("notes.txt");
  });

  // HT-17: a phone camera's photo is bigger than the upload cap and smaller
  // than it once encoded, so screening the SOURCE refused the ordinary case.
  // The encode is the answer; the cap belongs to the bytes that are sent.
  it("takes a picture far over the upload cap, because the encode is still to come", async () => {
    const outcome = await screenPick([picture("camera.jpg", PICTURE_MAX_BYTES * 3)], EMPTY);
    expect(outcome.accepted.map((f) => f.name)).toEqual(["camera.jpg"]);
    expect(outcome.refusals).toHaveLength(0);
  });

  it("gives every refusal its own identity, so each can be dismissed alone", async () => {
    const outcome = await screenPick([picture("x.txt"), picture("y.txt")], {
      hasVideo: false,
      count: 0,
    });
    // Both pass here; the point is the shape when they do not.
    const refused = await screenPick(
      [
        file("one.txt", "text/plain", new Uint8Array(new ArrayBuffer(1))),
        file("two.txt", "text/plain", new Uint8Array(new ArrayBuffer(1))),
      ],
      EMPTY,
    );
    expect(outcome.refusals).toHaveLength(0);
    expect(new Set(refused.refusals.map((r) => r.id)).size).toBe(2);
  });

  // The hand test of 2026-11-17: a picked picture whose handle stopped reading
  // between the pick and the upload failed on every Retry, while the same
  // picture picked afresh went up at once. The picture joins as its own bytes.
  it("takes a picture as its own copy of the bytes, readable after the picked handle stops reading", async () => {
    const bytes = new Uint8Array([7, 7, 7, 7, 7, 7, 7, 7]);
    const picked = file("shot.jpg", "image/jpeg", bytes);
    const outcome = await screenPick([picked], EMPTY);
    const [held] = outcome.accepted;

    // The handle goes stale, the way the File API's snapshot lets it.
    const stale = () => Promise.reject(new DOMException("could not be read", "NotReadableError"));
    Object.defineProperty(picked, "arrayBuffer", { value: stale });

    expect(held).not.toBe(picked);
    expect(held!.name).toBe("shot.jpg");
    expect(held!.type).toBe("image/jpeg");
    expect(new Uint8Array(await held!.arrayBuffer())).toEqual(bytes);
  });

  it("refuses in the unreadable line a picture whose handle reads nothing at the pick", async () => {
    const picked = picture("gone.jpg");
    const stale = () => Promise.reject(new DOMException("could not be read", "NotReadableError"));
    Object.defineProperty(picked, "arrayBuffer", { value: stale });

    const outcome = await screenPick([picked, picture("ok.jpg")], EMPTY);

    expect(outcome.accepted.map((f) => f.name)).toEqual(["ok.jpg"]);
    expect(outcome.refusals.map((r) => [r.name, r.reason])).toEqual([["gone.jpg", UNREADABLE]]);
  });

  it("refuses an animated GIF in words and keeps converting a still one", async () => {
    // The silent flattening this replaces: a canvas holds one frame, so an
    // animation used to arrive as a still with nothing said.
    const animated = await screenPick([gifFile(3)], EMPTY);
    expect(animated.accepted).toHaveLength(0);
    expect(animated.refusals[0]!.reason).toBe(ANIMATED_GIF);

    const still = await screenPick([gifFile(1)], EMPTY);
    expect(still.accepted).toHaveLength(1);
    expect(still.refusals).toHaveLength(0);
  });

  it("reads a video's container from the bytes, not from its name", async () => {
    const renamed = file("clip.mp4", "video/mp4", new Uint8Array(new ArrayBuffer(32)));
    const outcome = await screenPick([renamed], EMPTY);
    expect(outcome.accepted).toHaveLength(0);
    expect(outcome.refusals[0]!.reason).toBe(UNREADABLE);
  });

  it("takes an iPhone's QuickTime clip as readily as an MP4", async () => {
    // It leaves the device as MP4 — the strip rewrites the container — so the
    // server never sees the `.mov` it would refuse.
    const outcome = await screenPick([mov()], EMPTY);
    expect(outcome.accepted.map((f) => f.name)).toEqual(["IMG_0001.MOV"]);
    expect(outcome.kind).toBe("video");
    expect(outcome.refusals).toHaveLength(0);
  });

  it("refuses a picture this browser cannot turn into H.264, in the container line's words", async () => {
    // An iPhone's HEVC clip where WebCodecs cannot decode HEVC: the server
    // admits H.264 alone, so the clip could only go up to be refused.
    clipOutlook.mockResolvedValue("unconvertible");
    const outcome = await screenPick([mov()], EMPTY);
    expect(outcome.accepted).toHaveLength(0);
    expect(outcome.refusals.map((r) => r.reason)).toEqual([UNREADABLE]);
  });

  it("refuses a video over the cap where nothing here will make it smaller", async () => {
    const outcome = await screenPick([mp4(POST_VIDEO_MAX_BYTES + 1)], EMPTY);
    expect(outcome.refusals[0]!.reason).toBe(TOO_BIG_VIDEO_POST);
    expect(TOO_BIG_VIDEO_POST).toContain("100 MB");
  });

  // jakob 2026-09-23: "a video with 300mb that compresses to less than 100mb
  // is eligible". The cap belongs to what is sent, exactly as a picture's does.
  it("takes a video over the cap that this browser will compress inside it", async () => {
    clipOutlook.mockResolvedValue("compressible");
    const big = mov(300 * 1024 * 1024);

    const outcome = await screenPick([big], EMPTY);

    expect(clipOutlook).toHaveBeenCalledWith(big, POST_VIDEO_MAX_BYTES);
    expect(outcome.accepted).toEqual([big]);
    expect(outcome.refusals).toHaveLength(0);
  });

  it("refuses, in the same words, a video too long for even the floor rate to fit", async () => {
    clipOutlook.mockResolvedValue("too-long");
    const outcome = await screenPick([mp4(POST_VIDEO_MAX_BYTES + 1)], EMPTY);
    expect(outcome.accepted).toHaveLength(0);
    expect(outcome.refusals.map((r) => r.reason)).toEqual([TOO_BIG_VIDEO_POST]);
  });

  it("takes one video and reports the batch as the moving kind", async () => {
    const outcome = await screenPick([mp4()], EMPTY);
    expect(outcome.accepted).toHaveLength(1);
    expect(outcome.kind).toBe("video");
  });

  it("refuses the kinds mixing, and keeps what the draft already holds", async () => {
    // Neither direction may replace what is there: a video dropped onto framed
    // pictures, or pictures dropped onto a video.
    const ontoPictures = await screenPick([mp4()], { hasVideo: false, count: 3 });
    expect(ontoPictures.accepted).toHaveLength(0);
    expect(ontoPictures.refusals[0]!.reason).toBe(MIXED_BODY);

    const ontoVideo = await screenPick([picture()], { hasVideo: true, count: 1 });
    expect(ontoVideo.accepted).toHaveLength(0);
    expect(ontoVideo.refusals[0]!.reason).toBe(MIXED_BODY);
  });

  // ComposePick.md: "WHEN a fresh batch of pictures and a video is picked
  // GIVEN nothing is in the tray -> the pictures are kept AND the video is
  // refused with A post carries pictures or one video, not both."
  it("keeps the pictures of a mixed batch and refuses only its video", async () => {
    const shot = picture();
    const bothAtOnce = await screenPick([mp4(), shot], EMPTY);
    expect(bothAtOnce.accepted).toEqual([shot]);
    expect(bothAtOnce.kind).toBe("picture");
    expect(bothAtOnce.refusals.map((r) => r.reason)).toEqual([MIXED_BODY]);
  });

  // ComposePickWeb.md (round 22): onto a staged clip a picture reads the
  // mixing line and a clip the one-video line.
  it("refuses a clip dropped on a staged clip with A post carries one video.", async () => {
    const outcome = await screenPick([mp4(), picture()], { hasVideo: true, count: 1 });
    expect(outcome.accepted).toHaveLength(0);
    expect(outcome.refusals.map((r) => r.reason)).toEqual([ONE_VIDEO, MIXED_BODY]);
  });

  it("takes one video of several offered and says why the rest did not get in", async () => {
    const outcome = await screenPick([mp4(), mp4(), mp4()], EMPTY);
    expect(outcome.accepted).toHaveLength(1);
    // ComposePick.md (round 22): each other clip reads A post carries one video.
    expect(outcome.refusals.map((r) => r.reason)).toEqual([ONE_VIDEO, ONE_VIDEO]);
    expect(ONE_VIDEO).toBe("A post carries one video.");
  });
});

// A COMMENT IS THE POST'S GRAMMAR AT HALF THE BYTE BUDGET, so the screening is
// the same code with two values changed. These assert that the comment scale
// actually reaches it — a post's 100 MB allowed through a comment would be the
// server's refusal instead of the composer's.
describe("screenPick at comment scale", () => {
  it("speaks ReplyMediaErrors' own sentence about a comment's cap", () => {
    // Drawn verbatim on the board, cap and all.
    expect(TOO_BIG_VIDEO_COMMENT).toBe(
      "That video is too big — a comment's video can be up to 50 MB.",
    );
    expect(COMMENT_VIDEO_MAX_BYTES).toBe(50 * 1024 * 1024);
  });

  it("refuses at 50 MiB what a post would have taken", async () => {
    const between = mp4(60 * 1024 * 1024);
    const asComment = await screenPick([between], EMPTY, COMMENT_SCALE);
    expect(asComment.accepted).toHaveLength(0);
    expect(asComment.refusals[0]!.reason).toBe(TOO_BIG_VIDEO_COMMENT);

    // The same file is fine on a post, which is what makes the scale real.
    const asPost = await screenPick([between], EMPTY, POST_SCALE);
    expect(asPost.accepted).toHaveLength(1);
  });

  it("asks the outlook against a comment's cap, not a post's", async () => {
    clipOutlook.mockResolvedValue("compressible");
    const big = mp4(80 * 1024 * 1024);

    const outcome = await screenPick([big], EMPTY, COMMENT_SCALE);

    expect(clipOutlook).toHaveBeenCalledWith(big, COMMENT_VIDEO_MAX_BYTES);
    expect(outcome.accepted).toEqual([big]);
  });

  it("takes a comment video inside the cap", async () => {
    const outcome = await screenPick([mp4(40 * 1024 * 1024)], EMPTY, COMMENT_SCALE);
    expect(outcome.accepted).toHaveLength(1);
    expect(outcome.kind).toBe("video");
  });

  it("says 'a comment' when the kinds would mix", async () => {
    const outcome = await screenPick([mp4()], { hasVideo: false, count: 2 }, COMMENT_SCALE);
    expect(outcome.refusals[0]!.reason).toBe("A comment carries pictures or one video, not both.");
  });

  it("says 'a comment' when a second clip is offered", async () => {
    const outcome = await screenPick([mp4(), mp4()], EMPTY, COMMENT_SCALE);
    expect(outcome.refusals.map((r) => r.reason)).toEqual(["A comment carries one video."]);
  });

  it("lets a big picture through here too, and keeps the unreadable line", async () => {
    const outcome = await screenPick(
      [picture("big.jpg", PICTURE_MAX_BYTES + 1), file("x.txt", "text/plain", new Uint8Array(new ArrayBuffer(2)))],
      EMPTY,
      COMMENT_SCALE,
    );
    expect(outcome.accepted.map((f) => f.name)).toEqual(["big.jpg"]);
    expect(outcome.refusals.map((r) => r.reason)).toEqual([UNREADABLE]);
  });
});
