"use client";

// THE IMPRINT UNDER ITS HEADER (design/designs/canonical/screens/Imprint.jsx;
// behavior/Imprint.md): one text for every reader, the German first and the
// English after it. So there is no language line, no Contents row and nothing to
// accept. An answer with no text in it is a read the server answered without
// bringing one, and says so.

import { useApolloClient } from "@apollo/client/react";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { fetchImprint, type ImprintReading } from "@/lib/api/legal-api";
import { answerLost } from "@/lib/api/outcome";
import { CLIENT_LANGUAGE } from "@/lib/legal/language";
import { entryOnScreen, keepReadingPlace, readingPlaceAt } from "@/lib/legal/reading-place";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { NOT_THROUGH_LINE } from "@/lib/ui/error-messages";
import { scrollHostTo, scrollOffsetOf, useScrollHost } from "@/lib/ui/scroll-host";
import { useSlowAnswer } from "@/lib/ui2/waiting-commit";

import { jumpToSection, LegalFault, LegalLoading } from "./legal-read";
import { LegalHalves } from "./legal-text";

type Read =
  | { readonly status: "loading" }
  | { readonly status: "failed"; readonly line: string; readonly retrying: boolean }
  | { readonly status: "ready"; readonly reading: ImprintReading };

export function ImprintBody({
  fault,
  node,
  search,
  band,
}: {
  fault: string;
  node: DataNode;
  search: string;
  /** The pinned header the text scrolls under. */
  band: RefObject<HTMLDivElement | null>;
}) {
  const client = useApolloClient();
  const scroller = useScrollHost();
  const [read, setRead] = useState<Read>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  // A press of Retry leaves the fault standing until its read is late too.
  const slow = useSlowAnswer(read.status === "loading" || (read.status === "failed" && read.retrying));

  useEffect(() => {
    let live = true;
    void fetchImprint(client).then((outcome) => {
      if (!live) return;
      setRead(
        outcome.kind === "success"
          ? { status: "ready", reading: outcome.value }
          : { status: "failed", line: answerLost(outcome) ? fault : NOT_THROUGH_LINE, retrying: false },
      );
    });
    return () => {
      live = false;
    };
  }, [client, attempt, fault]);

  // The reader's place, kept as the text goes and taken once as it comes.
  const arrived = useRef(false);
  const version = read.status === "ready" ? read.reading.version : null;
  useLayoutEffect(() => {
    if (version === null) return;
    const entry = entryOnScreen();
    const place = arrived.current ? null : readingPlaceAt(entry, version);
    arrived.current = true;
    if (place !== null) scrollHostTo(scroller, place.offset);
    return () =>
      keepReadingPlace(entry, {
        version,
        language: CLIENT_LANGUAGE,
        contentsOpen: false,
        offset: scrollOffsetOf(scroller),
      });
  }, [scroller, version]);

  if (read.status === "loading") return slow && <LegalLoading node={node} />;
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

  const text = part(node, "text");
  return (
    <div
      className="cg-selectable flex flex-col gap-6 px-6 pb-8 pt-2 text-body-medium text-on-surface-variant [overflow-wrap:anywhere]"
      {...testAttributes(text)}
    >
      <LegalHalves
        halves={read.reading.halves}
        page="imprint"
        node={text}
        search={search}
        onJump={(id) => jumpToSection(id, scroller, band)}
      />
    </div>
  );
}
