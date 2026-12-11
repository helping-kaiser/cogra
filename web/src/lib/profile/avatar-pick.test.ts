// AvatarCrop.md:53-57 — what a profile picture's pick is refused for, asked
// once at the pick.

import { afterEach, describe, expect, it, vi } from "vitest";

import { ANIMATED_GIF } from "@/lib/compose/pick";
import { MOVING_GIF_AVATAR, screenAvatarPick, UNREADABLE_AVATAR } from "./avatar-pick";

/** A decoder that reads whatever it is handed, or nothing. */
function installDecoder(reads: boolean) {
  const decode = vi.fn(async () => {
    if (!reads) throw new DOMException("The source image could not be decoded.", "InvalidStateError");
    return { width: 1200, height: 1200, close: () => {} };
  });
  vi.stubGlobal("createImageBitmap", decode);
  return decode;
}

/** A GIF of `frames` frames: header, logical screen, and one image block per frame. */
function gif(frames: number): File {
  const header = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0, 0];
  const frame = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0x02, 0x02, 0x44, 0x01, 0x00];
  const bytes = [...header, ...Array.from({ length: frames }, () => frame).flat(), 0x3b];
  return new File([new Uint8Array(bytes) as BlobPart], "face.gif", { type: "image/gif" });
}

function jpeg(): File {
  return new File([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]) as BlobPart], "face.jpg", { type: "image/jpeg" });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("screenAvatarPick", () => {
  it("speaks the board's two lines, verbatim (AvatarCrop.jsx)", () => {
    expect(UNREADABLE_AVATAR).toBe("That file isn't a picture CoGra can read.");
    expect(MOVING_GIF_AVATAR).toBe("That GIF moves, and CoGra can't take a moving GIF here. A still one is fine.");
    expect(MOVING_GIF_AVATAR).toBe(ANIMATED_GIF);
  });

  it("takes a picture this browser decodes, as its own bytes", async () => {
    installDecoder(true);
    const picked = jpeg();
    const pick = await screenAvatarPick(picked);
    expect(pick.kind).toBe("fine");
    if (pick.kind !== "fine") return;
    expect(pick.file).not.toBe(picked);
    expect(pick.file.name).toBe("face.jpg");
    expect(pick.file.type).toBe("image/jpeg");
    expect(new Uint8Array(await pick.file.arrayBuffer())).toEqual(new Uint8Array(await picked.arrayBuffer()));
  });

  // :59 "a video included" — refused unread, never decoded.
  it("refuses a video without reading it", async () => {
    const decode = installDecoder(true);
    const clip = new File([new Uint8Array([0, 0, 0, 0x18]) as BlobPart], "clip.mp4", { type: "video/mp4" });
    const read = vi.spyOn(clip, "arrayBuffer");
    expect(await screenAvatarPick(clip)).toEqual({ kind: "refused", line: UNREADABLE_AVATAR });
    expect(read).not.toHaveBeenCalled();
    expect(decode).not.toHaveBeenCalled();
  });

  it("refuses a file of another kind without reading it", async () => {
    installDecoder(true);
    const pdf = new File([new Uint8Array([0x25, 0x50]) as BlobPart], "cv.pdf", { type: "application/pdf" });
    expect(await screenAvatarPick(pdf)).toEqual({ kind: "refused", line: UNREADABLE_AVATAR });
  });

  it("refuses a picture this browser cannot decode", async () => {
    installDecoder(false);
    expect(await screenAvatarPick(jpeg())).toEqual({ kind: "refused", line: UNREADABLE_AVATAR });
  });

  it("refuses a file whose bytes cannot be read even now", async () => {
    installDecoder(true);
    const lapsed = jpeg();
    vi.spyOn(lapsed, "arrayBuffer").mockRejectedValue(new DOMException("gone", "NotReadableError"));
    expect(await screenAvatarPick(lapsed)).toEqual({ kind: "refused", line: UNREADABLE_AVATAR });
  });

  it("reads a file with no type by its bytes", async () => {
    installDecoder(true);
    const untyped = new File([new Uint8Array([0xff, 0xd8, 0xff]) as BlobPart], "face", { type: "" });
    expect((await screenAvatarPick(untyped)).kind).toBe("fine");
    installDecoder(false);
    expect(await screenAvatarPick(untyped)).toEqual({ kind: "refused", line: UNREADABLE_AVATAR });
  });

  // :55 and :57.
  it("refuses a moving GIF and takes a still one", async () => {
    installDecoder(true);
    expect(await screenAvatarPick(gif(2))).toEqual({ kind: "refused", line: MOVING_GIF_AVATAR });
    expect((await screenAvatarPick(gif(1))).kind).toBe("fine");
  });
});
