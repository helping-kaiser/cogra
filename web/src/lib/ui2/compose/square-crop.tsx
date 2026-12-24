"use client";

import type { Crop } from "@/lib/ui2/media/crop";

/** One picture the crop takes. */
export type SquareCropPicture = {
  readonly id: string;
  /**
   * What the picture is framed from, and so its limits: the zoom runs from
   * this picture's fill of the square to 10×, and no edge of it comes inside
   * the frame. A new picture hands in itself; one framed within an earlier
   * square hands in that square.
   */
  readonly src: string;
  /** The framing it opens with, `CENTERED` where it has none yet. */
  readonly crop: Crop;
};

/** One picture's framing as `Next` hands it back. */
export type SquareCropFraming = { readonly id: string; readonly crop: Crop };

export type SquareCropProps = {
  title: string;
  backLabel: string;
  onBack: () => void;
  leaveLabel: string;
  onLeave: () => void;
  /** In the caller's order, which the strip and `onNext` keep. */
  pictures: readonly SquareCropPicture[];
  /** The id of the picture that stands on the stage when the crop opens. */
  first: string;
  /** Every picture's framing, in the order of `pictures`. */
  onNext: (framings: readonly SquareCropFraming[]) => void;
};

/** The comment's square crop: the body the reply and the comment edit open. */
export function SquareCrop(props: SquareCropProps) {
  void props;
  return null;
}
