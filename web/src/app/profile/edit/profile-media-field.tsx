"use client";

// The profile edit's picture row (D13; ProfileEdit.jsx): the profile's one
// picture at 64px and the outline `Change picture`, which opens the device's
// picker and then the picture's own crop screen (`AvatarCrop`) — no crop is
// drawn inline (seam 324, 323-11).
//
// THE THREE VALUES ARE THE WHOLE POINT of this component. A profile update is
// three-valued where a content edit is two-valued: omitted leaves the picture
// alone, an explicit null CLEARS it back to the monogram, and an id replaces
// it. The difference is easy to get wrong in exactly one direction — treating
// "the author didn't touch it" as "the author cleared it" — so the field never
// reports a value it was not given, and the three states are named rather than
// inferred from an empty string.
//
// THE ROW'S BUTTONS (ProfileEdit.md:15-25, :113-115; ProfileEdit.jsx `state`;
// copy-voice, *The edit*): outlined and small, side by side on one line beside
// the picture. While a picture stands and nothing new is staged, `Change` ·
// `Remove`; once the removal or a new picture is staged, `Change` · `Undo`
// where Remove stood; else `Change picture` alone. The short words are spoken
// in full, and `Undo` after a new pick is spoken as it reads (:19).

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { part, type DataNode } from "@/lib/ui/data-node";
import { PillButton } from "@/lib/ui2/pill-button";
import { MonogramAvatar } from "@/lib/ui2/monogram-avatar";
import { cropPreviewStyle } from "@/lib/ui2/media/crop-preview";
import type { Crop } from "@/lib/ui2/media/crop";

/** What the field is holding, before any of it has been uploaded. */
export type ProfileMediaChoice =
  | { readonly kind: "unchanged" }
  | { readonly kind: "cleared" }
  | { readonly kind: "picked"; readonly file: Blob; readonly crop: Crop };

/** A new picture, back from its crop. */
export type PickedPicture = Extract<ProfileMediaChoice, { readonly kind: "picked" }>;

export const UNCHANGED: ProfileMediaChoice = { kind: "unchanged" };

/** The row's disc (ProfileEdit.jsx `MonogramAvatar size={64}`). */
const DISC = 64;

export function ProfileMediaField({
  name,
  currentUrl,
  choice,
  onRemove,
  onUndo,
  onPick,
  notice,
  testIdPrefix,
  node,
}: {
  /**
   * The registered screen (`profileEdit`): `Change picture` is its `picture`,
   * the second button its `remove` and, once a removal or a new picture is
   * staged, its `undo` (ProfileEdit.jsx).
   */
  node?: DataNode;
  /** For the monogram the avatar falls back to. */
  name: string;
  /** What the profile carries today, or null where it carries nothing. */
  currentUrl: string | null;
  choice: ProfileMediaChoice;
  /** Stages the picture's removal. */
  onRemove: () => void;
  /** Takes back the staged removal or the new picture. */
  onUndo: () => void;
  /** The upload's line, under the row (ProfileEdit.md:31, :33, :111). */
  notice?: ReactNode;
  /** A picture the picker handed back, for its crop screen. */
  onPick: (file: File) => void;
  testIdPrefix: string;
}) {
  const input = useRef<HTMLInputElement | null>(null);
  // The second button, if one stands: Undo once a removal or a new picture is
  // staged, Remove while the standing picture is untouched, none where no
  // picture stands (ProfileEdit.md:15, :21, :23, :113).
  const second = choice.kind !== "unchanged" ? "undo" : currentUrl !== null ? "remove" : null;
  const secondName =
    second === "remove" ? "Remove picture" : choice.kind === "cleared" ? "Undo removing the picture" : "Undo";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-4">
        <PictureDisc name={name} currentUrl={currentUrl} choice={choice} testId={`${testIdPrefix}-avatar-preview`} />
        <div className="flex flex-nowrap gap-2">
          <PillButton
            testId={`${testIdPrefix}-avatar-choose`}
            node={part(node, "picture")}
            variant="outlined"
            size="sm"
            label="Change picture"
            onClick={() => input.current?.click()}
          >
            {second === null ? "Change picture" : "Change"}
          </PillButton>
          {second !== null && (
            // ONE BUTTON, ITS WORD TURNING (:23, :25): Undo stands where Remove
            // stood, so a press keeps focus on the same control.
            <PillButton
              testId={`${testIdPrefix}-avatar-remove`}
              node={part(node, second)}
              variant="outlined"
              size="sm"
              label={secondName}
              onClick={second === "remove" ? onRemove : onUndo}
            >
              {second === "remove" ? "Remove" : "Undo"}
            </PillButton>
          )}
        </div>
      </div>

      {notice}

      <input
        ref={input}
        type="file"
        accept="image/*"
        data-testid={`${testIdPrefix}-avatar-input`}
        onChange={(event) => {
          const picked = event.target.files?.[0];
          if (picked) onPick(picked);
          event.target.value = "";
        }}
        className="sr-only"
      />
    </div>
  );
}

/**
 * The picture as the edit holds it, at the row's 64px: a fresh pick in its
 * framing, the monogram once removed, else what the profile carries — the
 * edit's row and the seal's head row draw the same disc.
 */
export function PictureDisc({
  name,
  currentUrl,
  choice,
  testId,
}: {
  name: string;
  currentUrl: string | null;
  choice: ProfileMediaChoice;
  testId: string;
}) {
  // One object URL per PICKED FILE. Derived rather than stored in state — an
  // effect that set it would render once with the old picture still showing.
  const file = choice.kind === "picked" ? choice.file : null;
  const preview = useMemo(() => (file === null ? null : URL.createObjectURL(file)), [file]);
  useEffect(() => {
    if (preview === null) return;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);
  if (choice.kind === "picked" && preview !== null) {
    return <FramedDisc src={preview} crop={choice.crop} testId={testId} />;
  }
  return (
    <MonogramAvatar name={name} src={choice.kind === "cleared" ? null : currentUrl} size={DISC} testId={testId} />
  );
}

/**
 * A fresh pick in the row's disc, showing the framing the crop gave it rather
 * than the whole picture (`crop-preview.ts`) — the bytes are cut only at Save.
 */
function FramedDisc({ src, crop, testId }: { src: string; crop: Crop; testId: string }) {
  const [failed, setFailed] = useState(false);
  const placed = cropPreviewStyle(crop, { width: DISC, height: DISC });
  return (
    <span
      data-testid={testId}
      style={{ width: DISC, height: DISC }}
      className="relative flex flex-none overflow-hidden rounded-full bg-secondary-container"
    >
      {!failed && (
        // eslint-disable-next-line @next/next/no-img-element -- a device-local object URL, never served media
        <img
          src={src}
          alt=""
          onError={() => setFailed(true)}
          style={placed ?? undefined}
          className={placed === null ? "size-full object-cover" : undefined}
        />
      )}
    </span>
  );
}
