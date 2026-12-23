"use client";

// ABOUT COGRA (design/designs/canonical/screens/About.jsx; behavior/About.md).
// Nine topics as rows, every one closed on open; a topic's whole row is its
// control, says whether it is open, and unfolds its answer under itself
// without touching the others. The header stays pinned, with no "?" and no
// bottom bar. The words are the board's, verbatim.
//
// The back arrow follows the door: `Back to settings` from Settings, a plain
// `Back` from the join form's "?" and from the landing (`?from=settings` and
// `?from=join` name the first two; with no origin the arrow leads to the
// root, which is the landing for a signed-out reader). A signed-out reader's
// page ends with the three legal doors (About.md:31).

import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { useLeftScreen } from "@/lib/legal/left-screen";
import { extractInviteId } from "@/lib/onboarding/invite-input";
import { joinHref } from "@/lib/onboarding/join-origin";
import { instance, part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { Icon } from "@/lib/ui/icons";
import { PageHeader } from "@/lib/ui/page-header";
import { GuestLegalDoors } from "@/lib/ui2/legal-doors";

const NODE: DataNode = { path: "about" };

/** The topics in the drawn order, each answer's paragraphs verbatim. */
export const TOPICS: readonly { title: string; answer: readonly string[] }[] = [
  {
    title: "What this is",
    answer: [
      "CoGra is a place to read and write in public, where what reaches you is decided by the people and the things you have pointed at — never by a system guessing what will keep you here.",
    ],
  },
  {
    title: "Your feed is your own steps",
    answer: [
      "Posts arrive along the connections you made, one step at a time. Nothing is put in front of you because it performs well, and there is no feed you did not shape.",
      "You can change what a feed shows whenever you like, and you can open any post's score to see exactly which steps carried it to you.",
    ],
  },
  {
    title: "Everything here is public",
    answer: [
      "Your profile, posts, comments, opinions — and chats. Anything on CoGra can be read, and cited, by anyone, with or without an account.",
      "There is no private side to this. If something is not meant to be read by strangers, it is not meant for here.",
    ],
  },
  {
    title: "An opinion says two things",
    answer: [
      "Every opinion you give carries two: how far you are for or against the thing, and how much of it you want reaching you. The pad is where you place both at once.",
      "The face beside an opinion is a short reading of that pair, not a separate rating. You can turn the exact numbers on in settings.",
    ],
  },
  {
    title: "Nothing is lost",
    answer: [
      "Posts and comments are built in layers, and a layer is never taken away. An edit adds to the record instead of replacing it, so what you are reading carries its own history.",
      "When something does have to go — the law, or the author's own choice — the words are removed and a mark stays where they were. Nothing disappears quietly.",
    ],
  },
  {
    title: "Money follows the reach you made",
    answer: [
      "Money is planned here. Right now nothing is paid, and nobody gets paid.",
      "Advertising will be pull, not push: a campaign will offer to pay for reach, and where that money lands will be decided the same way a feed is — by the graph, not by the bid. Nobody will buy their way into what you see.",
      "Every figure will open onto what produced it, down to the record that paid it.",
    ],
  },
  {
    title: "Getting in, and being let in",
    answer: [
      "CoGra is invite-only. Somebody already here vouches for you, and until they have, you are an applicant: you can read everything, and you can post and give opinions once you're in.",
      "If your application is closed, your account stays — anyone can still vouch you in.",
      "That is not a waiting period for its own sake. The first link to you is a real one, given by a person who stands behind it — which is the thing that keeps this place small enough to be honest.",
    ],
  },
  {
    title: "Your key is yours",
    answer: [
      "Everything you publish is signed by a key only you hold. We cannot sign for you, and we cannot recover it for you — your recovery code is the only way back.",
    ],
  },
  {
    title: "This page grows",
    answer: [
      "CoGra is being built, and this page describes the product rather than the build. Some of what is written here is already in your hands; some of it is on its way.",
    ],
  },
];

/** The registry's topic key: the title lowercased, each run of other characters one `-`. */
export function topicKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function AboutView() {
  const params = useSearchParams();
  const fromSettings = params.get("from") === "settings";
  // The join form's "?" names its link, so Back returns to that form with
  // its fields as they were (Join.md); only an id that reads as one is used.
  const joinLink = params.get("from") === "join" ? extractInviteId(params.get("invite") ?? "") : null;
  const backHref = fromSettings
    ? "/settings"
    : joinLink !== null
      ? joinHref(joinLink, params.get("door") === "1" ? "door" : "arrival")
      : "/";
  // Back from a legal page finds the topics as they were (About.md:33).
  const { returned, leave } = useLeftScreen<ReadonlySet<string>>("about");
  const [open, setOpen] = useState<ReadonlySet<string>>(returned ?? new Set());

  const toggle = (key: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col">
      <div className="sticky top-0 z-10 bg-surface">
        <PageHeader
          title="About CoGra"
          backHref={backHref}
          backLabel={fromSettings ? "Back to settings" : "Back"}
          node={part(NODE, "header")}
        />
      </div>
      <div className="flex flex-1 flex-col px-6 pb-8 pt-2">
        {TOPICS.map((topic) => {
          const key = topicKey(topic.title);
          const node = instance(NODE, "topic", key);
          const isOpen = open.has(key);
          return (
            <section key={key} className="flex flex-col" {...testAttributes(node)}>
              <h2 className="m-0">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggle(key)}
                  className="cg-state cg-focus flex min-h-12 w-full cursor-pointer items-center gap-3 border-0 bg-transparent py-2 text-left font-sans text-title-small text-on-surface"
                  {...testAttributes(part(node, "row"))}
                >
                  <span className="min-w-0 flex-1" {...testAttributes(part(node, "row.title"))}>
                    {topic.title}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`inline-flex flex-none text-on-surface-variant ${isOpen ? "rotate-180" : ""}`}
                    {...testAttributes(part(node, "row.chevron"))}
                  >
                    <Icon name="expand_more" size={20} />
                  </span>
                </button>
              </h2>
              {isOpen && (
                <div className="cg-selectable flex flex-col gap-2 pb-4" {...testAttributes(part(node, "answer"))}>
                  {topic.answer.map((line) => (
                    <p key={line} className="m-0 text-body-medium text-on-surface-variant">
                      {line}
                    </p>
                  ))}
                </div>
              )}
              <div aria-hidden="true" className="h-px bg-outline-variant" />
            </section>
          );
        })}
        <GuestLegalDoors node={part(NODE, "legal")} onLeave={() => leave(open)} />
      </div>
    </main>
  );
}
