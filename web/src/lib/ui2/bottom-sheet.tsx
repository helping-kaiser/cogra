"use client";

// The bottom sheet — a drawer the reader opened and can drop.
//
// It comes from the edge it goes back to, covers the bottom bar, traps nothing,
// and is never open beside the stance pad. The compose flow presents the
// license and the sensitive mark this way; the overflow menu presents as one by
// default, because both clients render at phone width and a popover pinned to a
// 24px glyph is a desktop idiom.
//
// Built on the native `<dialog>` element rather than a hand-rolled overlay: it
// gives the top layer, the backdrop, modal focus containment, and Escape
// without any of them being reimplemented — which is the documented platform
// answer and the same one `join-prompt` already takes in the 1.0 layer.

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";

import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { exitDuration, SHEET_OUT_MS } from "@/lib/ui/motion";
import { nameInLine, nameInText } from "@/lib/ui/names";
import { ScrollHostProvider } from "@/lib/ui/scroll-host";

import { CoveringLayerProvider, useCoversSurface } from "./covering-layer";
import { pressIsOnScrim, useSheetDrag } from "./sheet-drag";
import type { KeyboardClass } from "./screen-layer";

/**
 * THE SLIVER A SHEET AT ITS CEILING LEAVES BEHIND (`_shared.jsx:1249` —
 * `height="calc(100% - 72px)"`).
 */
export const SHEET_CEILING_SLIVER_PX = 72;

/**
 * THE SHEET CEILING — how tall a sheet may ever be (jakob's ruling, the
 * sheets-and-video round, 2026-09-22: design/readme.md §13 and
 * `design/components/core/BottomSheet.jsx:29-49`, whose master spells the
 * same `calc(100% - 72px - env(safe-area-inset-top, 0px))`).
 *
 * A sheet's top edge never rises above a {@link SHEET_CEILING_SLIVER_PX}
 * strip measured from the top of the SAFE AREA. On the web that is the top of
 * the viewport, plus whatever the device keeps for itself — `dvh` is what
 * makes it the LIVE viewport rather than the one the browser's own chrome was
 * hiding, and `env(safe-area-inset-top)` is the notch the viewport still
 * counts. The rounded corners keep a strip of the surface behind visible: a
 * drawer that reached the top edge would read as a destination.
 *
 * THE CEILING CAPS THE OTHER CLASSES RATHER THAN REPLACING THEM, which is why
 * it arrives inside a `min()` and not as the height itself: a content sheet
 * keeps its class — the master's 62% default, the raised 88% where its board
 * asks — and the ceiling only binds on a screen short enough for that
 * percentage to reach the sliver.
 *
 * It is a style rather than a Tailwind class because Tailwind scans source
 * TEXT for class names — a class built from the sliver could never be
 * generated, so the number would have to be written out a second time in a
 * literal, which is exactly the drift the constant exists to stop. The sheet
 * already carries a style for its drag offset; this rides beside it.
 *
 * A sheet that does not ride the keyboard (`keyboard="stays"`) keeps this
 * ceiling with the keyboard up: its foot stays where it is, under it.
 */
export const SHEET_CEILING = `calc(100dvh - ${SHEET_CEILING_SLIVER_PX}px - env(safe-area-inset-top, 0px))`;

/**
 * THE CEILING OF A SHEET THAT RIDES: the master's `100%` is the visible
 * screen, so the on-screen keyboard comes off it — the ceiling is measured in
 * the band left above the keyboard (`keyboard-inset.ts`). With no keyboard the
 * inset is 0 and this is {@link SHEET_CEILING} exactly.
 */
export const SHEET_CEILING_RIDING = `calc(100dvh - ${SHEET_CEILING_SLIVER_PX}px - env(safe-area-inset-top, 0px) - var(--keyboard-inset, 0px))`;

/**
 * A ONE-FIELD SHEET RIDES ABOVE THE KEYBOARD (seam 388, point 1: the alt-text
 * sheet, the sensitive sheet's reason): the dialog's bottom margin is the
 * keyboard's height, so the whole surface — field, Done and all — stands on
 * the keyboard's top edge. A sheet of several fields, or of none, takes no
 * lift (point 2).
 */
export const SHEET_KEYBOARD_LIFT = "var(--keyboard-inset, 0px)";

/**
 * THE RAISED CLASS (`BottomSheet.jsx`: "the raised 88% class stays what a sheet
 * asks for when its content needs the room") — the boards that ask for it by
 * name (`maxHeight="88%"`: the opinions and cited-by lists among them).
 */
export const SHEET_RAISED = "88dvh";

/**
 * THE MASTER'S OWN DEFAULT CLASS (`BottomSheet.jsx`: "`maxHeight` keeps its 62%
 * default") — what a board that names no class, or names 62%, draws.
 */
export const SHEET_DEFAULT = "62dvh";

/** What a sheet's surface is bounded by. */
function sheetHeight(
  tallest: boolean,
  height?: string,
  max: string = SHEET_DEFAULT,
  ceiling: string = SHEET_CEILING,
): CSSProperties {
  if (height !== undefined) return { height: `min(${height}, ${ceiling})` };
  return tallest ? { height: ceiling } : { maxHeight: `min(${max}, ${ceiling})` };
}

/**
 * THE SURFACE'S OWN PADDING (`BottomSheet.jsx`: `padding: var(--space-2) 0
 * calc(var(--space-6) + env(safe-area-inset-bottom, 0px))`): 8 over the grip,
 * 24 and the device's bottom inset under the last child. It is the surface's,
 * inside its border box — so a height class stays the surface's whole height —
 * never a child's margin standing in for it.
 */
const SHEET_PAD_TOP = "0.5rem";
const SHEET_PAD_BOTTOM_SUM = "1.5rem + env(safe-area-inset-bottom, 0px)";
const SHEET_PAD_BOTTOM = `calc(${SHEET_PAD_BOTTOM_SUM})`;

/**
 * THE COLUMN FITS INSIDE THE PADDED SURFACE: a capped sheet's column takes the
 * surface's class less that padding. A pinned one (`tallest`, `height`) has a
 * definite surface, so its column simply fills the content box.
 */
function columnHeight(
  tallest: boolean,
  height?: string,
  max: string = SHEET_DEFAULT,
  ceiling: string = SHEET_CEILING,
): CSSProperties {
  if (tallest || height !== undefined) return { height: "100%" };
  return { maxHeight: `calc(min(${max}, ${ceiling}) - ${SHEET_PAD_TOP} - (${SHEET_PAD_BOTTOM_SUM}))` };
}

/**
 * A FOOT-LESS BODY SCROLLS THROUGH THE SURFACE'S BOTTOM PADDING. The master's
 * capped surface is its own scroller, so its padding ends the scroll and the
 * content runs to the edge on the way there. Here the body is the scroller
 * (so the grip and the title stay put); it reaches into the padding by exactly
 * the padding and carries the same amount at its end — the surface's box, the
 * content's travel and the gap under the last child all stay the master's.
 */
const BODY_THROUGH_PADDING: CSSProperties = {
  marginBottom: `calc(-1 * (${SHEET_PAD_BOTTOM_SUM}))`,
  paddingBottom: SHEET_PAD_BOTTOM,
};

export function BottomSheet({
  open,
  onClose,
  title,
  titleTrailing,
  titleHidden = false,
  tallest = false,
  height,
  foot,
  footFlush = false,
  children,
  bodyRef,
  testId = "bottom-sheet",
  stacked = false,
  coverHeld = false,
  node,
  focusTitle = false,
  initialFocus,
  rows = false,
  maxHeight,
  dragFromHandle = false,
  keyboard = "stays",
}: {
  /**
   * WHETHER THE SHEET RIDES THE ON-SCREEN KEYBOARD (seam 388): `rides` for a
   * sheet of ONE field with its `Done`, which then stands on the keyboard's
   * top edge; `stays` — the default, and every sheet of several fields or of
   * none — keeps its place, the keyboard over its foot.
   */
  keyboard?: KeyboardClass;
  /**
   * A SHEET HOSTING A PAD DRAGS ONLY FROM ITS HANDLE AND TITLE ZONE
   * (`BottomSheet.jsx`; StancePad.prompt.md: "the field owns every pointer
   * that starts on it"): the pair sheets, whose square is the pad.
   */
  dragFromHandle?: boolean;
  /**
   * The height class the board asks for (`BottomSheet.jsx` `maxHeight`), held
   * under the ceiling like every class — {@link SHEET_RAISED} for the boards
   * drawn at 88%. Absent, the master's 62% default ({@link SHEET_DEFAULT}).
   */
  maxHeight?: string;
  /**
   * A SHEET OF ROWS (BottomSheet.jsx with `SheetItem`s, the ⋮'s menus): the
   * master's own geometry — 8px over the grip, 12 under it, rows edge to edge
   * carrying their own 24px gutter, and 24 under the last. A sheet that holds
   * a title, fields or prose keeps the padded body — its 24px gutter, and
   * NOTHING ABOVE ITS CONTENT: the master's surface adds no gap between the
   * `SheetTitle` (its own 8px under it) and what follows, so a sheet whose
   * board draws one (the staged lists' `8px 24px 0`) carries it itself
   * (W-SHEET-PT2, round 25's re-measure).
   */
  rows?: boolean;
  /**
   * Focus lands on the TITLE when the sheet opens, rather than on its first
   * control — for a sheet whose sidecar says so (SettingsLicense.md: "focus
   * moves to its title"), so a listener hears what opened before any choice.
   */
  focusTitle?: boolean;
  /**
   * The control focus lands on when the sheet opens — the dialog pattern's
   * default (WAI-ARIA APG: the first focusable control), named explicitly for
   * a sheet whose first control is one the platform's own pick would skip: a
   * visually-hidden route (the pair sheets' `Set exact values for …`). Focused
   * after `showModal()`, since a control inside a closed dialog takes none.
   */
  initialFocus?: RefObject<HTMLElement | null>;
  /**
   * The registered sheet node on a registered screen
   * (`settings.licenseSheet`): the sheet is the node, its grip `dragHandle`
   * and its heading row `title` — the surface then wears the node's id
   * instead of `testId`.
   */
  node?: DataNode;
  open: boolean;
  onClose: () => void;
  /**
   * THE HANDOVER FRAME. The sheet keeps announcing its cover after it drops,
   * for as long as this is true — the one exception to "it covers until the
   * reader drops it". A sheet that steps aside for a full-focus surface it
   * raised (the comment thread yielding to the reply wizard or the comment
   * editor) holds its cover until that surface stands and gives it back when
   * the sheet rises again, so the surface beneath never reads the moment
   * between the two as the suspension lifting: no clip there starts, and
   * none is decided from empty, only to be stopped a frame later
   * (Feed.md:33, "ALWAYS no clip on the feed plays GIVEN a sheet or a dialog
   * covers the feed" — the takeover covers it all along).
   */
  coverHeld?: boolean;
  // Every sheet is titled: the title is what the sheet is labelled by, so a
  // screen reader announces what opened rather than "dialog".
  title: string;
  /**
   * What the heading line carries besides its name (design's `SheetTitle`
   * `trailing`) — a sheet's own "?", or the switch the sheet exists for. The
   * dialog's accessible name still comes from `title` alone; this only adds
   * to the drawn row.
   */
  titleTrailing?: ReactNode;
  /**
   * A sheet whose content heads itself draws no title row — design keeps the
   * two apart (`BottomSheet` takes an `ariaLabel`; `SheetTitle` is a separate
   * master a board includes when it wants one). A menu is its own rows, and the
   * license block's caption already says `License terms`, so a title above it
   * would say the words twice a few pixels apart in two sizes. The name still
   * reaches a screen reader through `aria-label`, which is where one asks.
   */
  titleHidden?: boolean;
  /**
   * THE TALLEST CLASS, ASKED FOR BY NAME (`BottomSheet.jsx`'s own `tallest`).
   * A sheet is content-sized by default and grows with what it carries, held
   * under {@link SHEET_CEILING}; `tallest` pins it AT the ceiling instead.
   * The comments sheet is the one that asks: "a pinned input row at its foot
   * needs the surface itself to own the height" (readme §13, 2026-08-28), and
   * a sheet sized by its content would rise and fall as a page of comments
   * lands. Its children manage their own scrolling from there — which is also
   * why the composer's growth comes out of the list above it.
   */
  tallest?: boolean;
  /**
   * A HEIGHT OF ITS OWN, held under the ceiling like every class. The filter
   * sheets take `maxHeight` instead: as tall as their content, never over 88%
   * (FeedSheet.md:3, SettingsReading.md:7), the foot pinned and the sections
   * scrolling above it where they outrun that height.
   */
  height?: string;
  /**
   * The row pinned below the scrolling body — design's `CommentComposerFoot`
   * slot. It sits outside the scroll region so it stays reachable however
   * long the body is, and it carries its own gutters, the way every slot of
   * design's `BottomSheet` does.
   */
  foot?: ReactNode;
  /**
   * The foot sits flush under the body, with no 8 of its own: the filter
   * sheets, whose last section closes on the master's 16 (`BottomSheet.jsx`:
   * "the slot adds no space of its own"; FeedSheet measured 2026-12-16).
   */
  footFlush?: boolean;
  children: ReactNode;
  /**
   * The scrolling body itself, for a sheet that has to know where its reader
   * was. The body is the scroller — not the dialog — and a closed dialog is
   * `display: none`, which drops the offset the browser was holding. A sheet
   * that gives way to a composer and takes the reader back therefore has to
   * measure and restore the place itself, and this is the element it does it
   * on (`scroll-pin.ts` says why a place is an anchor, not a number).
   */
  bodyRef?: RefObject<HTMLDivElement | null>;
  testId?: string;
  /**
   * This sheet opens over another sheet — the comment's menu and the
   * comment's license, both over the comments thread (design/readme.md:2364).
   * It takes the next tonal rung, `surfaceContainerHighest`: elevation is
   * tonal, and two surfaces at one rung claim one elevation. The native
   * `<dialog>` stacking already lets a later `showModal()` layer above an
   * earlier one with its own backdrop between them, so only the tone is
   * wired here — the dimming is the platform's top layer, not this prop.
   */
  stacked?: boolean;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const rides = keyboard === "rides";
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  // A SHEET OVER A SURFACE SUSPENDS THAT SURFACE'S STAGE (design/readme.md
  // §13; Feed.md:31). It covers from the moment it is raised to the moment
  // the reader drops it — the exit animation below is the drop already under
  // way — and what it draws stands on it, so a surface inside the sheet (the
  // comment thread) is a stage of its own that only a layer raised over the
  // sheet can cover (`covering-layer.tsx`). A handover holds it past the drop
  // (`coverHeld`): the same layer, never lowered and raised again.
  const layer = useCoversSurface(open || coverHeld, "suspend");
  // A DISMISSAL EXITS THE EDGE IT ENTERED FROM (design/tokens/transitions.css).
  // `close()` drops the element out of the top layer at once, so the sheet is
  // held open for the length of its exit animation and closed after.
  //
  // Which way it is going is derived from the prop as it changes, adjusted
  // during render rather than in an effect — React's own "you might not need an
  // effect": an effect that sets state on every open would cascade a render.
  const [closing, setClosing] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    setClosing(!open);
  }

  // `onClose` IS THE READER'S WORD (Escape, the backdrop, the pull, a control
  // inside): a close the sheet performs itself because the host already set
  // `open` false is the host's own doing and is never reported back. The
  // platform dispatches `close` as a task of its own, so that event can land
  // after the host has asked to reopen and, reported, would override it. The
  // flag marks the one close the sheet made; the dialog's close handler spends
  // it. A ref, not state: nothing renders from it, and it must hold from the
  // line before `close()` to an event that arrives in a later task.
  const closedByUs = useRef(false);
  // What the timer reads when it fires, so a sheet raised again inside the exit
  // is never closed by the timer the earlier drop armed.
  const openNow = useRef(open);
  useEffect(() => {
    openNow.current = open;
  });

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
      if (focusTitle) titleRef.current?.focus();
      else initialFocus?.current?.focus();
      return;
    }
    if (!dialog.open) return;
    const timer = setTimeout(() => {
      if (openNow.current) return;
      setClosing(false);
      // `close()` on a dialog that is no longer open (the reader's Escape beat
      // the timer) dispatches nothing, so a flag set for it would never be
      // spent and would swallow the reader's next Escape.
      if (!dialog.open) return;
      closedByUs.current = true;
      dialog.close();
    }, exitDuration(SHEET_OUT_MS));
    return () => clearTimeout(timer);
  }, [open, focusTitle, initialFocus]);

  const onDialogClose = () => {
    if (closedByUs.current) {
      closedByUs.current = false;
      return;
    }
    onClose();
  };

  // PULLING DOWN IS HOW A DRAWER IS DROPPED — M3's drag (`sheet-drag.ts`):
  // from the handle zone always, from a list only at its scroll-top, past a
  // quarter of the sheet or on a fling, and a snap back otherwise.
  //
  // IT PULLS THE SHEET, NEVER ITS CONTENTS: it moves the surface alone, so
  // nothing it does reaches what the sheet is showing, which is what keeps an
  // unfolded branch unfolded through a pull.
  const body = useRef<HTMLDivElement | null>(null);
  // The lowest element of the handle zone: the title row, or the grip where
  // the sheet draws no title.
  const handleZone = useRef<HTMLElement | null>(null);
  const drag = useSheetDrag({ sheet: ref, handleZone, handleOnly: dragFromHandle, open, onDismiss: onClose });

  return (
    <dialog
      ref={ref}
      {...testAttributes(node, testId)}
      aria-label={title}
      onClose={onDialogClose}
      // A press outside drops the sheet — the same gesture as the back arrow,
      // because a sheet is a drawer rather than a decision. A press on the
      // surface's own padding targets the dialog too, and is not one.
      onClick={(event) => {
        if (ref.current && pressIsOnScrim(ref.current, event)) onClose();
      }}
      style={
        {
          // The drag's offset rides `translate`, which composes with the
          // entry and exit animations' `transform` rather than fighting them:
          // a dismissing drag leaves from where it was let go, and a snap back
          // eases home (`cg-sheet-settle`) unless the reader asked for
          // stillness.
          translate: drag.offset === 0 ? undefined : `0px ${drag.offset}px`,
          ...sheetHeight(tallest, height, maxHeight, rides ? SHEET_CEILING_RIDING : SHEET_CEILING),
          marginBottom: rides ? SHEET_KEYBOARD_LIFT : undefined,
          paddingTop: SHEET_PAD_TOP,
          paddingRight: 0,
          paddingBottom: SHEET_PAD_BOTTOM,
          paddingLeft: 0,
        } as CSSProperties
      }
      // `mt-auto` is what puts it at the bottom edge: a dialog is centred by
      // default, and this one rises from the edge it will go back to. It
      // fills the screen up to a sliver below the safe area at most, so the
      // rounded corners keep a strip of the surface behind visible.
      className={`${
        closing ? "cg-sheet-out" : "cg-sheet-in"
      }${drag.dragging ? " select-none **:select-none" : " cg-sheet-settle"} mt-auto mb-0 w-full max-w-[42rem] rounded-t-extra-large border-0 ${
        // ONE SCRIM, HOWEVER MANY SHEETS. The system has a single dimming
        // token (`--scrim-dialog`, 50% black) and stacking moves the z-layer,
        // never the tone (design/components/core/BottomSheet.jsx). Every
        // native `<dialog>` paints its own `::backdrop`, so a sheet raised
        // over another one composited a second 50% over the first — ~75%
        // black, far darker than anything drawn. The upper sheet takes the
        // next tonal rung and no scrim of its own; the one beneath it is
        // still dimming the page.
        stacked
          ? "bg-surface-container-highest backdrop:bg-transparent"
          : "bg-surface-container-high backdrop:bg-scrim/50"
      } text-on-surface`}
    >
      <div
        data-testid={`${testId}-column`}
        className="flex flex-col"
        // The surface's bound less its padding: a percentage of an indefinite
        // height resolves to nothing, so the column cannot simply ask for
        // `100%` of a sheet that is only capped.
        style={columnHeight(tallest, height, maxHeight, rides ? SHEET_CEILING_RIDING : SHEET_CEILING)}
      >
        {/* The handle says the sheet can be pulled down, and it can. The
            gesture is read across the whole surface, so the grip marks where
            the eye goes rather than the only place that answers; the
            backdrop, Escape and the sheet's own action drop it too. The 8
            over it is the surface's padding, the 12 under it its own. */}
        <span
          aria-hidden="true"
          ref={(grip) => {
            if (titleHidden) handleZone.current = grip;
          }}
          className="mx-auto mb-3 h-1 w-8 flex-none rounded-full bg-outline-variant"
          {...testAttributes(part(node, "dragHandle"))}
        />
        {/* A heading is TEXT THAT WRAPS (NamesLong.md:11): `Report @…?` wraps
            at its spaces and the handle is one unit (`nameInText`), whole on a
            line or end-cut past one. */}
        {titleHidden ? null : titleTrailing === undefined ? (
          <h2
            ref={(title) => {
              titleRef.current = title;
              handleZone.current = title;
            }}
            tabIndex={-1}
            className="m-0 px-6 pb-2 text-title-medium outline-none"
            {...testAttributes(part(node, "title"))}
          >
            {nameInText(title)}
          </h2>
        ) : (
          <div
            ref={(row) => {
              handleZone.current = row;
            }}
            className="flex items-center gap-2 px-6 pb-2"
            {...testAttributes(part(node, "title"))}
          >
            <h2 ref={titleRef} tabIndex={-1} className="m-0 min-w-0 flex-1 text-title-medium outline-none">
              {nameInText(title)}
            </h2>
            {titleTrailing}
          </div>
        )}
        <div
          // The scroll host below needs the scroller too, so the node goes to
          // this component's own ref as well as the caller's.
          ref={(node) => {
            body.current = node;
            if (bodyRef) bodyRef.current = node;
          }}
          data-testid={`${testId}-body`}
          // A COLUMN, SO WHAT IT HOLDS CAN YIELD. A sheet that grows with a
          // field stops at the ceiling, and from there something has to give
          // way: the body's children shrink (down to their own `min-h-0`)
          // before the body starts scrolling, which is what puts the scroll
          // INSIDE the growing field rather than under the whole sheet. The
          // scroll stays as the fallback for content that cannot shrink.
          // A FOOT STANDS 8 UNDER THE BODY (SettingsLicense: the foot in the
          // padded column at its `gap:8px`); the 24 under the foot is the
          // surface's padding, as it is under a foot-less body.
          className={`flex min-h-0 flex-1 flex-col overflow-y-auto${rows ? "" : " px-6"}${foot === undefined || footFlush ? "" : " pb-2"}`}
          style={foot === undefined ? BODY_THROUGH_PADDING : undefined}
        >
          {/* What the sheet holds stands ON the sheet: a stage inside it is
              covered only by a layer raised over the sheet, and its scroller
              is this body — not the page under the sheet, which never scrolls
              while the sheet is up (`scroll-host.tsx`). */}
          <CoveringLayerProvider layer={layer}>
            <ScrollHostProvider value={body}>{children}</ScrollHostProvider>
          </CoveringLayerProvider>
        </div>
        {foot !== undefined && <div className="flex-none">{foot}</div>}
      </div>
    </dialog>
  );
}

// A row inside a sheet: the overflow menu's items, the license options.
//
// A ONE-LINE PLACE (BottomSheet.jsx `SheetItem`, round 40): the label never
// wraps and clips at its end with "…"; a handle in it — `Hide @ada` — is the
// part cut, the words keep their room (`nameInLine`).
//
// There is no destructive variant. "Remove" rides an ordinary row and the
// think-twice dialog behind it carries the weight — a removal is a deliberate
// act, not a failure, so it takes no new colour.
export function SheetItem({
  children,
  testId,
  onSelect,
  selected = false,
  node,
  edge = false,
}: {
  children: ReactNode;
  testId: string;
  onSelect: () => void;
  selected?: boolean;
  /** Edge to edge in a sheet of `rows`, carrying the 24px gutter itself (`SheetItem`). */
  edge?: boolean;
  /** The registered row (`feed.menuSheet.save`); it then names the row instead of `testId`. */
  node?: DataNode;
}) {
  return (
    <button
      type="button"
      {...testAttributes(node, testId)}
      onClick={onSelect}
      aria-pressed={selected || undefined}
      // `SheetItem`'s padding: 14 over and under the label-large line
      // (`calc((48px − 20px) / 2)`), the 48px minimum only a floor under it.
      className={`cg-state cg-focus flex min-h-12 w-full items-center gap-3 py-3.5 text-left text-label-large ${edge ? "px-6" : "rounded-small px-2"} ${
        selected ? "text-primary" : "text-on-surface"
      }`}
    >
      <span className="min-w-0 flex-1 truncate">{nameInLine(children)}</span>
    </button>
  );
}
