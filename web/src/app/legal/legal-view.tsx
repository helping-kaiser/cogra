"use client";

// THE LEGAL PAGES (design/designs/canonical/screens/Terms.jsx, TermsAccept.jsx,
// Privacy.jsx, Imprint.jsx, `_shared.jsx` `LegalPageBody`; behavior/Terms.md,
// TermsAccept.md, Privacy.md, Imprint.md). A plain reading page: the back arrow and the
// title pinned, the text scrolling under them, no "?" and no bottom bar.
//
// THE TEXT IS THE SERVER'S. This client carries none of it, not even as a
// stand-in: until it is read the page is empty or says so, and a read that
// brings none says that.
//
// ONE READER MEETS ANOTHER TEXT: the account a Terms version is waiting for
// reads that version, with `Accept` at its end, whichever door opened the page
// but the join form's (jakob 2026-12-23, M1), for the whole trip that began
// there (Terms.md:83). Everyone else reads the version in force.
//
// The back arrow follows the door, as About's does: `Back to settings` from
// Settings, a plain `Back` to the join form, to another legal page or to the
// signed-out screen whose foot line opened it, and to the root when it was
// opened cold. An acceptance returns to the same place.
//
// SIGNED OUT, THE LINE OF THREE DOORS CLOSES THE PAGE, under the text, the wait
// or the fault alike; the page's own door takes it to its top.
//
// A NEWER VERSION IS READ FROM ITS BEGINNING (jakob 2026-12-22): when another
// version than the one that stood comes to wait, the page goes to its top,
// once, and the title takes the focus, so a screen reader hears where it is
// (M18). Every other read keeps the reader's place.
//
// A JUMP IS A MOVE OF THE PAGE, never a step in the browser's history: the
// system's Back leaves the page as the arrow does (M5).

import { useApolloClient } from "@apollo/client/react";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import type { LegalDocumentKind } from "@/__generated__/graphql";
import { fetchLegalText, fetchTermsForAccount, type LegalReading } from "@/lib/api/legal-api";
import { answerLost } from "@/lib/api/outcome";
import { CLIENT_LANGUAGE, type LegalLanguage } from "@/lib/legal/language";
import { joinTripOf, legalHref, openerOf, returnToOpener, returnToPlace } from "@/lib/legal/pages";
import { entryOnScreen, keepReadingPlace, readingPlaceAt } from "@/lib/legal/reading-place";
import { joinLayerOf } from "@/lib/onboarding/join-origin";
import { useActiveAccountId, useAuthPhase } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { NOT_THROUGH_LINE } from "@/lib/ui/error-messages";
import { PageHeader } from "@/lib/ui/page-header";
import { scrollHostTo, scrollOffsetOf, useScrollHost } from "@/lib/ui/scroll-host";
import { GuestLegalDoors } from "@/lib/ui2/legal-doors";
import { useSlowAnswer } from "@/lib/ui2/waiting-commit";

import { ImprintBody } from "./imprint-body";
import { jumpToSection, LegalFault, LegalLoading } from "./legal-read";
import { LegalText } from "./legal-text";
import { TermsConsent } from "./terms-consent";

type LegalPage = {
  readonly kind: LegalDocumentKind;
  /** The document's own title; the doors that lead here keep their words. */
  readonly title: string;
  readonly fault: string;
  readonly node: DataNode;
};

const PAGES = {
  terms: {
    kind: "TERMS",
    title: "CoGra Terms",
    fault: "Can't reach the server — the Terms can't load right now.",
    node: { path: "terms" },
  },
  privacy: {
    kind: "PRIVACY_POLICY",
    title: "Privacy Policy",
    fault: "Can't reach the server — the Privacy Policy can't load right now.",
    node: { path: "privacy" },
  },
  imprint: {
    kind: "IMPRINT",
    title: "Impressum",
    fault: "Can't reach the server — the Imprint can't load right now.",
    node: { path: "imprint" },
  },
} as const satisfies Record<string, LegalPage>;

type Read =
  | { readonly status: "loading" }
  | { readonly status: "failed"; readonly line: string; readonly retrying: boolean }
  | { readonly status: "ready"; readonly reading: LegalReading };

/** The app's own words beside a text, by the text's language (copy-voice *What stands on a legal page beside its text*). */
const WORDS = {
  en: { contents: "Contents", other: "de", otherName: "Deutsch" },
  de: { contents: "Inhalt", other: "en", otherName: "English" },
} as const satisfies Record<LegalLanguage, { contents: string; other: LegalLanguage; otherName: string }>;

export function LegalView({ page }: { page: keyof typeof PAGES }) {
  const { title, fault, node } = PAGES[page];
  const params = useSearchParams();
  const phase = useAuthPhase();
  const account = useActiveAccountId();
  const fromSettings = params.get("from") === "settings";
  const joinForm = joinLayerOf({
    from: params.get("from"),
    invite: params.get("invite"),
    door: params.get("door"),
  });
  const opener = openerOf(params);
  const backHref = fromSettings ? "/settings" : (joinForm ?? opener?.href ?? "/");
  // The form accepts the version in force, so its door shows that one to
  // everybody, an account signed in behind it included.
  const forAccount = page === "terms" && joinTripOf(params) === null;
  const band = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  // Settings and the join form are named by the address and opened by it. A
  // foot line's screen is not named: the browser says what is beneath.
  const placed = fromSettings || joinForm !== null;
  const returnBeneath =
    opener !== null ? () => returnToOpener(opener.page) : placed ? undefined : () => returnToPlace(page);
  const search = params.toString();

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col">
      <div ref={band} className="sticky top-0 z-10 bg-surface">
        <PageHeader
          title={title}
          titleRef={titleRef}
          titleFocusable
          backHref={backHref}
          backLabel={fromSettings ? "Back to settings" : "Back"}
          returnBeneath={returnBeneath}
          node={part(node, "header")}
        />
      </div>
      {/* What waits is one account's, so another reader starts from nothing.
          Any other text reads the same for everyone. */}
      {page === "imprint" ? (
        <ImprintBody fault={fault} node={node} search={search} band={band} />
      ) : (
        <LegalBody
          key={forAccount ? `${phase} ${account}` : page}
          page={page}
          forAccount={forAccount}
          search={search}
          returnTo={backHref}
          returnBeneath={returnBeneath}
          band={band}
          title={titleRef}
        />
      )}
      <GuestLegalDoors
        node={part(node, "legal")}
        padding="px-6 pb-8"
        here={page}
        hrefOf={(door) => legalHref(door, page, search)}
      />
    </main>
  );
}

function LegalBody({
  page,
  forAccount,
  search,
  returnTo,
  returnBeneath,
  band,
  title,
}: {
  page: "terms" | "privacy";
  /** Whether a version waiting for the signed-in account takes the place of the one in force. */
  forAccount: boolean;
  search: string;
  returnTo: string;
  returnBeneath: (() => boolean) | undefined;
  /** The pinned header the text scrolls under. */
  band: RefObject<HTMLDivElement | null>;
  title: RefObject<HTMLHeadingElement | null>;
}) {
  const { kind, fault, node } = PAGES[page];
  const client = useApolloClient();
  const guard = useAuthGuard();
  const phase = useAuthPhase();
  // Whose Terms these are is not known before the session is.
  const readerKnown = !forAccount || phase !== "resolving";
  const asAccount = forAccount && phase === "signedIn";

  const [read, setRead] = useState<Read>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [language, setLanguage] = useState<LegalLanguage>(CLIENT_LANGUAGE);
  const [contentsOpen, setContentsOpen] = useState(false);
  // A press of Retry leaves the fault standing until its read is late too.
  const slow = useSlowAnswer(read.status === "loading" || (read.status === "failed" && read.retrying));

  // Before the paint, so the newer text is never seen at the older one's offset.
  // An effect of this body and not of the press: the answer to a press can
  // arrive after the reader left, when the scroller belongs to another page.
  const scroller = useScrollHost();
  const waiting = read.status === "ready" ? read.reading.toAccept : null;
  const stood = useRef(waiting);
  useLayoutEffect(() => {
    if (stood.current !== null && waiting !== null && waiting !== stood.current) {
      scrollHostTo(scroller, 0);
      title.current?.focus({ preventScroll: true });
    }
    stood.current = waiting;
  }, [scroller, title, waiting]);

  // The place a return stands the reader at, taken when the text comes and
  // reached before its first paint.
  const returningTo = useRef<number | null>(null);
  const version = read.status === "ready" ? read.reading.version : null;
  useLayoutEffect(() => {
    if (version === null) return;
    if (returningTo.current !== null) scrollHostTo(scroller, returningTo.current);
    returningTo.current = null;
    // Kept on the way out, in the commit that takes the text away, while the
    // scroller still stands where the reader left it.
    const entry = entryOnScreen();
    return () => keepReadingPlace(entry, { version, language, contentsOpen, offset: scrollOffsetOf(scroller) });
  }, [scroller, version, language, contentsOpen]);

  const load = useCallback(
    () => (asAccount ? guard.run(() => fetchTermsForAccount(client)) : fetchLegalText(client, kind)),
    [asAccount, client, guard, kind],
  );

  useEffect(() => {
    if (!readerKnown) return;
    let live = true;
    void load().then((outcome) => {
      if (!live) return;
      if (outcome.kind !== "success") {
        setRead({ status: "failed", line: answerLost(outcome) ? fault : NOT_THROUGH_LINE, retrying: false });
        return;
      }
      const left = readingPlaceAt(entryOnScreen(), outcome.value.version);
      if (left !== null) {
        returningTo.current = left.offset;
        setLanguage(left.language);
        setContentsOpen(left.contentsOpen);
      }
      setRead({ status: "ready", reading: outcome.value });
    });
    return () => {
      live = false;
    };
  }, [readerKnown, load, attempt, fault]);

  if (read.status === "loading") {
    return slow && <LegalLoading node={node} />;
  }
  if (read.status === "failed") {
    if (read.retrying && slow) return <LegalLoading node={node} />;
    return (
      <LegalFault
        line={read.line}
        node={node}
        onRetry={() => {
          if (read.retrying) return;
          setRead({ ...read, retrying: true });
          setAttempt(attempt + 1);
        }}
      />
    );
  }

  const { reading } = read;
  const shown = reading.texts[language] ?? reading.texts.en;
  const words = WORDS[shown === reading.texts.de ? "de" : "en"];
  const text = part(node, "text");

  return (
    <div
      lang={shown.language}
      className="cg-selectable flex flex-col px-6 pb-8 pt-2 text-body-medium text-on-surface-variant [overflow-wrap:anywhere]"
      {...testAttributes(text)}
    >
      {/* A version published in one language has no other to bring. */}
      {reading.texts[words.other] !== null && (
        <button
          type="button"
          lang={words.other}
          onClick={() => setLanguage(words.other)}
          className="cg-state cg-focus cg-hit mb-4 mt-2 cursor-pointer self-start border-0 bg-transparent p-0 font-sans text-body-medium text-on-surface-variant underline"
          {...testAttributes(part(text, "language"))}
        >
          {words.otherName}
        </button>
      )}
      <LegalText
        body={shown.body}
        page={page}
        node={text}
        contents={{ title: words.contents, open: contentsOpen, onToggle: () => setContentsOpen(!contentsOpen) }}
        search={search}
        onJump={(id) => jumpToSection(id, scroller, band)}
      />
      {reading.toAccept !== null && (
        <TermsConsent
          version={reading.toAccept}
          returnTo={returnTo}
          returnBeneath={returnBeneath}
          reread={load}
          onNewer={(newer) => setRead({ status: "ready", reading: newer })}
          node={text}
        />
      )}
    </div>
  );
}
