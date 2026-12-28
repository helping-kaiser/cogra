"use client";

// AvatarCrop — the profile picture's crop, a screen of its own in the edit's
// flow (design/designs/canonical/screens/AvatarCrop.jsx; seam 324, 323-11:
// "No inline crop is drawn; build the screen").
//
// ONE CROP MODEL (seam 301; AvatarCrop.md:3-15): the circle is a FIXED frame,
// 342 × 342 at 24 in the 390 × 390 stage, and the picture moves and zooms
// under it, the rest of it in view under the 45 % scrim — `CropFrame`'s
// `avatar` shape, whose geometry and output `crop.test.ts` and
// `crop-output.test.ts` pin. The zoom track stands under it; Next is pinned
// in the foot; no line says how to move the picture (round 44).
//
// THE WAYS OUT (AvatarCrop.md:17-23) belong to the entrance, so the screen
// takes them as props. From Change picture on the profile edit, Next brings
// the picture back to the edit, to be signed with the fields under one seal —
// never the picture's own seal; from the head's change badge, Next opens the
// picture's own seal (`AvatarSeal`, `/profile/picture`). The arrow goes "one
// stage back, to where the picture was chosen": on the web the picker is the
// platform's own file dialog, a surface with no screen of its own to return
// to, so the arrow returns to the screen that opened it — the edit or the
// profile — the picture unused (seam 335, 325-2). The X leaves the flow,
// nothing signed.

import type { ReactNode } from "react";

import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { SettlingLine } from "@/lib/ui2/compose/edit-acts";
import { HeaderBar } from "@/lib/ui2/header-bar";
import { PillButton } from "@/lib/ui2/pill-button";
import { CropFrame } from "@/lib/ui2/media/crop-frame";
import { AVATAR_RATIO } from "@/lib/ui2/media/aspect";
import { CROP_STAGE, frameOf, type Crop } from "@/lib/ui2/media/crop";
import { PINNED_PAGE } from "@/lib/ui2/screen-layer";

/** The screen's title and its X's spoken name (AvatarCrop.jsx `WizardHeader`). */
export const AVATAR_CROP_TITLE = "Your picture";
export const AVATAR_CROP_LEAVE = "Leave";

/** The back arrow's name, by entrance (AvatarCrop.md:35-37). */
export const AVATAR_CROP_BACK = { edit: "Back to the edit", badge: "Back to your profile" } as const;

/** The registered screen (nodes.json `avatarCrop`). */
const NODE: DataNode = { path: "avatarCrop" };
const SETTLING = part(NODE, "settling");
const NEXT = part(NODE, "next");

/**
 * A picture the crop refuses: its line in the error voice, `avatarCrop.refusal`,
 * no Retry and no Remove it (AvatarCrop.md:49-51; the board's label-small line).
 */
export function AvatarCropRefusal({ children }: { children: ReactNode }) {
  return (
    <p role="alert" {...testAttributes(part(NODE, "refusal"), "avatar-crop-refused")} className="m-0 text-label-small text-error">
      {children}
    </p>
  );
}

/**
 * What the crop was handed (the board's `picked` chip): the picture to frame,
 * or the refusal of the picked file, whose line the empty circle reads.
 */
export type AvatarCropPicked =
  | { readonly kind: "fine"; readonly src: string }
  | { readonly kind: "refused"; readonly line: string };

/**
 * What the circle leaves free on each side, as a share of the stage: the live
 * one's own (`frameOf`), the same at every width because the frame scales with
 * the stage.
 */
const EMPTY_INSET = `${(frameOf("avatar", AVATAR_RATIO, CROP_STAGE.avatar.width).left / CROP_STAGE.avatar.width) * 100}%`;

/**
 * The frame with nothing in it (AvatarCrop.jsx, the `picked` chip's empty
 * stage): a refused file never joins, so nothing stands in the circle to move
 * or zoom and the zoom goes with it (AvatarCrop.md:49). The stage is the crop's
 * own — the column's width plus its padding, square — and the circle stands
 * where the live one would (`EMPTY_INSET`).
 */
function EmptyCircle() {
  return (
    <div
      data-testid="avatar-crop-empty"
      aria-hidden="true"
      style={{ aspectRatio: `${CROP_STAGE.avatar.width} / ${CROP_STAGE.avatar.height}` }}
      className="relative -mx-6 flex-none"
    >
      <div style={{ inset: EMPTY_INSET }} className="absolute rounded-full bg-surface-container-highest" />
    </div>
  );
}

export function AvatarCrop({
  picked,
  crop,
  onCrop,
  onNext,
  onBack,
  onLeave,
  problem,
  settling = false,
  opener,
}: {
  /** The picked picture as an object URL, or its refusal. */
  picked: AvatarCropPicked;
  crop: Crop;
  onCrop: (next: Crop) => void;
  /** Hands the framed picture on: back to the edit, or to its own seal. */
  onNext: () => void;
  /** Back to the screen that opened the picker, the picture unused. */
  onBack: () => void;
  /** Leaves the flow; nothing is signed. */
  onLeave: () => void;
  /** What stopped Next, standing over it; nothing stands there otherwise. */
  problem?: ReactNode;
  /**
   * The last profile or picture change has not landed (AvatarCrop.md:23-29):
   * Next stays visible and inert under `Your last change is still settling.`,
   * the quiet line announced as a status. Only the badge's opener holds.
   */
  settling?: boolean;
  /** Which door opened the crop: it names the back arrow. */
  opener: keyof typeof AVATAR_CROP_BACK;
}) {
  return (
    <main
      {...testAttributes(NODE, "avatar-crop")}
      className={`mx-auto flex ${PINNED_PAGE} w-full max-w-2xl flex-col bg-surface text-on-surface`}
    >
      <HeaderBar
        title={AVATAR_CROP_TITLE}
        backLabel={AVATAR_CROP_BACK[opener]}
        node={part(NODE, "header")}
        onBack={onBack}
        onLeave={onLeave}
        leaveLabel={AVATAR_CROP_LEAVE}
        testId="avatar-crop-header"
        focusTitle
      />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto *:shrink-0 px-6 pb-4 pt-2">
        {picked.kind === "fine" ? (
          <CropFrame src={picked.src} shape="avatar" crop={crop} onChange={onCrop} zoomSlider testId="avatar-crop-frame" node={NODE} />
        ) : (
          <>
            <EmptyCircle />
            <AvatarCropRefusal>{picked.line}</AvatarCropRefusal>
          </>
        )}
        <div className="flex-1" />
        {problem}
        {settling && <SettlingLine node={SETTLING} />}
        {/* AvatarCrop.md:59: Next stays and dims on a refused pick, and moves
            nothing on — the board dims it for either hold. */}
        <PillButton testId="avatar-crop-next" node={NEXT} full disabled={settling || picked.kind === "refused"} onClick={onNext}>
          Next
        </PillButton>
      </div>
    </main>
  );
}
