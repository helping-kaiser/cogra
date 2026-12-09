// The profile picture's pick, screened before its crop opens (AvatarCrop.md:49-63).
//
// A REFUSED PICK OPENS THE CROP EMPTY. The device's picker is the only pick
// stage there is, so the crop carries the refusal: a file that cannot be the
// picture never reaches the circle, and its line stands where the zoom would
// (AvatarCrop.jsx, the `picked` chip). That makes the screening a question
// asked once, at the pick, for both openers — the head's change badge and the
// edit's Change picture (:63) — rather than at Next.
//
// WHAT IS ASKED HERE, AND WHAT IS NOT. A video, or a file this browser cannot
// decode, is "a file nothing here reads as a picture" (:59); a GIF of more
// than one frame is the moving GIF (:55); a still GIF passes and is converted
// by the encode like any picture (:57). The picture cap (:53) is NOT asked
// here: it governs the ENCODED bytes (`caps.ts`, `pictureTooBig`), which do
// not exist until the crop's framing is cut, so it is still weighed at Next.
//
// The picture joins as its own bytes (`holdBytes`): a picker's `File` is a
// handle that may stop reading before the crop's Next encodes it.

import { ANIMATED_GIF, holdBytes } from "@/lib/compose/pick";
import { isAnimatedGif } from "@/lib/ui2/media/gif";

/** The crop's line for a file it cannot read as a picture, a video included (AvatarCrop.jsx, copy-voice). */
export const UNREADABLE_AVATAR = "That file isn't a picture CoGra can read.";

/** The crop's line for a moving GIF — the composer's own words (AvatarCrop.md:55). */
export const MOVING_GIF_AVATAR = ANIMATED_GIF;

/** What a pick became: the picture to frame, or the line the empty crop reads. */
export type AvatarPick =
  | { readonly kind: "fine"; readonly file: File }
  | { readonly kind: "refused"; readonly line: string };

/**
 * Whether this browser decodes the bytes as a picture: the same decoder the
 * encode uses (`encodeForUpload`), so a pick that passes is one Next can cut.
 */
async function decodes(file: Blob): Promise<boolean> {
  if (typeof createImageBitmap !== "function") return false;
  try {
    const bitmap = await createImageBitmap(file);
    bitmap.close();
    return true;
  } catch {
    return false;
  }
}

/** Screens one picked file for the profile picture's crop. */
export async function screenAvatarPick(file: File): Promise<AvatarPick> {
  // A file that names another kind is refused unread: a picked video can run
  // to hundreds of megabytes, more than a tab should copy to say no. A file
  // with no type at all is read, since only its bytes can say what it is.
  if (file.type !== "" && !file.type.startsWith("image/")) return { kind: "refused", line: UNREADABLE_AVATAR };
  const held = await holdBytes(file);
  if (held === null) return { kind: "refused", line: UNREADABLE_AVATAR };
  if (await isAnimatedGif(held)) return { kind: "refused", line: MOVING_GIF_AVATAR };
  if (!(await decodes(held))) return { kind: "refused", line: UNREADABLE_AVATAR };
  return { kind: "fine", file: held };
}
