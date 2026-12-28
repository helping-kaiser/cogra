"use client";

// ReplyCrop — the square every picture a reply or a comment edit takes passes
// (design/designs/canonical/screens/ReplyCrop.jsx, behavior/ReplyCrop.md).
//
// THE SHAPE IS THE COMMENT'S and nobody chooses it: the frame is the cover
// crop's square, with no shape chips and no line under the zoom
// (ReplyCrop.md:5-7).
//
// THE BODY ONLY. It uploads nothing and signs nothing: `onNext` hands every
// framing back and the flow that opened the crop goes on from there. The
// framings live here until then, so an arrow that leaves the picks unused
// (ReplyCrop.md:51-53) has nothing to undo.

import { useState } from "react";

import { instance, part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { HeaderBar } from "@/lib/ui2/header-bar";
import { PillButton } from "@/lib/ui2/pill-button";
import { MediaThumb } from "@/lib/ui2/compose/media-thumb";
import type { Crop } from "@/lib/ui2/media/crop";
import { CropFrame } from "@/lib/ui2/media/crop-frame";

/** The registered ReplyCrop screen (nodes.json), whichever flow opened it. */
const NODE: DataNode = { path: "replyCrop" };

/** A comment's one shape. */
const SQUARE = { ratio: 1 } as const;

/** One picture the crop takes. */
export type SquareCropPicture = {
  /**
   * One per FILE, not per place: what this visit framed is kept under it, so a
   * file put in another's place under the same id would take its framing.
   */
  readonly id: string;
  /**
   * What the picture is framed from, and so its limits: the zoom runs from
   * this picture's fill of the square to 10×, and no edge of it comes inside
   * the frame. A new picture hands in itself; one framed within an earlier
   * square hands in that square. The same string for as long as the crop
   * stands: another `src` is another picture to load and measure. An object URL
   * stays alive until the crop is gone.
   */
  readonly src: string;
  /** The framing it opens with, `CENTERED` where it has none yet. */
  readonly crop: Crop;
};

/**
 * One picture's framing as `Next` hands it back, `crop.area` measured in its
 * `src`'s pixels.
 *
 * `area: null` SAYS THE PICTURE WAS NEVER ON THE STAGE, or never loaded there:
 * nobody framed it, and it stays what it was. A picture that was on the stage
 * always comes back measured, left alone or not. To tell a held square nobody
 * changed, compare its area with the largest centred square of the picture.
 */
export type SquareCropFraming = { readonly id: string; readonly crop: Crop };

export type SquareCropProps = {
  title: string;
  /** The arrow's and the X's names, by entrance (ReplyCrop.md:55-57, :67-69). */
  backLabel: string;
  onBack: () => void;
  leaveLabel: string;
  onLeave: () => void;
  /**
   * In the caller's order, which the strip and `onNext` keep. Never empty: with
   * no picture nothing is drawn, not even the way out.
   */
  pictures: readonly SquareCropPicture[];
  /** The id of the picture that stands on the stage when the crop opens. */
  first: string;
  /** Every picture's framing, in the order of `pictures`. */
  onNext: (framings: readonly SquareCropFraming[]) => void;
};

/**
 * The comment's square crop: the body the reply and the comment edit open.
 * Its host is a column with a bounded height, which it fills.
 */
export function SquareCrop({
  title,
  backLabel,
  onBack,
  leaveLabel,
  onLeave,
  pictures,
  first,
  onNext,
}: SquareCropProps) {
  const [focused, setFocused] = useState(first);
  /** What this visit framed; a picture not in it stands as it came. */
  const [framed, setFramed] = useState<Readonly<Record<string, Crop>>>({});
  const cropOf = (picture: SquareCropPicture) => framed[picture.id] ?? picture.crop;

  const staged = pictures.find((picture) => picture.id === focused) ?? pictures[0];
  if (staged === undefined) return null;

  return (
    <>
      <HeaderBar
        title={title}
        backLabel={backLabel}
        onBack={onBack}
        leaveLabel={leaveLabel}
        onLeave={onLeave}
        node={part(NODE, "header")}
      />
      {/* NEXT IS PINNED, THE REST SCROLLS UNDER IT where the window is too
          short (ReplyCrop.md:17-19). The gap over Next is never under the
          board's 24: 12 here and 12 in the foot. */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto *:shrink-0 px-6 pb-3 pt-2">
        {/* ONE FRAME PER PICTURE (`key`), as in `crop-step.tsx`: a frame handed
            on to the next picture would report the last one's measurements
            under the new one's id. */}
        <CropFrame
          key={staged.id}
          src={staged.src}
          shape={SQUARE}
          crop={cropOf(staged)}
          onChange={(next) => setFramed((now) => ({ ...now, [staged.id]: next }))}
          zoomSlider
          testId="reply-crop-frame"
          node={NODE}
        />
        {pictures.length > 1 && (
          // No scroller of its own: a comment's four 48px tiles fit every
          // column, and a scroller would cut the framed tile's outline.
          <ul className="m-0 flex list-none gap-2 p-0" {...testAttributes(part(NODE, "pictures"))}>
            {pictures.map((picture, index) => (
              <li key={picture.id} className="flex-none">
                <button
                  type="button"
                  data-testid={`reply-crop-pick-${index}`}
                  aria-label={`Picture ${index + 1} of ${pictures.length}`}
                  aria-current={picture.id === staged.id}
                  onClick={() => setFocused(picture.id)}
                  className={`cg-focus block rounded-small ${
                    picture.id === staged.id ? "outline outline-2 outline-offset-1 outline-primary" : "opacity-65"
                  }`}
                >
                  <MediaThumb
                    src={picture.src}
                    crop={cropOf(picture)}
                    node={instance(part(NODE, "pictures"), "thumb", String(index + 1))}
                  />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex-none px-6 pb-4 pt-3">
        <PillButton
          testId="reply-crop-next"
          node={part(NODE, "next")}
          full
          onClick={() => onNext(pictures.map((picture) => ({ id: picture.id, crop: cropOf(picture) })))}
        >
          Next
        </PillButton>
      </div>
    </>
  );
}
