"use client";

// THE LEGAL PAIR'S PAGE (design/designs/canonical/screens/Terms.jsx,
// TermsAccept.jsx, Privacy.jsx, `_shared.jsx` `LegalPageBody`; behavior/Terms.md,
// TermsAccept.md, Privacy.md). A plain reading page: the back arrow and the
// title pinned, the text scrolling under them, no "?" and no bottom bar.
//
// THE TEXT IS THE SERVER'S. This client carries none of it, not even as a
// stand-in: until it is read the page is empty or says so, and a read that
// brings none says that.
//
// ONE READER MEETS ANOTHER TEXT: the account a Terms version is waiting for
// reads that version, with `Accept` at its end, whichever door opened the page.
// Everyone else reads the version in force.
//
// The back arrow follows the door, as About's does: `Back to settings` from
// Settings, a plain `Back` to the join form that opened the page, and to the
// root when it was opened cold. An acceptance returns to the same place.
//
// The boards draw neither the wait nor the failed read; both follow the house
// laws (design readme §4 *Loading*, copy-voice *Faults by code*, a whole
// surface's read), and wear no registered node.
//
// A NEWER VERSION IS READ FROM ITS BEGINNING (jakob 2026-12-22): when another
// version than the one that stood comes to wait, the page goes to its top,
// once. Every other read keeps the reader's place.

import { useApolloClient } from "@apollo/client/react";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import type { LegalDocumentKind } from "@/__generated__/graphql";
import { fetchLegalText, fetchTermsForAccount, type LegalReading } from "@/lib/api/legal-api";
import { joinLayerOf } from "@/lib/onboarding/join-origin";
import { useActiveAccountId, useAuthPhase } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { Button } from "@/lib/ui/button";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { PageHeader } from "@/lib/ui/page-header";
import { scrollHostTo, useScrollHost } from "@/lib/ui/scroll-host";
import { TransportError } from "@/lib/ui/transport-error";
import { useSlowAnswer } from "@/lib/ui2/waiting-commit";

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
} as const satisfies Record<string, LegalPage>;

type Read =
  | { readonly status: "loading" }
  | { readonly status: "failed" }
  | { readonly status: "ready"; readonly reading: LegalReading };

export function LegalView({ page }: { page: keyof typeof PAGES }) {
  const { title, node } = PAGES[page];
  const params = useSearchParams();
  const phase = useAuthPhase();
  const account = useActiveAccountId();
  const fromSettings = params.get("from") === "settings";
  const joinForm = joinLayerOf({
    from: params.get("from"),
    invite: params.get("invite"),
    door: params.get("door"),
  });
  const backHref = fromSettings ? "/settings" : (joinForm ?? "/");

  return (
    <main className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col">
      <div className="sticky top-0 z-10 bg-surface">
        <PageHeader
          title={title}
          backHref={backHref}
          backLabel={fromSettings ? "Back to settings" : "Back"}
          node={part(node, "header")}
        />
      </div>
      {/* What waits is one account's, so another reader starts from nothing.
          The Privacy Policy reads the same for everyone. */}
      <LegalBody key={page === "terms" ? `${phase} ${account}` : page} page={page} returnTo={backHref} />
    </main>
  );
}

function LegalBody({ page, returnTo }: { page: keyof typeof PAGES; returnTo: string }) {
  const { kind, fault, node } = PAGES[page];
  const client = useApolloClient();
  const guard = useAuthGuard();
  const phase = useAuthPhase();
  // Whose Terms these are is not known before the session is.
  const readerKnown = kind !== "TERMS" || phase !== "resolving";
  const asAccount = kind === "TERMS" && phase === "signedIn";

  const [read, setRead] = useState<Read>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const slow = useSlowAnswer(read.status === "loading");

  // Before the paint, so the newer text is never seen at the older one's offset.
  // An effect of this body and not of the press: the answer to a press can
  // arrive after the reader left, when the scroller belongs to another page.
  const scroller = useScrollHost();
  const waiting = read.status === "ready" ? read.reading.toAccept : null;
  const stood = useRef(waiting);
  useLayoutEffect(() => {
    if (stood.current !== null && waiting !== null && waiting !== stood.current) scrollHostTo(scroller, 0);
    stood.current = waiting;
  }, [scroller, waiting]);

  const load = useCallback(
    () => (asAccount ? guard.run(() => fetchTermsForAccount(client)) : fetchLegalText(client, kind)),
    [asAccount, client, guard, kind],
  );

  useEffect(() => {
    if (!readerKnown) return;
    let live = true;
    void load().then((outcome) => {
      if (!live) return;
      setRead(outcome.kind === "success" ? { status: "ready", reading: outcome.value } : { status: "failed" });
    });
    return () => {
      live = false;
    };
  }, [readerKnown, load, attempt]);

  if (read.status === "loading") {
    return (
      slow && (
        <p role="status" className="m-0 px-6 pt-2 text-body-medium text-on-surface-variant">
          Loading…
        </p>
      )
    );
  }
  if (read.status === "failed") {
    return (
      <div className="flex flex-col items-start gap-3 px-6 pt-2">
        <TransportError testId="legal-error" message={fault} />
        <Button
          testId="legal-retry"
          variant="outline"
          size="sm"
          onClick={() => {
            setRead({ status: "loading" });
            setAttempt(attempt + 1);
          }}
        >
          Retry
        </Button>
      </div>
    );
  }
  const { reading } = read;
  return (
    <div
      lang={reading.language}
      className="cg-selectable flex flex-col gap-2 break-words px-6 pb-8 pt-2 text-body-medium text-on-surface-variant"
      {...testAttributes(part(node, "text"))}
    >
      <LegalText body={reading.body} />
      {reading.toAccept !== null && (
        <TermsConsent
          version={reading.toAccept}
          returnTo={returnTo}
          reread={load}
          onNewer={(newer) => setRead({ status: "ready", reading: newer })}
          node={part(node, "text")}
        />
      )}
    </div>
  );
}
