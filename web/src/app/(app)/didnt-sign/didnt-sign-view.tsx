"use client";

// THE `Didn't sign` PAGE (DidntSign.md; DidntSign.jsx; nodes.json
// `DidntSign`). Every signed act whose surface was closed while it signed,
// and that did not go through, stands here as one row, and nowhere else.
// Its only door is the feed head's card (DidntSign.md:73), so its back arrow
// returns to the feed (DidntSign.md:71).
//
// - THE TWIN OF `KeptPicksReview`: its header, its row's anatomy and its
//   spacing (DidntSign.jsx). A row is the staged row's shape: the mark of what
//   the act was about, its name, its kind and age, a state line when there is
//   something to say, and `Retry` in the trailing slot.
// - NEWEST FIRST, PER ACCOUNT (DidntSign.md:5; SignOutConfirm.md:41, :43):
//   the rows are the signed-in account's alone (`useDidntSignRows`), and
//   another account never presses the first account's Retry.
// - RETRY (DidntSign.md:33-39, :63; `retry.ts`): the same signing asked
//   again, or a fresh one only when nothing of the first try is alive on the
//   server. Past 200ms with no answer the row reads `Signing…` and its Retry
//   goes until it answers. Taken, the row leaves and the act's own landing
//   snackbar shows; not through again, `That didn't sign.` and Retry stands
//   again, never a snackbar. ONE RETRY AT A TIME: a press while one runs is
//   refused, on this page and, through a Web Lock, in another tab.
// - `Drop it` (DidntSign.md:67, :83-87; `drop.ts`): on a half-signed opinion's,
//   walk-back's or vouch's row alone, beside its Retry. It asks the reader
//   nothing and says nothing: the server withdraws the act and the row leaves,
//   or stands. Back signs nothing and drops nothing; the last row leaving
//   leaves `Nothing here yet.` (DidntSign.md:69).

import { useApolloClient } from "@apollo/client/react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { fetchStagedWrite, fetchViewerStagedWrites, withdrawActs } from "@/lib/api/writes-api";
import { canDrop, dropDidntSignRow, hearingApproval } from "@/lib/didnt-sign/drop";
import {
  exclusively,
  didntSignKindHooks,
  hasRetry,
  retryDidntSignRow,
  type RetryAnswer,
} from "@/lib/didnt-sign/retry";
import {
  KIND_WORDS,
  listDidntSignRows,
  removeDidntSignRow,
  updateDidntSignRow,
  useDidntSignRows,
  writeFateOf,
  type DidntSignMark,
  type DidntSignRow,
} from "@/lib/didnt-sign/rows";
import { bestEffort } from "@/lib/report-fault";
import { useActPress } from "@/lib/session/act-surface";
import { settledAs } from "@/lib/session/as-owner";
import { useActiveAccountId, useTokenStore } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { UPLOAD_LIMITED } from "@/lib/compose/wizard";
import { useWriteSigner } from "@/lib/signing/provider";
import type { WriteResult } from "@/lib/signing/write-signer";
import { carrySnackbar } from "@/lib/ui/carried-snackbar";
import { postRestFace, postRestHeard } from "@/lib/compose/post-rest";
import { useObjectUrl } from "@/lib/compose/previews";
import { instance, part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { EmptyState } from "@/lib/ui/empty-state";
import { NO_WORD_BACK_LINE } from "@/lib/ui/error-messages";
import { Icon } from "@/lib/ui/icons";
import { NodeMark } from "@/lib/ui/node-mark";
import { PageHeader } from "@/lib/ui/page-header";
import { DIDNT_SIGN_ROW, SIGNING_ROW } from "@/lib/ui/row-line";
import { ladderAge } from "@/lib/ui/timestamp";
import { InlineAction } from "@/lib/ui2/inline-action";
import { MonogramAvatar } from "@/lib/ui2/monogram-avatar";
import { useSlowAnswer } from "@/lib/ui2/waiting-commit";

const PAGE: DataNode = { path: "didntSign" };

export const DIDNT_SIGN_TITLE = "Didn't sign";
/** DidntSign.md:69. */
export const DIDNT_SIGN_EMPTY = "Nothing here yet.";
/** DidntSign.md:61, the act closed on after its approval got no word back. */
export const NO_WORD_BACK_ROW = NO_WORD_BACK_LINE;
/** DidntSign.md:53, the profile change whose picture the server refused. */
export const PICTURE_REFUSED_ROW = "One picture didn't upload.";
/** DidntSign.md:45, a post refused for a staged citation or tag after its seal was closed. */
export const CITATION_REFUSED_ROW = "A citation or tag was refused. Open it to see.";
/** DidntSign.md:55: the refused picture's row opens Edit profile. */
export const EDIT_PROFILE_ROUTE = "/profile/edit";
/** The page's one door is the feed head's card (DidntSign.md:73); Back returns there (:71). */
const BACK_HREF = "/feed";

/** `{Kind} · {age}` in the house's ladder (DidntSign.md:7; copy-voice *Ages*). */
export function kindLine(row: Pick<DidntSignRow, "kind" | "pressedAt">, now: number = Date.now()): string {
  const age = ladderAge(new Date(row.pressedAt).toISOString(), now);
  // The kept batch's second line reads its age alone (DidntSign.md:7, :13;
  // jakob 2026-12-11), its name saying what it is.
  return row.kind === "keptBatch" ? age : `${KIND_WORDS[row.kind]} · ${age}`;
}

type StateLine = { readonly tone: "quiet" | "failure"; readonly text: string };

/** `didntSign.unsigned.state`: present only when there is something to say. */
function stateLineOf(row: DidntSignRow, waiting: boolean): StateLine | null {
  if (waiting) return { tone: "quiet", text: SIGNING_ROW };
  switch (row.state) {
    case "failedAgain":
      return { tone: "failure", text: DIDNT_SIGN_ROW };
    case "noWordBack":
      return { tone: "failure", text: NO_WORD_BACK_ROW };
    case "pictureRefused":
      return { tone: "failure", text: PICTURE_REFUSED_ROW };
    case "citationRefused":
      return { tone: "failure", text: CITATION_REFUSED_ROW };
    // DidntSign.md:77: the upload hosts' short limit line, its Retry beside it.
    case "uploadLimited":
      return { tone: "failure", text: UPLOAD_LIMITED };
    default:
      return null;
  }
}

/** Where a tap on the row's body leads, or null when the body opens nothing (DidntSign.md:43-55). */
function doorOf(row: DidntSignRow): string | null {
  if (row.state === "pictureRefused") return EDIT_PROFILE_ROUTE;
  return didntSignKindHooks(row.kind)?.opens?.(row) ?? null;
}

function Mark({ mark, face, node }: { mark: DidntSignMark; face: Blob | null; node: DataNode }) {
  const own = useObjectUrl(face);
  switch (mark.kind) {
    case "cover":
      return <NodeMark kind="post" src={mark.url ?? own} node={part(node, "mark")} />;
    case "comment":
      return <NodeMark kind="comment" node={part(node, "mark")} />;
    case "person":
      return (
        <MonogramAvatar
          name={mark.handle.replace(/^@/, "")}
          src={mark.avatarUrl}
          size={32}
          tier="md"
          node={part(node, "mark")}
        />
      );
    case "keptBatch":
      // The kept batch's tile: the neutral face in a 32px tile on the card
      // tone (DidntSign.jsx `kind === "opinions"`).
      return (
        <span
          aria-hidden="true"
          {...testAttributes(part(node, "mark"))}
          className="grid size-8 flex-none place-items-center rounded-small bg-surface-container-high text-on-surface-variant"
        >
          <Icon name="sentiment_neutral" size={18} />
        </span>
      );
  }
}

function UnsignedRow({
  row,
  node,
  now,
  busy,
  onRetry,
  onDrop,
  onOpen,
}: {
  row: DidntSignRow;
  node: DataNode;
  now: number;
  /** This row's Retry is the one running: inert, never dimmed. */
  busy: boolean;
  /** Refused by the page while another row's Retry runs. */
  onRetry: () => void;
  /** Null where the row cannot be dropped; refused as Retry is while another row's runs. */
  onDrop: (() => void) | null;
  onOpen: (() => void) | null;
}) {
  const waiting = useSlowAnswer(busy);
  const state = stateLineOf(row, waiting);
  // A part-landed post's cover, off this device.
  const face = useMemo(() => postRestFace(row), [row]);
  const body: ReactNode = (
    <>
      <Mark mark={row.mark} face={face} node={node} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-body-medium" {...testAttributes(part(node, "name"))}>
          {row.name}
        </span>
        <span className="text-body-small text-on-surface-variant" {...testAttributes(part(node, "kind"))}>
          {kindLine(row, now)}
        </span>
        {state !== null && (
          <span
            role={state.tone === "quiet" ? "status" : "alert"}
            className={`text-body-small ${state.tone === "quiet" ? "text-on-surface-variant" : "text-error"}`}
            {...testAttributes(part(node, "state"))}
          >
            {state.text}
          </span>
        )}
      </span>
    </>
  );
  return (
    <div
      {...testAttributes(node)}
      className="box-border flex min-h-12 items-center gap-2 rounded-small bg-surface-container-highest px-3 py-2"
    >
      {onOpen !== null ? (
        // The row's body is the door, a button that adds no name of its own
        // (DidntSign.jsx: `StagedReference`'s pressable form).
        <button
          type="button"
          onClick={onOpen}
          className="cg-state cg-focus cg-hit flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-small border-0 bg-transparent p-0 text-left text-inherit [font:inherit]"
        >
          {body}
        </button>
      ) : (
        body
      )}
      {hasRetry(row) && !waiting && (
        // The trailing slot holds the word on the row's centre line; the
        // small inline word otherwise aligns itself to the top.
        <span className="flex flex-none items-center gap-2">
          {onDrop !== null && !busy && (
            <InlineAction size="sm" onClick={onDrop} node={part(node, "drop")}>
              Drop it
            </InlineAction>
          )}
          <InlineAction size="sm" busy={busy} onClick={onRetry} node={part(node, "retry")}>
            Retry
          </InlineAction>
        </span>
      )}
    </div>
  );
}

export function DidntSignView() {
  const router = useRouter();
  const client = useApolloClient();
  const guard = useAuthGuard();
  const signer = useWriteSigner();
  const store = useTokenStore();
  const account = useActiveAccountId();
  const press = useActPress();
  const rows = useDidntSignRows(account);
  /** The row whose Retry runs, under the account that pressed it. */
  const [running, setRunning] = useState<{ account: string; id: string } | null>(null);
  /** Set at the press itself, so a second press in the same frame is refused too. */
  const runningRef = useRef(false);
  /** The moment the page opened: every row's age is read against it. */
  const [now] = useState(() => Date.now());

  // The page can close while a Retry runs: its answer still writes the row,
  // and only a mounted page sets its own state.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const onRetry = async (row: DidntSignRow) => {
    if (account === null || runningRef.current) return;
    runningRef.current = true;
    const pressedAs = account;
    setRunning({ account: pressedAs, id: row.id });
    try {
      // Another tab runs this row's Retry, or the row is gone: nothing here to
      // write. What this one ends with is written before the lock goes: the
      // next tab to take it reads this answer, and none is written over its own.
      await exclusively(row.id, async () => {
        // The row as custody holds it NOW, under the lock: another tab may
        // have taken it, or staged a fresh signing that this Retry must ask
        // again rather than sign afresh beside.
        const current = (await listDidntSignRows(pressedAs)).find((stored) => stored.id === row.id);
        if (current === undefined) return;
        // A newer act of its kind took its place (the profile change, jakob
        // 2026-12-15): nothing is signed, and the row leaves.
        if (didntSignKindHooks(current.kind)?.superseded?.(pressedAs, current) === true) {
          await removeDidntSignRow(pressedAs, current.id);
          return;
        }
        // The act's own wait where it lands, for as long as this Retry signs.
        const release = didntSignKindHooks(current.kind)?.signing?.(current, pressedAs);
        // The kept batch's picks stay with its writes when they are restaged:
        // its landing reads them (`kept-batch.ts`).
        const kept = current.retry.kind === "kept" ? current.retry.payload : undefined;
        const hearing = hearingApproval(current, pressedAs, signer);
        // The writes' own answers: which tag or citation a refusal is about.
        const sign = hearing.signer.signAgain?.bind(hearing.signer);
        let heard: readonly WriteResult[] = [];
        let answer: RetryAnswer;
        try {
          answer = await retryDidntSignRow(current, {
            account: pressedAs,
            signer:
              sign === undefined
                ? hearing.signer
                : {
                    signAgain: async (ids, expected) => {
                      heard = [];
                      const results = await sign(ids, expected);
                      heard = results;
                      return results;
                    },
                  },
            // The row's account's, from here to its last word (auth.md
            // "Multi-account device custody"): nothing is signed as another
            // one, and nothing another one is answered is read as the row's.
            asker: {
              settled: async () => (await settledAs(guard, pressedAs, store)) !== "gone",
              stands: () => store.activeAccountId() === pressedAs,
            },
            pending: () => guard.run(() => fetchViewerStagedWrites(client, pressedAs)),
            restage: (writeIds, expectation) =>
              updateDidntSignRow(pressedAs, row.id, {
                retry: { kind: "staged", writeIds, expectation, ...(kept === undefined ? {} : { payload: kept }) },
              }),
            fate: async (id) => writeFateOf(await guard.run(() => fetchStagedWrite(client, id, pressedAs))),
          });
        } finally {
          release?.();
        }
        if (answer === "taken") {
          await removeDidntSignRow(pressedAs, row.id);
          const hooks = didntSignKindHooks(row.kind);
          hooks?.landed?.(row, pressedAs);
          // The act's own landing snackbar, never one of the page's own
          // (DidntSign.md:37): a kind with none registered shows none.
          if (hooks !== undefined) carrySnackbar(typeof hooks.snackbar === "function" ? hooks.snackbar(row) : hooks.snackbar);
        } else if (answer === "withdrawn") {
          // Dropped already, here or in another tab: it goes, and nothing says so (DidntSign.md:87).
          await removeDidntSignRow(pressedAs, row.id);
        } else if (answer === "failedAgain") {
          // Refused for a staged tag or citation, a post's row says so, keeps
          // which, and leads to its seal (DidntSign.md:45, :47).
          await updateDidntSignRow(pressedAs, row.id, {
            state: "failedAgain",
            ...postRestHeard(current, heard, false),
            approvalNeverLeft: hearing.neverLeft(),
          });
        } else if (answer === "noWordBack") {
          // The approval went out again and got no word back: the row stays
          // with :57's sentence and its Retry, never :39's (seam 671).
          await updateDidntSignRow(pressedAs, row.id, { state: "noWordBack", ...postRestHeard(current, heard, true) });
        }
        // `waiting`: its first try is alive and could not be continued; nothing
        // was signed, and the row stands as it was, with no failure line.
      });
    } finally {
      runningRef.current = false;
      if (mounted.current) setRunning(null);
    }
  };

  // One act at a time, a Retry or a drop. A drop shows no wait of its own: the
  // row leaves, or stands as it was or as it was found to be.
  const onDrop = async (row: DidntSignRow) => {
    if (runningRef.current) return;
    const pressed = press();
    const by = pressed?.by ?? null;
    if (pressed === null || by === null) return;
    runningRef.current = true;
    try {
      await bestEffort("dropping a row", () =>
        dropDidntSignRow(row.id, {
          account: by,
          mine: pressed.mine,
          withdraw: (ids) => pressed.run(() => withdrawActs(client, ids, by)),
          read: (id) => pressed.run(() => fetchStagedWrite(client, id, by)),
        }),
      );
    } finally {
      runningRef.current = false;
    }
  };

  if (rows === null) return <main className="mx-auto flex w-full max-w-2xl flex-col" />;

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col">
      <PageHeader title={DIDNT_SIGN_TITLE} backHref={BACK_HREF} backLabel="Back" backScroll={false} node={part(PAGE, "header")} />
      <div className="flex flex-1 flex-col gap-4 px-6 pb-6 pt-2">
        {rows.length === 0 ? (
          <EmptyState title={DIDNT_SIGN_EMPTY} testId="didntSign.empty" node={part(PAGE, "empty")} />
        ) : (
          <div className="flex flex-col gap-2">
            {rows.map((row, index) => {
              const busy = running !== null && running.account === account && running.id === row.id;
              const door = doorOf(row);
              return (
                <UnsignedRow
                  key={row.id}
                  row={row}
                  node={instance(PAGE, "unsigned", String(index + 1))}
                  now={now}
                  busy={busy}
                  onRetry={() => void onRetry(row)}
                  onDrop={canDrop(row) ? () => void onDrop(row) : null}
                  onOpen={door === null ? null : () => router.push(door)}
                />
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
