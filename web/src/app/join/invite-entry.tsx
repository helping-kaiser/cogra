"use client";

// THE INVITE DOOR (design/designs/canonical/screens/InviteEntry.jsx,
// InviteEntryError.jsx, JoinInvalid.jsx; their behavior sidecars): paste an
// invite (auth.md "Link URLs") to start an application — reached from the
// landing, from the sign-in screen's "New here?" row and by the bare /join
// address. The link is checked here, under the entry head, and only one that
// checks out opens the join form.
//
// ONE DOOR, TWO HEADINGS. A link read and refused as unusable stands the same
// field and the same ways out under JoinInvalid's heading and paragraph, so a
// different link can be pasted right there.
//
// The local format line answers on the press and, once it stands, re-checks
// as the text changes — it goes the moment the text reads as a link
// (InviteEntryError.md). The word token never reaches the screen.
//
// BACK LEADS TO THE LANDING, always a link. Only the door standing over a
// signed-in account closes onto where the app stood instead (InviteEntry.md:45),
// as the join form does.

import { useApolloClient } from "@apollo/client/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { checkInviteLink } from "@/lib/api/onboarding-api";
import { useLeftScreen } from "@/lib/legal/left-screen";
import { extractInviteId } from "@/lib/onboarding/invite-input";
import { joinHref } from "@/lib/onboarding/join-origin";
import { useAuthPhase } from "@/lib/session/provider";
import { part, type DataNode } from "@/lib/ui/data-node";
import { answeredFaultLine } from "@/lib/ui/error-messages";
import { useReturnBeneath } from "@/lib/ui/link-return";
import { FormTextField } from "@/lib/ui2/form-fields";
import { LegalDoors } from "@/lib/ui2/legal-doors";
import { LinkRow, LinkStack } from "@/lib/ui2/link-stack";
import { NO_ANSWER, TaskPage } from "@/lib/ui2/task-page";
import { useSlowAnswer, WaitingCommit } from "@/lib/ui2/waiting-commit";

/** The entry step's registered prefix — InviteEntry, InviteEntryError, JoinInvalid (nodes.json `inviteEntry`, round 28). */
const INVITE_ENTRY: DataNode = { path: "inviteEntry" };

const NOT_A_LINK = "That doesn't look like an invite link.";

/** The door's name while its reader is on a legal page it opened (InviteEntry.md:51). */
export const INVITE_DOOR = "inviteEntry";

type LeftDoor = {
  readonly invalid: boolean;
  readonly input: string;
  readonly malformed: boolean;
  readonly failedLine: string | null;
};

export function InviteEntry({ invalid: opensInvalid = false }: { invalid?: boolean } = {}) {
  const client = useApolloClient();
  const router = useRouter();
  const phase = useAuthPhase();
  const toPlaceBeneath = useReturnBeneath({ kind: "door" });

  const { returned, leave } = useLeftScreen<LeftDoor>(INVITE_DOOR);
  const [invalid, setInvalid] = useState(returned?.invalid ?? opensInvalid);
  const [input, setInput] = useState(returned?.input ?? "");
  const [malformed, setMalformed] = useState(returned?.malformed ?? false);
  const [checking, setChecking] = useState(false);
  /** The line of a check that brought no verdict on the link. */
  const [failedLine, setFailedLine] = useState<string | null>(returned?.failedLine ?? null);
  // The ways out refuse a press from 200ms after Continue until the answer.
  const exitsHeld = useSlowAnswer(checking);

  // Before those 200ms the reader may leave, and the answer then opens nothing.
  const standing = useRef(false);
  useEffect(() => {
    standing.current = true;
    return () => {
      standing.current = false;
    };
  }, []);

  const onContinue = async (event: React.FormEvent) => {
    event.preventDefault();
    if (input === "" || checking) return;
    setFailedLine(null);
    const id = extractInviteId(input);
    setMalformed(id === null);
    if (id === null) return;
    setChecking(true);
    const outcome = await checkInviteLink(client, id);
    if (!standing.current) return;
    setChecking(false);
    if (outcome.kind === "failed") setFailedLine(answeredFaultLine(outcome.cause) ?? NO_ANSWER);
    else if (outcome.kind === "success" && outcome.value?.usable === true) router.push(joinHref(id, "door"));
    else setInvalid(true);
  };

  // JoinInvalid's arrow leads to the landing whoever reads it (JoinInvalid.md:17).
  const overSignedIn = phase === "signedIn" && !invalid;

  return (
    <TaskPage
      node={INVITE_ENTRY}
      entrance
      backHref={overSignedIn ? "/feed" : "/"}
      backLabel="Back"
      backHeld={exitsHeld}
      returnBeneath={overSignedIn ? toPlaceBeneath : undefined}
      title={invalid ? "This invite can't be used anymore" : "Enter your invite"}
      lead={
        invalid
          ? "It may have expired or already been used. Ask the person who invited you for a new link."
          : "CoGra is invite-only."
      }
    >
      <form onSubmit={onContinue} className="flex flex-col" noValidate>
        <div className="mt-8">
          <FormTextField
            label="Invite link"
            kind="url"
            enterKeyHint="go"
            value={input}
            onChange={(value) => {
              setInput(value);
              if (malformed) setMalformed(extractInviteId(value) === null);
            }}
            error={malformed ? NOT_A_LINK : null}
            node={part(INVITE_ENTRY, "link")}
          />
        </div>
        <div className="mt-6">
          <WaitingCommit
            label="Continue"
            busyLabel="Continuing…"
            reason="Waiting for your invite link"
            waiting={input === ""}
            busy={checking}
            fault={failedLine}
            node={part(INVITE_ENTRY, "commit")}
          />
        </div>
      </form>
      <LinkStack>
        <LinkRow href="/login" node={part(INVITE_ENTRY, "signInDoor")} held={exitsHeld}>
          Already have an account? Sign in
        </LinkRow>
        <LinkRow href="/feed" node={part(INVITE_ENTRY, "browse")} held={exitsHeld}>
          Just looking? Browse the feed →
        </LinkRow>
      </LinkStack>
      <LegalDoors
        node={part(INVITE_ENTRY, "legal")}
        held={exitsHeld}
        onLeave={() => leave({ invalid, input, malformed, failedLine })}
      />
    </TaskPage>
  );
}
