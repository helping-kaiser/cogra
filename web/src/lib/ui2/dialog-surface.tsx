"use client";

// THE DIALOG SURFACE (design/components/core/JoinPrompt.jsx `DialogSurface`):
// a headline-small title, the body in the secondary ink, and the answers on
// one right-aligned row, or one per row where there are three — over a scrim,
// the page beneath inert.
//
// Built on the native modal `<dialog>`, as `HelpDialog` and `RemoveConfirm`
// are: the top layer, the backdrop, modal focus containment and Escape come
// from the platform rather than being reimplemented. Focus lands on the TITLE
// when it opens (ChangeHandleConfirm.md, SignOutConfirm.md), so a listener
// hears what is being asked before any answer.
//
// `locked` holds the dialog up while its commitment is in flight: Escape, the
// scrim and system Back do nothing then — and nothing dims, either.

import { Fragment, useEffect, useRef, type ReactNode } from "react";

import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { nameInText } from "@/lib/ui/names";

import { useCoversSurface } from "./covering-layer";
import { pressIsOnScrim } from "./sheet-drag";

/**
 * The surface's own box, shared with `HelpDialog`: `min(100vw − 2 × the dialog
 * inset, the dialog's max width)`, the board's own sizing (JoinPrompt.jsx:
 * `--dialog-inset` 32px, `--dialog-max-width` 20rem), padding inside it.
 */
export const DIALOG_SURFACE_BOX =
  "cg-dialog-in m-auto w-[min(calc(100vw_-_4rem),20rem)] rounded-extra-large border-0 bg-surface-container-high p-6 text-left text-on-surface backdrop:bg-scrim/50";

/** A dialog that carries a step never outgrows the inset: it scrolls inside it. */
const DIALOG_SURFACE_SCROLLS = "max-h-[calc(100dvh_-_4rem)] overflow-y-auto";

/** The body's ink and rhythm: the secondary ink, `space-4` between paragraphs. */
export const DIALOG_SURFACE_BODY = "mt-4 flex flex-col gap-4 text-body-medium text-on-surface-variant [overflow-wrap:anywhere]";

/** The answers' row, `space-6` under the body (JoinPrompt.jsx `DialogSurface`). */
export const DIALOG_SURFACE_ACTIONS = "mt-6 flex flex-wrap items-center justify-end gap-2";

/**
 * THREE ANSWERS STAND ONE PER ROW, end-aligned, in their order
 * (ShowSensitiveConfirm.md, "as every dialog with three answers stands them"):
 * they do not fit one row at the house width.
 */
export const DIALOG_SURFACE_STACKED_ACTIONS = "mt-6 flex flex-col items-end gap-2";

export function DialogSurface({
  title,
  body = [],
  step,
  actions,
  stacked = false,
  onDismiss,
  locked = false,
  node,
  testId,
  line,
  lineTestId,
  children,
}: {
  title: string;
  /**
   * One paragraph per entry, in the secondary ink. A string is wrapped in a
   * paragraph; a node is placed as it is, for a line that carries more than
   * words (the master's `asParagraphs`). None where the title is the question.
   */
  body?: readonly ReactNode[];
  /**
   * A PART THAT IS NOT WORDS, between the body and the line (the master's
   * `step`): the key step in `Sign out without a backup?`. It names and spaces
   * itself, and a dialog that carries one scrolls inside the inset when it
   * outgrows the screen.
   */
  step?: ReactNode;
  /** The answers, right-aligned on one row. */
  actions: ReactNode;
  /** Three answers stand one per row (`DIALOG_SURFACE_STACKED_ACTIONS`). */
  stacked?: boolean;
  /** Scrim, Escape or system Back — ignored while `locked`. */
  onDismiss: () => void;
  locked?: boolean;
  node?: DataNode;
  /** The dialog's own test id, where no registered node names it. */
  testId?: string;
  /**
   * THE FAULT THAT KEEPS A DIALOG UP (the master's `line`, seam 248): one line
   * in the failure register between the body and the answers — `That didn't
   * send. Try again.` — while the commitment's own slot reads `Retry`. Its own
   * slot rather than a body paragraph, so a registered dialog names it `line`
   * beside `title` and `body`.
   */
  line?: string;
  /** The line's test id, where no registered node names it. */
  lineTestId?: string;
  /** Anything the dialog says in itself beyond its body (an offline line). */
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const pressBegunInside = useRef(false);
  useCoversSurface(true, "suspend");
  const stepped = step !== undefined;

  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) return;
    if (!dialog.open) dialog.showModal();
    titleRef.current?.focus();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-surface-title"
      onCancel={(event) => {
        // Escape (and system Back, which browsers route the same way): the
        // platform would close the dialog itself, so the decision is ours.
        event.preventDefault();
        if (!locked) onDismiss();
      }}
      // A press on the surface's own padding targets the dialog too, and is
      // not one on the scrim. Nor is a press begun inside and let go outside:
      // its click lands on the dialog, at the release point, so where it began
      // is read as well. Capture, so no child can keep the press from it.
      onPointerDownCapture={(event) => {
        pressBegunInside.current = ref.current !== null && !pressIsOnScrim(ref.current, event);
      }}
      onClick={(event) => {
        if (ref.current !== null && !pressBegunInside.current && pressIsOnScrim(ref.current, event) && !locked) onDismiss();
      }}
      {...testAttributes(node, testId)}
      className={stepped ? `${DIALOG_SURFACE_BOX} ${DIALOG_SURFACE_SCROLLS}` : DIALOG_SURFACE_BOX}
      // A step can answer with a snackbar, which is `position: fixed`. A
      // transform animation held by its fill makes the dialog that snackbar's
      // containing block (CSS Animations 1, "act as if will-change"), and the
      // bar would scroll away with the words. The entrance ends on the resting
      // look, so nothing needs holding once it has run.
      style={stepped ? { animationFillMode: "backwards" } : undefined}
    >
      <h2
        id="dialog-surface-title"
        ref={titleRef}
        tabIndex={-1}
        className="m-0 text-headline-small outline-none [overflow-wrap:anywhere]"
        {...testAttributes(part(node, "title"))}
      >
        {nameInText(title)}
      </h2>
      {/* TEXT THAT WRAPS (JoinPrompt.jsx `DialogSurface`, round 40): the title
          and the body wrap at their spaces; a handle in them is one unit
          (`nameInText`), whole on a line or end-cut past one. */}
      {body.length > 0 && (
        <div className={DIALOG_SURFACE_BODY} {...testAttributes(part(node, "body"))}>
          {body.map((paragraph, index) =>
            typeof paragraph === "string" ? (
              <p key={paragraph} className="m-0">
                {nameInText(paragraph)}
              </p>
            ) : (
              <Fragment key={index}>{paragraph}</Fragment>
            ),
          )}
        </div>
      )}
      {step}
      {line !== undefined && (
        <p
          role="alert"
          className="m-0 mt-4 text-body-medium text-error [overflow-wrap:anywhere]"
          {...testAttributes(part(node, "line"), lineTestId)}
        >
          {line}
        </p>
      )}
      {children}
      <div className={stacked ? DIALOG_SURFACE_STACKED_ACTIONS : DIALOG_SURFACE_ACTIONS}>{actions}</div>
    </dialog>
  );
}
