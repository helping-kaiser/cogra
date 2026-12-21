"use client";

// The house help dialog — the one thing a `?` opens (the HelpDialog board).
//
// A plain centred dialog: a title, at most two short paragraphs, and Close. It
// explains rather than asks, so it carries no choice and no destructive action;
// the texts are copy-voice's, verbatim, because the wording IS the design here.
//
// One `?` per screen (design/readme.md §13), so this is opened from a header's
// help slot or from a sheet's own `?`, never from both at once.

import { useEffect, useRef, type ReactNode } from "react";

import { attachmentWords } from "@/lib/ui/attachment-readout";
import { useCoversSurface } from "./covering-layer";
import { DIALOG_SURFACE_ACTIONS, DIALOG_SURFACE_BODY, DIALOG_SURFACE_BOX } from "./dialog-surface";
import { PillButton } from "./pill-button";

export type HelpTopic = {
  readonly title: string;
  /**
   * At most two, per the copy rule. A paragraph is words, or words carrying a
   * `cg-exact` tail (readme §13): copy-voice italicises the digits a reader
   * sees only in exact mode, and a node is how a paragraph carries that span.
   */
  readonly paragraphs: readonly ReactNode[];
};

export function HelpDialog({
  open,
  onClose,
  topic,
  testId = "help-dialog",
}: {
  open: boolean;
  onClose: () => void;
  topic: HelpTopic;
  testId?: string;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  // A dialog over a surface suspends its stage (Feed.md:31, `covering-layer.tsx`).
  useCoversSurface(open, "suspend");

  // FOCUS IS THE PLATFORM'S MODAL DIALOG (HelpDialog.md:15-19; HTML,
  // "dialog focusing steps" and "close the dialog"): `showModal()` makes the
  // page beneath inert, so focus stays inside, and remembers what held focus,
  // so `close()` hands it back to the "?". Focus lands on the title, not on
  // Close: the title is a focusable area (`tabIndex -1`, never in the Tab
  // order), and it is focused here as `DialogSurface` does, whatever engine
  // picks the first focusable area.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      titleRef.current?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      data-testid={testId}
      aria-label={topic.title}
      onClose={onClose}
      // A press outside closes it: it is an explanation, not a decision, so
      // there is nothing to lose by dismissing it.
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      // THE DIALOG SURFACE'S OWN BOX AND RHYTHM (the History and Saved boards'
      // help=open draw `DialogSurface`): the clamp, the body in the secondary
      // ink, the answer `space-6` under it. Shared rather than copied, so the
      // two can never drift apart again.
      //
      // A TEXT TALLER THAN THE SCREEN SCROLLS IN THE BODY (HelpDialog.md:11):
      // the open dialog is a column capped by the platform's modal max-height,
      // the body its one scroller, so the title and Close stay in view. `open:`
      // only: a flex display on the closed dialog would show it.
      className={`${DIALOG_SURFACE_BOX} overflow-hidden open:flex open:flex-col`}
    >
      {/* The ring is not drawn on the title (the boards draw none); a screen
          reader hears the dialog's name, then the heading it lands on. */}
      <h2
        ref={titleRef}
        tabIndex={-1}
        className="cg-selectable m-0 shrink-0 text-headline-small outline-none [overflow-wrap:anywhere]"
      >
        {topic.title}
      </h2>
      <div data-testid={`${testId}-body`} className={`${DIALOG_SURFACE_BODY} min-h-0 overflow-y-auto`}>
        {topic.paragraphs.map((paragraph, index) => (
          <p key={index} className="cg-selectable m-0">
            {paragraph}
          </p>
        ))}
      </div>
      <div className={`${DIALOG_SURFACE_ACTIONS} shrink-0`}>
        <PillButton testId={`${testId}-close`} onClick={onClose}>
          Close
        </PillButton>
      </div>
    </dialog>
  );
}

// The texts, verbatim from design/guidelines/copy-voice.md. They live beside the
// component so a screen names a topic rather than retyping the words — a
// paraphrase here would be a design change made by accident.
export const HELP_TOPICS = {
  // The write rule's notice on the opinion pad (copy-voice, *Why signing
  // waits*; PadWriteRule.md): the pad keeps no draft, so the second
  // paragraph's clause is the pad's own (blessed jakob 2026-10-01).
  whySigningWaitsOnPad: {
    title: "Why signing waits",
    paragraphs: [
      "There's a limit to how many signed actions can go through in a short time — it keeps the network safe from flooding. You've hit it for now.",
      "Nothing was signed or spent. Try again in a little while.",
    ],
  },
  // The same dialog from the post's seal, whose draft is kept (copy-voice,
  // *Why signing waits*, blessed jakob 2026-10-01).
  whySigningWaits: {
    title: "Why signing waits",
    paragraphs: [
      "There's a limit to how many signed actions can go through in a short time — it keeps the network safe from flooding. You've hit it for now.",
      "Nothing was signed or spent, and your draft is kept. Try again in a little while.",
    ],
  },
  // The same dialog from the kept picks' seal, which keeps the picks (copy-voice,
  // *Why signing waits*, blessed jakob 2026-10-05).
  whySigningWaitsKept: {
    title: "Why signing waits",
    paragraphs: [
      "There's a limit to how many signed actions can go through in a short time — it keeps the network safe from flooding. You've hit it for now.",
      "Nothing was signed or spent, and your picks are still kept. Try again in a little while.",
    ],
  },
  // The same dialog from a reply's seal, which keeps no draft either (copy-voice,
  // *Why signing waits*: "from a reply's seal, which keeps none either, `Nothing
  // was signed or spent, and your reply is still here. Try again in a little
  // while.`"; WriteRuleFailed.md:27).
  whySigningWaitsAtReply: {
    title: "Why signing waits",
    paragraphs: [
      "There's a limit to how many signed actions can go through in a short time — it keeps the network safe from flooding. You've hit it for now.",
      "Nothing was signed or spent, and your reply is still here. Try again in a little while.",
    ],
  },
  // The same dialog from an edit, which keeps no draft: the clause says what is
  // true there (copy-voice, *Why signing waits*: "from a comment edit,
  // `Nothing was signed or spent, and your edit is still here. Try again in a
  // little while.`"; the post edit's mirror, blessed jakob 2026-10-16).
  whySigningWaitsAtEdit: {
    title: "Why signing waits",
    paragraphs: [
      "There's a limit to how many signed actions can go through in a short time — it keeps the network safe from flooding. You've hit it for now.",
      "Nothing was signed or spent, and your edit is still here. Try again in a little while.",
    ],
  },
  // The seal's own "?" — the post's and the reply's (copy-voice, *How signing
  // works*; payer-neutral by the v1.0.0 scope cut, jakob 2026-09-25).
  howSigningWorks: {
    title: "How signing works",
    paragraphs: [
      "Each piece of a post — the post itself, every tag, every citation — is signed on its own, in your name. They sign together: all of them land, or none does.",
      "Each signing is paid for — the cost is real, so each one still counts.",
    ],
  },
  license: {
    title: "License",
    paragraphs: [
      "Terms for anyone who reuses what you publish — credit, and a public record of use. They are not a statement about how you made it.",
      "The license is set when the post is first signed and can never change, not even by an edit. Your default lives in settings — Public domain until you change it.",
    ],
  },
  markingAsSensitive: {
    title: "Marking as sensitive",
    paragraphs: [
      "The mark veils the pictures and the words until a reader chooses to look. The title stays readable, so choosing is informed.",
      "Your reason, if you give one, is shown on the veil. The mark is public and travels with the post.",
    ],
  },
  describingPictures: {
    title: "Describing pictures",
    paragraphs: [
      "A description is read aloud by screen readers and shown when a picture can't load — plain words about what's there. It travels with the picture, public like the rest of the post. A video takes one description for the whole clip; its cover takes none of its own.",
      "Nothing is described for you: a picture without a description is skipped by screen readers, never guessed at.",
    ],
  },
  // The tag picker's one "?" (copy-voice, *Tagging*, the K13 round): the
  // dot is named by the dialog it opens.
  tagging: {
    title: "Tagging",
    paragraphs: [
      "A tag is a name anyone can use — nobody owns one, and using a name nobody has used before takes no extra step. Tagging is its own signed action, and it carries how much the post is about that tag.",
      "Names are lowercased, and a name can hold letters, digits, dot, dash and underscore. Tap a tag you have added to set how it relates.",
    ],
  },
  // The citation picker's one "?" (copy-voice, *Citing*; trimmed to v1.0.0's
  // citable kinds, jakob 2026-09-25).
  citing: {
    title: "Citing",
    paragraphs: [
      "A citation is its own signed action and carries an opinion of what you cite. You can cite a post, a comment or a person.",
      'A comment can also be cited from itself — open its menu and choose "Cite in a new post".',
    ],
  },
  editing: {
    title: "Editing",
    paragraphs: [
      'An edit signs a full new version on top; earlier versions stay public under "Edited". An edit never bumps it as new.',
      "Tag and citation changes ride the same signing, each as its own signed action. The license never changes.",
    ],
  },
  changingYourPicture: {
    title: "Changing your picture",
    paragraphs: [
      // Nothing more: the picture changing when it lands is expected, and
      // a "?" explains only what is new (copy-voice, jakob 2026-10-20).
      "Your profile is a public record, and changes to it are signed actions in your name.",
      "The signing is paid for, like your posts. The record that you changed it stays, like every signed action.",
    ],
  },
  // The profile change's seal (ProfileEditSeal; copy-voice, *Changing your
  // profile*, blessed jakob 2026-11-17): the picture's first paragraph, and a
  // second saying the fields sign together as one change.
  changingYourProfile: {
    title: "Changing your profile",
    paragraphs: [
      "Your profile is a public record, and changes to it are signed actions in your name.",
      "Everything you change here signs together, as one change, paid for like your posts. The record that you changed it stays, like every signed action.",
    ],
  },
  // The one-axis pad on your own post — the seal's and a post edit's
  // (copy-voice, *Your backing on your post*; blessed jakob 2026-10-16,
  // round 15). Its own topic, not the reply pad's: a reply signs an
  // opinion on somebody else's post with both axes, and this is the
  // authoring BACKING, one axis.
  //
  // copy-voice italicises `(+0.10)`: the italic tails are the `cg-exact`
  // spans (readme §13), so the face is drawn in both reading modes, the
  // digits only for a reader who asked for exact values, and the spoken
  // twin says both either way.
  yourBackingOnYourPost: {
    title: "Your backing on your post",
    paragraphs: [
      <>
        Publishing also signs your backing of your own post — for or against, from a gentle{" "}
        <span aria-hidden="true">🙂</span>
        <span aria-hidden="true" className="cg-exact">
          {" (+0.10)"}
        </span>
        <span className="sr-only">{attachmentWords(0.1)}</span> by default. An edit adds to it,
        starting at nothing, so an edit you don&apos;t adjust leaves it as it is.
      </>,
      "How much of it reaches you isn't part of publishing: once the post is out, give it an opinion on its face, like anyone's. Nothing is signed until Set. Swap the input in settings if you prefer sliders or numbers.",
    ],
  },
  yourKey: {
    title: "Your key",
    paragraphs: [
      "Signing needs your key, and it isn't on this browser — nothing is signed without it.",
      "A recovery code brings the key to any device. Until it's here, anything waiting on it stays on this device.",
    ],
  },
  // THE PAD'S "?" SAYS ONLY WHAT ITS NOTICE DOES NOT (PadKeyAbsent.md, round
  // 21; copy-voice, *The "?" dialogs*): the notice already says signing needs
  // the key and that the recovery code restores it, so this keeps to where the
  // key lives and what waits for the restore — in the browser's words.
  yourKeyOnPad: {
    title: "Your key",
    paragraphs: [
      "Your key lives where you made it or last restored it, never held by CoGra — nothing is signed in your name without it.",
      "Your recovery code brings it here. A pick you keep waits on this browser until then, and you review every kept pick before it's signed.",
    ],
  },
  // Explore's results' "?", named `How searching works`, over the *Searching*
  // dialog (copy-voice, *Searching* (the Explore tab's results); re-voiced for
  // the unified sigil law, blessed jakob 2026-10-16; the handle or tag
  // sentence, jakob 2026-12-16, wording 1).
  searching: {
    title: "Searching",
    paragraphs: [
      "Search reads names, handles and titles, never bodies. Start with @ to find people by their handle — what they made follows them. Start with # to find tags and what carries them. You can put a word after a handle or a tag. The search then stays with what that person made, or with what carries that tag, and looks for the word in the titles.",
      "Results put what's closest to you first — the numbers are your view, no one else's. Below the line, what's still beyond your reach, newest first. Your searches stay on this device.",
    ],
  },
  // Saved's header "?", named `How searching works` (Saved.md:107, :109;
  // copy-voice, *Searching* (Saved's header), blessed jakob 2026-12-16).
  searchingSaved: {
    title: "Searching",
    paragraphs: [
      "Search reads names, handles and titles, never bodies. Start with @ to find people by their handle. Start with # to find tags and what carries them. You can put a word after a handle or a tag. The search then stays with what that person made, or with what carries that tag, and looks for the word in the titles.",
    ],
  },
  // History's header "?", named `History` (History.md:119, :121; copy-voice,
  // *History* (History's header), blessed jakob 2026-12-16).
  history: {
    title: "History",
    paragraphs: [
      "Search reads names, handles and titles, never bodies. Start with @ to find people by their handle. Start with # to find tags and what carries them. You can put a word after a handle or a tag. The search then stays with what that person made, or with what carries that tag, and looks for the word in the titles.",
      "A post or comment joins your history once you have seen it whole on a list, a post also when you open its page. Comments read inside a post's thread do not.",
    ],
  },
  // The feed filter sheet's "?" — the feed's and Settings' What your feed shows
  // (copy-voice, *The filter*: the feed's seen sentence follows the seen tail,
  // jakob 2026-10-14; FeedSheet.md: "the feed filter's \"?\" says What you've
  // already seen waits below the Already seen line unless you ask for it back").
  // The Ranked / Newest explainer and the veil pointer stand here, not on the
  // sheet (moved whole, jakob 2026-11-12).
  theFeedFilter: {
    title: "How the filter works",
    paragraphs: [
      "What you let in, and in what order — the kinds combine freely, ranked or newest is one choice, and what you've already seen waits below the Already seen line unless you ask for it back. Nothing changes until you press Done, and nothing here is signed or shared. Ranked puts what's closest to you first — your view, no one else's. Newest ignores it and lists by time.",
      "It lasts until you change it, on this device only. Reset brings back your defaults, to change them go to settings. How sensitive content is veiled is set in Settings.",
    ],
  },
  // The search filter sheet's "?": the one filter text (copy-voice, *The
  // filter*) with its seen clause absent, since that clause is scoped
  // "— on the feed —" and search never looks at the seen list (seam 296;
  // seam 324 on 323-1). The Ranked / Newest explainer stands here, not on the
  // sheet; search has no Also show, so no veil pointer. The Reset sentence is
  // jakob's own, blessed 2026-10-02.
  theSearchFilter: {
    title: "How the filter works",
    paragraphs: [
      "What you let in, and in what order — the kinds combine freely, ranked or newest is one choice. Nothing changes until you press Done, and nothing here is signed or shared. Ranked puts what's closest to you first — your view, no one else's. Newest ignores it and lists by time.",
      "It lasts until you change it, on this device only. Reset brings back your defaults, to change them go to settings.",
    ],
  },
} as const satisfies Record<string, HelpTopic>;
