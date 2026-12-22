"use client";

// THE LEGAL PAIR'S PAGE (design/designs/canonical/screens/Terms.jsx,
// Privacy.jsx, `_shared.jsx` `LegalPageBody`; behavior/Terms.md, Privacy.md).
// A plain reading page: the back arrow and the title pinned, the text scrolling
// under them, no "?" and no bottom bar.
//
// THE TEXT IS THE SERVER'S. This client carries none of it, not even as a
// stand-in: until it is read the page is empty or says so, and a read that
// brings none says that.
//
// The back arrow follows the door, as About's does: `Back to settings` from
// Settings, a plain `Back` to the join form that opened the page, and to the
// root when it was opened cold.
//
// The boards draw neither the wait nor the failed read; both follow the house
// laws (design readme §4 *Loading*, copy-voice *Faults by code*, a whole
// surface's read), and wear no registered node.

import { useApolloClient } from "@apollo/client/react";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import type { LegalDocumentKind } from "@/__generated__/graphql";
import { fetchLegalText, type LegalText as Text } from "@/lib/api/legal-api";
import { joinLayerOf } from "@/lib/onboarding/join-origin";
import { Button } from "@/lib/ui/button";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { PageHeader } from "@/lib/ui/page-header";
import { TransportError } from "@/lib/ui/transport-error";
import { useSlowAnswer } from "@/lib/ui2/waiting-commit";

import { LegalText } from "./legal-text";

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
  | { readonly status: "ready"; readonly text: Text };

export function LegalView({ page }: { page: keyof typeof PAGES }) {
  const { kind, title, fault, node } = PAGES[page];
  const client = useApolloClient();
  const params = useSearchParams();
  const fromSettings = params.get("from") === "settings";
  const joinForm = joinLayerOf({
    from: params.get("from"),
    invite: params.get("invite"),
    door: params.get("door"),
  });

  const [read, setRead] = useState<Read>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const slow = useSlowAnswer(read.status === "loading");

  useEffect(() => {
    let live = true;
    void fetchLegalText(client, kind).then((outcome) => {
      if (!live) return;
      setRead(outcome.kind === "success" ? { status: "ready", text: outcome.value } : { status: "failed" });
    });
    return () => {
      live = false;
    };
  }, [client, kind, attempt]);

  return (
    <main className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col">
      <div className="sticky top-0 z-10 bg-surface">
        <PageHeader
          title={title}
          backHref={fromSettings ? "/settings" : (joinForm ?? "/")}
          backLabel={fromSettings ? "Back to settings" : "Back"}
          node={part(node, "header")}
        />
      </div>
      {read.status === "loading" && slow && (
        <p role="status" className="m-0 px-6 pt-2 text-body-medium text-on-surface-variant">
          Loading…
        </p>
      )}
      {read.status === "failed" && (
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
      )}
      {read.status === "ready" && (
        <div
          lang={read.text.language}
          className="cg-selectable flex flex-col gap-2 break-words px-6 pb-8 pt-2 text-body-medium text-on-surface-variant"
          {...testAttributes(part(node, "text"))}
        >
          <LegalText body={read.text.body} />
        </div>
      )}
    </main>
  );
}
