import React from "react";
import { InlineAction } from "../core/Button.jsx";

/* The two upload notices (media slice, 2026-08-31). Upload runs in the
   background from the moment a picture has its crop (the crop happens on the
   device; only the cropped export is uploaded), so most posts never see
   either — these appear only when the author outruns the network.

   `UploadStatusLine` is THE SEAL'S GATE: nothing signs until the content it
   signs exists. The sign button stays enabled while it runs — a press waits
   for the bytes in the commit's in-flight word, then signs (jakob 2026-10-02)
   — and is disabled only at the line's failed reading.
   `UploadErrorLine` is the failure's words — the tile wears the badge
   (`MediaThumb failed`), this line carries Retry and Remove, in error colour
   for the fact and primary for the ways out. Direction-by-words, as always.

   THE WAYS OUT FOLLOW THE FAILURE. A network failure can be retried, so it
   offers both. A file the surface refuses — too big for its cap, or a format
   nothing here can read — cannot be retried into working, so it offers only
   Remove it: `onRetry` omitted drops the link rather than dangling a control
   that would fail the same way twice. */

function Ring({ progress = 0.55, size = 18 }) {
  const r = 11;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 28 28" width={size} height={size} aria-hidden="true" style={{ flex: "none" }}>
      <circle cx="14" cy="14" r={r} fill="none" stroke="var(--border-hairline)" strokeWidth="3" />
      <circle
        cx="14"
        cy="14"
        r={r}
        fill="none"
        stroke="var(--primary)"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={`${Math.max(0.02, Math.min(1, progress)) * c} ${c}`}
        transform="rotate(-90 14 14)"
      />
    </svg>
  );
}

/* THE GATE HAS A FAULT READING (jakob's ruling, the night batch 2026-10-01 —
   audit K6.2). An upload that fails while the seal waits on it leaves the gate
   closed for a reason the running line cannot say: `failed` swaps the ring and
   the count for the failure's fact in error ink, the gate's consequence in the
   quiet voice, and `Retry` — a fault, so the way out is to ask again, the way
   every transport fault in the product does. No `Remove it` here: the seal reads
   back, and what the reply carries is changed one stage back. The sign button
   is disabled at this reading only (jakob 2026-10-05); the running reading
   keeps it enabled. A clip's fault reads `The video didn't upload.` through
   `message`; a failed cover keeps `One picture didn't upload.`, the cover
   being one picture.

   THE GATE NAMES WHAT IT WAITS FOR, PER KIND (jakob 2026-10-02, pads 3: "per
   content of course"). `media` is the body's kind: pictures by default, and a
   clip reads `…signing waits for the video.` An edit that changed a clip's
   cover waits for that one picture by its name, `…signing waits for the
   cover.` (`media="cover"` — the edit's gate is jakob's, 2026-10-05).

   THE PICTURES' NOUN COUNTS (jakob 2026-10-05, the 136 round's 5b). A gate
   waiting on one picture says so: at a `total` of one the line reads
   `…signing waits for the picture.`, and `the pictures` from two up. The
   video and the cover are one thing already, so their nouns never change. */
/* THE GATE HAS A REFUSED READING (round 51 act 2, jakob 2026-11-17, B3). A
   picture the server refused at upload will never land, so the gate's
   consequence — `Signing waits for it.` — would be untrue and `Retry` cannot
   change the answer: `refused` keeps the failure's fact alone, in error ink,
   with no `Retry`. The sign button stays disabled, and the way out is the
   seal's `Back`, to the stage that holds `Remove it`. A clip's reads `The
   video didn't upload.` through `message`, as its fault does. */
/* `node` is the data-node name its placer gives the line (seam 248): the line
   takes it, and names its parts — uploading, `line`; failed, `message`,
   `wait` and `retry`; refused, `message`. Given none, it renders exactly as
   before. */
export function UploadStatusLine({ done, total, progress, media = "pictures", failed = false, refused = false, message = "One picture didn't upload.", onRetry, node }) {
  if (refused) {
    return (
      <p style={{ margin: 0, textAlign: "center", fontSize: "var(--text-body-medium)", letterSpacing: "var(--text-body-medium--letter-spacing)", fontWeight: "var(--text-body-medium--font-weight)", lineHeight: "var(--text-body-medium--line-height)" }} data-node={node}>
        <span style={{ color: "var(--error)" }} data-node={node && "message"}>{message}</span>
      </p>
    );
  }
  if (failed) {
    return (
      <p style={{ margin: 0, textAlign: "center", fontSize: "var(--text-body-medium)", letterSpacing: "var(--text-body-medium--letter-spacing)", fontWeight: "var(--text-body-medium--font-weight)", lineHeight: "var(--text-body-medium--line-height)" }} data-node={node}>
        <span style={{ color: "var(--error)" }} data-node={node && "message"}>{message}</span>{" "}
        <span style={{ color: "var(--text-secondary)" }} data-node={node && "wait"}>Signing waits for it.</span>{" "}
        <InlineAction size="lg" onClick={onRetry} style={{ display: "inline" }} node={node && "retry"}>
          Retry
        </InlineAction>
      </p>
    );
  }
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "var(--space-2)" }} data-node={node}>
      <Ring progress={progress ?? (total ? done / total : 0.5)} />
      <span
        data-node={node && "line"}
        style={{
          fontSize: "var(--text-body-medium)",
          letterSpacing: "var(--text-body-medium--letter-spacing)",
          fontWeight: "var(--text-body-medium--font-weight)",
          lineHeight: "var(--text-body-medium--line-height)",
          color: "var(--text-secondary)",
        }}
      >
        Uploading {done} of {total} — signing waits for the {media === "video" || media === "cover" ? media : total === 1 ? "picture" : "pictures"}.
      </span>
    </div>
  );
}

/* `node` names the line where its placer gives one (seam 248): `message`,
   `retry` and `remove` inside it. */
/* `onUndo` (round 53 act 2, jakob 2026-11-17, B2 = (b)): a picture the post
   or the comment already carries, whose re-crop failed to upload, offers
   `Undo` in `Remove it`'s place — it drops the re-crop alone, the published
   picture standing as it was. Never both: there is nothing published to fall
   back to for a picture added in the edit, and removing a published picture
   because its new framing failed is not what the reader asked. */
/* An upload the server refused with its rate limit, past the client's
   bounded re-sends, keeps the fault's ways out and says it is a limit: its
   `message` is the short form `Limit reached for now.`, here and in
   `UploadStatusLine`'s `failed` gate, since `Retry` stands beside it
   (jakob 2026-12-16, point 25, in its short form). */
/* `removable={false}` drops the line's own way back (jakob 2026-12-21, F4):
   where the screen's own `Undo` already unstages the pick (`ProfileEdit`),
   `Remove it` would be a second way to the same act on one screen. */
/* `several` is the line of more than one failed thing: `message` counts them
   and the way out reads `Remove them` (jakob 2026-12-29, answers 147, point 7:
   an edit's refused tags; copy-voice, the plural of a failed upload). */
export function UploadErrorLine({ message = "One picture didn't upload.", onRetry, onRemove, onUndo, removable = true, several = false, node }) {
  return (
    <p style={{ margin: 0, fontSize: "var(--text-label-small)", fontWeight: "var(--text-label-small--font-weight)", lineHeight: "var(--text-label-small--line-height)", letterSpacing: "var(--text-label-small--letter-spacing)" }} data-node={node}>
      <span style={{ color: "var(--error)" }} data-node={node && "message"}>{message}</span>{" "}
      {onRetry && (
        <>
          <InlineAction size="sm" onClick={onRetry} node={node && "retry"}>
            Retry
          </InlineAction>
          {removable && (
            <>
              {" "}
              <span style={{ color: "var(--text-secondary)" }}>·</span>{" "}
            </>
          )}
        </>
      )}
      {!removable ? null : onUndo ? (
        <InlineAction size="sm" onClick={onUndo} node={node && "undo"}>
          Undo
        </InlineAction>
      ) : (
        <InlineAction size="sm" onClick={onRemove} node={node && "remove"}>
          {several ? "Remove them" : "Remove it"}
        </InlineAction>
      )}
    </p>
  );
}
