// A COMMENT'S EDIT OF WHICH A PART LANDED (CommentEdit.md:227-243, :251-257;
// CommentEditActs.md): it stays open, signs only the rest, holds a later
// change until the landed part settles, and asks before the rest is let go.
// The three wrong acts watched for throughout: an act nobody asked for, an act
// signed twice, an act lost without a word.

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StagedWriteState } from "@/__generated__/graphql";
import type { CommentView } from "@/lib/api/content-api";
import type { UserError } from "@/lib/api/outcome";
import { forgetHeldEdits } from "@/lib/compose/edit-restore-hold";
import { createTokenStore } from "@/lib/session/token-store";
import type { WriteResult } from "@/lib/signing/write-signer";
import { byNode } from "@/test/data-node";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { citable, stagedEdit, viewerStagedWrites } from "@/test/staged-edits";
import { CommentEditor } from "./comment-editor";

const SETTLING = "Your last change is still settling.";
const NO_WORD_BACK = "Can't reach the server — this may or may not have gone through.";
const NOT_THROUGH = "That didn't go through. Try again.";
const OLD_WORDS = "The headland.";
const NEW_WORDS = "The far headland.";

const topic = (name: string) => ({
  __typename: "TopicClaim",
  hashtag: { __typename: "Hashtag", id: `ht-${name}`, name: { __typename: "ModeratedText", value: name, status: "NORMAL" } },
  relevance: 0.1,
  confidence: 1,
  pending: false,
});

const claim = (id: string, raw = 0.1, withdrawalCost = 1) => ({
  __typename: "ReferenceClaim",
  targetId: `l1-${id}`,
  relevance: Math.min(raw, 1),
  support: Math.min(raw, 1),
  withdrawalCost,
  rawRelevance: raw,
  rawSupport: raw,
  pending: false,
  target: { __typename: "User", id, handle: id, displayName: { __typename: "ModeratedText", value: id } },
});

/**
 * The comment as the server holds it now; a test moves it as acts land.
 * `pending` is what its author is served on top while an act is signed and not
 * landed, approved or not (postgres-store `topics_of`, `references_of`): the
 * tags beside the landed ones, the citations as they then sum, and the words of
 * an unlanded edit, which are served whatever was asked for.
 */
type Served = {
  words: string;
  tags: string[];
  cited: ReturnType<typeof claim>[];
  pending?: { words?: string; tags?: string[]; cited?: ReturnType<typeof claim>[] };
};
let served: Served;
/** What the server says of each staged write; one not named is not answered for. */
let states: Record<string, StagedWriteState>;
/** Every prepare asked, in order. */
let asked: { op: "edit" | "tag" | "cite" | "uncite"; id: string; input: Record<string, unknown> }[];
/** What the server answers each prepare's write ids with; one id each, unless a test says more. */
let writesOf: (id: string) => string[];

function card(now: Served, includePending = true): CommentView {
  return {
    __typename: "Comment",
    id: "c1",
    content: { __typename: "ModeratedText", value: now.pending?.words ?? now.words, status: "NORMAL" },
    attachments: [],
    attachmentsStatus: "NORMAL",
    author: { __typename: "User", id: "acct-1", handle: "ada", displayName: null, avatar: null },
    createdAt: "2026-12-01T10:00:00Z",
    updatedAt: null,
    landing: { __typename: "Landing", state: now.pending?.words === undefined ? "LANDED" : "PENDING" },
    moderationStatus: "NORMAL",
    sensitiveSelfMark: false,
    sensitiveReason: null,
    removal: null,
    genesisRecordId: "r1",
    license: { __typename: "License", attribution: 0, provenance: 0 },
    topics: [...now.tags, ...(includePending ? (now.pending?.tags ?? []) : [])].map(topic),
    referenceCount: now.cited.length,
    viewerBookmarkedAt: null,
  } as unknown as CommentView;
}

const preparing = (operation: string, field: string, op: (typeof asked)[number]["op"], name: (input: Record<string, unknown>) => string) =>
  gqlLink.mutation(operation, ({ variables }) => {
    const input = variables.input as Record<string, unknown>;
    const nth = asked.filter((one) => one.op === op && name(one.input) === name(input)).length;
    const id = `${name(input)}${nth === 0 ? "" : `-${nth + 1}`}`;
    asked.push({ op, id, input });
    return HttpResponse.json({
      data: {
        [field]: {
          __typename: op === "edit" ? "PrepareContentPayload" : "PreparePayload",
          ...(op === "edit" ? { node: "c1" } : {}),
          writes: writesOf(id).map((write) => ({
            __typename: "PreparedWrite",
            id: write,
            family: "TAG",
            canonicalProposal: "cHJvcG9zYWw=",
            gcAfterEpochs: 8,
          })),
          userErrors: [],
        },
      },
    });
  });

startMswServer(
  viewerStagedWrites(),
  citable("p-cited"),
  gqlLink.query("CommentSelfMark", () =>
    HttpResponse.json({
      data: { comment: { __typename: "Comment", id: "c1", sensitiveSelfMark: false, sensitiveReason: null } },
    }),
  ),
  gqlLink.query("CommentCard", ({ variables }) =>
    HttpResponse.json({ data: { comment: card(served, variables.includePending !== false) } }),
  ),
  gqlLink.query("CommentReferences", ({ variables }) => {
    const references = variables.includePending === false ? served.cited : (served.pending?.cited ?? served.cited);
    return HttpResponse.json({ data: { comment: { __typename: "Comment", id: "c1", references } } });
  }),
  gqlLink.query("StagedWrite", ({ variables }) => {
    const id = variables.id as string;
    const state = states[id];
    if (state === undefined) return HttpResponse.error();
    return HttpResponse.json({ data: { stagedWrite: stagedEdit({ id, state, seq: 4 }) } });
  }),
  preparing("PrepareCommentEdit", "prepareCommentEdit", "edit", () => "w-edit"),
  preparing("PrepareTag", "prepareTag", "tag", (input) => `w-tag-${input.name as string}`),
  preparing("PrepareReference", "prepareReference", "cite", (input) => `w-cite-${input.target as string}`),
  preparing("PrepareReferenceWithdrawal", "prepareReferenceWithdrawal", "uncite", (input) => `w-uncite-${input.target as string}`),
);

beforeEach(() => {
  served = { words: OLD_WORDS, tags: [], cited: [] };
  states = {};
  asked = [];
  writesOf = (id) => [id];
});

const done = (id: string): WriteResult => ({ kind: "done", id, state: "RELAYING" });
const refused =
  (code: UserError["code"]) =>
  (id: string): WriteResult => ({ kind: "refused", id, errors: [{ code, message: "", field: null }] });
const expired = refused("STAGED_WRITE_EXPIRED");
const lost = (id: string): WriteResult => ({ kind: "failed", id, cause: new Error("offline") });

/** The edit over the comment as served, signed as `answers` says, `done` where it says nothing. */
function open(
  answers: Record<string, (id: string) => WriteResult> = {},
  back?: { readonly identity: ReturnType<typeof fakeIdentityStore> },
) {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  const identity = back?.identity ?? fakeIdentityStore({ keyOnDevice: true });
  /** The ids each signing was handed, first signings and re-asks alike. */
  const handed: string[][] = [];
  const answer = (id: string) => (answers[id] ?? done)(id);
  const sign = vi.fn(async (writes: readonly { id: string }[]) => {
    handed.push(writes.map((write) => write.id));
    return writes.map((write) => answer(write.id));
  });
  const signAgain = vi.fn(async (ids: readonly string[]) => {
    handed.push([...ids]);
    return ids.map(answer);
  });
  const onLeave = vi.fn();
  const onSigned = vi.fn();
  const view = renderWithProviders(
    <CommentEditor
      store={identity}
      comment={card(served)}
      parentId={null}
      postId="p1"
      targetLabel="The long way home"
      onLeave={onLeave}
      onSigned={onSigned}
      onRemoved={vi.fn()}
      settlingPollMs={20}
      resume={back !== undefined}
    />,
    { store, writeSigner: fakeWriteSigner({ sign, signAgain }) },
  );
  return { answers, handed, sign, signAgain, onLeave, onSigned, identity, unmount: view.unmount };
}

const words = () => screen.getByTestId("commentEdit.words.input");
const type = async (value: string) =>
  void fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value } });
const commit = () => screen.getByTestId("commentEdit.sign");
async function pressSign() {
  await waitFor(() => expect(commit()).toBeEnabled());
  fireEvent.click(commit());
}
async function addTag(name: string) {
  fireEvent.click(await screen.findByTestId("commentEdit.tags.add"));
  fireEvent.change(await screen.findByRole("searchbox", { name: "Name a tag" }), { target: { value: name } });
  fireEvent.click(await screen.findByTestId(byNode("tagPicker.tag", name)));
  fireEvent.click(screen.getByTestId(byNode("tagPicker.done")));
}
const removeTag = async (name: string) =>
  void fireEvent.click(await screen.findByTestId(byNode("commentEdit.tags.tag.remove", name)));
async function cite() {
  fireEvent.click(await screen.findByTestId("commentEdit.references.add"));
  fireEvent.change(await screen.findByRole("searchbox", { name: "Cite something" }), { target: { value: "fold" } });
  fireEvent.click(await screen.findByTestId(byNode("referencePicker.result", "1")));
  fireEvent.click(screen.getByTestId(byNode("referencePicker.done")));
}
const count = () => screen.getByTestId("commentEdit.acts.line");
const refusedLine = () => screen.queryByTestId("commentEdit.tags.refused");
const held = async () => {
  expect(await screen.findByTestId("commentEdit.settling.line")).toHaveTextContent(SETTLING);
  expect(commit()).toBeDisabled();
};
const free = () => waitFor(() => expect(screen.queryByTestId("commentEdit.settling.line")).toBeNull());
const pause = (ms = 80) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const tagsAsked = () => asked.filter((one) => one.op === "tag").map((one) => one.input.name);

/** The words landed and the tag picked beside them did not. */
async function wordsLanded(more: Record<string, (id: string) => WriteResult> = {}) {
  const edit = open({ "w-tag-saltmaps": expired, ...more });
  await type(NEW_WORDS);
  await addTag("saltmaps");
  states = { "w-edit": "RELAYING", "w-tag-saltmaps": "EXPIRED" };
  await pressSign();
  await screen.findByTestId("commentEdit.tags.refused");
  return edit;
}

/** The tag landed and the words beside it were refused. */
async function tagLanded(more: Record<string, (id: string) => WriteResult> = {}) {
  const edit = open({ "w-edit": expired, ...more });
  await type(NEW_WORDS);
  await addTag("saltmaps");
  states = { "w-edit": more["w-edit"] === undefined ? "EXPIRED" : "AWAITING_APPROVAL", "w-tag-saltmaps": "RELAYING" };
  await pressSign();
  await screen.findByText("Retry");
  return edit;
}

describe("a comment edit of which a part landed stays open", () => {
  it("the_words_landed_and_the_tag_did_not_keeps_sign_the_edit_over_the_tags_line", async () => {
    const { onSigned } = await wordsLanded();
    expect(refusedLine()).toHaveTextContent("This tag didn't land. Remove it");
    expect(count()).toHaveTextContent("You're signing 1 thing");
    expect(commit()).toHaveTextContent("Sign the edit");
    expect(commit()).toBeEnabled();
    expect(screen.queryByTestId("commentEdit.fault")).toBeNull();
    expect(onSigned).not.toHaveBeenCalled();
    // The one tag on the row wears no ring.
    expect(document.querySelector("[data-refused-tag]")).toBeNull();
  });

  it("the_tag_landed_and_the_words_did_not_reads_the_fault_over_retry", async () => {
    const { onSigned } = await tagLanded();
    expect(screen.getByTestId("comment-edit-failed")).toHaveTextContent(NOT_THROUGH);
    expect(screen.getByTestId("commentEdit.fault.retry")).toBeInTheDocument();
    expect(screen.queryByTestId("commentEdit.sign")).toBeNull();
    expect(refusedLine()).toBeNull();
    expect(count()).toHaveTextContent("You're signing 1 thing");
    expect(onSigned).not.toHaveBeenCalled();
  });

  it("a_landed_withdrawal_has_no_line_and_no_undo_and_both_refused_read_the_tags_line_alone", async () => {
    served.tags = ["coastroad"];
    const { onSigned } = open({ "w-edit": refused("SIGNATURE_INVALID"), "w-tag-saltmaps": expired });
    await type(NEW_WORDS);
    await removeTag("coastroad");
    await addTag("saltmaps");
    expect(screen.getByTestId("commentEdit.tags.withdrawn")).toHaveTextContent("Withdrawn: #coastroad");
    await pressSign();
    expect(await screen.findByTestId("commentEdit.tags.refused")).toHaveTextContent("This tag didn't land. Remove it");
    expect(count()).toHaveTextContent("You're signing 2 things");
    expect(screen.queryByTestId("commentEdit.tags.withdrawn")).toBeNull();
    expect(commit()).toBeEnabled();
    expect(screen.queryByText("Retry")).toBeNull();
    expect(onSigned).not.toHaveBeenCalled();
  });

  // CommentEdit.md:255, "whether or not another part of the edit landed".
  it("nothing_landed_and_both_refused_reads_the_tags_line_alone", async () => {
    open({ "w-edit": refused("SIGNATURE_INVALID"), "w-tag-saltmaps": refused("NOT_FOUND") });
    await type(NEW_WORDS);
    await addTag("saltmaps");
    await pressSign();
    expect(await screen.findByTestId("commentEdit.tags.refused")).toHaveTextContent("This tag didn't land.");
    expect(count()).toHaveTextContent("You're signing 2 things");
    expect(screen.queryByText("Retry")).toBeNull();
    expect(commit()).toBeEnabled();
  });

  it("several_refused_tags_are_one_line_each_ringed_and_remove_them_takes_them_off", async () => {
    open({ "w-tag-saltmaps": expired, "w-tag-tidepools": expired });
    await type(NEW_WORDS);
    await addTag("saltmaps");
    await addTag("tidepools");
    states = { "w-edit": "RELAYING" };
    await pressSign();
    expect(await screen.findByTestId("commentEdit.tags.refused")).toHaveTextContent("2 tags didn't land. Remove them");
    expect(document.querySelectorAll("[data-refused-tag]")).toHaveLength(2);
    expect(count()).toHaveTextContent("You're signing 2 things");
    fireEvent.click(screen.getByTestId("commentEdit.tags.refused.remove"));
    expect(refusedLine()).toBeNull();
    expect(screen.queryByTestId(byNode("commentEdit.tags.tag", "saltmaps"))).toBeNull();
    expect(screen.queryByTestId(byNode("commentEdit.tags.tag", "tidepools"))).toBeNull();
  });

  it("the_bug_notice_says_nothing_of_what_was_signed_once_a_part_landed", async () => {
    const { onSigned } = open({ "w-cite-p-cited": expired });
    await type(NEW_WORDS);
    await cite();
    states = { "w-edit": "RELAYING" };
    await pressSign();
    expect(await screen.findByTestId("commentEdit.fault.notice.body")).toHaveTextContent(
      /^That's a fault on our side, not yours\. Telling us helps us fix it\.$/,
    );
    expect(onSigned).not.toHaveBeenCalled();
  });

  it("the_acts_sheet_reads_the_landed_row_landed_and_counts_only_the_rest", async () => {
    await wordsLanded();
    fireEvent.click(count());
    const sheet = screen.getByTestId("comment-edit-acts-sheet");
    await waitFor(() => expect(sheet).toHaveAttribute("open"));
    expect(sheet).toHaveTextContent("1 thing, signed");
    expect(within(sheet).getByTestId("comment-edit-acts-sheet-row-edit")).toHaveTextContent(`Edit${NEW_WORDS}Landed`);
    const rest = within(sheet).getByTestId("comment-edit-acts-sheet-row-tagsAdded");
    expect(rest).toHaveTextContent("#saltmaps");
    expect(rest).not.toHaveTextContent("Landed");
  });

  // The fates read after a re-ask refused whole, as the results of a signing.
  it("a_changed_press_that_finds_a_part_taken_holds_and_never_closes_as_signed", async () => {
    const { onSigned, sign } = open({ "w-edit": lost, "w-tag-saltmaps": lost });
    await type(NEW_WORDS);
    await addTag("saltmaps");
    states = { "w-edit": "AWAITING_APPROVAL", "w-tag-saltmaps": "AWAITING_APPROVAL" };
    await pressSign();
    await screen.findByText("That didn't send. Try again.");
    await type("Third words.");
    states = { "w-edit": "AWAITING_APPROVAL", "w-tag-saltmaps": "RELAYING" };
    fireEvent.click(screen.getByText("Retry"));
    await held();
    expect(words()).toHaveValue("Third words.");
    expect(onSigned).not.toHaveBeenCalled();
    expect(sign).toHaveBeenCalledTimes(1);
    expect(asked).toHaveLength(2);
  });
});

describe("an unchanged press after a part landed", () => {
  it("what_the_signer_never_heard_was_taken_is_kept_no_longer_to_sign", async () => {
    const edit = open({ "w-edit": lost, "w-tag-saltmaps": expired });
    await edit.identity.saveHandshake("w-edit", null as never);
    await type(NEW_WORDS);
    await addTag("saltmaps");
    states = { "w-edit": "RELAYING", "w-tag-saltmaps": "EXPIRED" };
    await pressSign();
    await screen.findByTestId("commentEdit.tags.refused");
    await waitFor(async () => expect(await edit.identity.handshakeIds()).toEqual([]));
  });

  it("asks_only_the_rest_again_and_prepares_nothing", async () => {
    const edit = open({ "w-tag-saltmaps": lost });
    await type(NEW_WORDS);
    await addTag("saltmaps");
    states = { "w-tag-saltmaps": "AWAITING_APPROVAL" };
    await pressSign();
    await screen.findByText("That didn't send. Try again.");
    expect(count()).toHaveTextContent("You're signing 1 thing");
    edit.answers["w-tag-saltmaps"] = done;
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(edit.handed).toEqual([["w-edit", "w-tag-saltmaps"], ["w-tag-saltmaps"]]);
    expect(asked.map((one) => one.id)).toEqual(["w-edit", "w-tag-saltmaps"]);
  });

  it("prepares_only_the_rest_afresh_where_the_rest_is_gone", async () => {
    const edit = await wordsLanded();
    await pressSign();
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(asked.map((one) => one.id)).toEqual(["w-edit", "w-tag-saltmaps", "w-tag-saltmaps-2"]);
    expect(edit.handed.slice(1).flat()).not.toContain("w-edit");
    expect(edit.handed.at(-1)).toEqual(["w-tag-saltmaps-2"]);
  });

  it("retry_over_the_words_never_hands_the_landed_tag_over_again", async () => {
    const edit = await tagLanded();
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(asked.map((one) => one.id)).toEqual(["w-edit", "w-tag-saltmaps", "w-edit-2"]);
    expect(edit.handed.slice(1).flat()).not.toContain("w-tag-saltmaps");
  });
});

describe("a change after a part landed", () => {
  it("holds_until_the_words_settle_and_then_signs_only_what_is_new", async () => {
    const edit = await wordsLanded();
    await addTag("tidepools");
    await held();
    // The line of what did not land stays, and so does everything chosen.
    expect(refusedLine()).toHaveTextContent("This tag didn't land.");
    await pause();
    await held();
    fireEvent.click(commit());
    expect(edit.handed).toHaveLength(1);
    served.words = NEW_WORDS;
    states["w-edit"] = "LANDED";
    await free();
    expect(words()).toHaveValue(NEW_WORDS);
    expect(count()).toHaveTextContent("You're signing 2 things");
    await pressSign();
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(asked.map((one) => one.id)).toEqual(["w-edit", "w-tag-saltmaps", "w-tag-saltmaps-2", "w-tag-tidepools"]);
    expect(edit.handed.at(-1)).toEqual(["w-tag-saltmaps-2", "w-tag-tidepools"]);
  });

  it("sees_a_tag_alone_settle_and_neither_sends_it_again_nor_undoes_what_another_device_added", async () => {
    const edit = await tagLanded();
    await type("Third words.");
    await held();
    // A word typed while it holds is the reader's own still.
    await type("Fourth words.");
    served.tags = ["saltmaps", "elsewhere"];
    states["w-tag-saltmaps"] = "LANDED";
    await free();
    expect(words()).toHaveValue("Fourth words.");
    expect(screen.getByTestId(byNode("commentEdit.tags.tag", "elsewhere"))).toBeInTheDocument();
    expect(count()).toHaveTextContent("You're signing 1 thing");
    await pressSign();
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(tagsAsked()).toEqual(["saltmaps"]);
    expect(asked.at(-1)).toMatchObject({ op: "edit", input: { content: "Fourth words." } });
    expect(edit.handed.at(-1)).toEqual(["w-edit-2"]);
  });

  it("sees_a_citation_alone_settle_and_never_cites_twice", async () => {
    const edit = open({ "w-edit": expired });
    await type(NEW_WORDS);
    await cite();
    states = { "w-edit": "EXPIRED", "w-cite-p-cited": "RELAYING" };
    await pressSign();
    await screen.findByText(NOT_THROUGH);
    await type("Third words.");
    await held();
    served.cited = [claim("p-cited")];
    states["w-cite-p-cited"] = "LANDED";
    await free();
    expect(count()).toHaveTextContent("You're signing 1 thing");
    await pressSign();
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(asked.map((one) => one.op)).toEqual(["edit", "cite", "edit"]);
  });

  it("words_changed_over_landed_words_are_a_new_edit_of_the_comment_as_it_landed", async () => {
    const edit = await wordsLanded();
    await type("Third words.");
    await held();
    served.words = NEW_WORDS;
    states["w-edit"] = "LANDED";
    await free();
    expect(words()).toHaveValue("Third words.");
    await pressSign();
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(asked.filter((one) => one.op === "edit").map((one) => one.input.content)).toEqual([NEW_WORDS, "Third words."]);
  });

  it("typed_back_to_what_was_pressed_is_no_change_and_signs_the_rest", async () => {
    const edit = await tagLanded();
    await type("Third words.");
    await held();
    await type(NEW_WORDS);
    await free();
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(asked.map((one) => one.op)).toEqual(["edit", "tag", "edit"]);
  });

  it("a_part_that_never_landed_after_all_is_counted_again_and_not_lost", async () => {
    const edit = await tagLanded();
    await type("Third words.");
    await held();
    states["w-tag-saltmaps"] = "EXPIRED";
    await free();
    expect(screen.getByTestId(byNode("commentEdit.tags.tag", "saltmaps"))).toBeInTheDocument();
    expect(count()).toHaveTextContent("You're signing 2 things");
    await pressSign();
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(asked.map((one) => one.id)).toEqual(["w-edit", "w-tag-saltmaps", "w-edit-2", "w-tag-saltmaps-2"]);
  });

  // The rest was taken after all, its answer lost, and the words were changed since.
  it("the_rest_taken_meanwhile_holds_the_later_words_and_signs_them_over_what_landed", async () => {
    const edit = await tagLanded({ "w-edit": lost });
    await type("Third words.");
    await held();
    served.tags = ["saltmaps"];
    states["w-tag-saltmaps"] = "LANDED";
    await free();
    // Taken once the hold is gone, so the press is the first to hear of it.
    states["w-edit"] = "RELAYING";
    edit.answers["w-edit-2"] = done;
    await pressSign();
    await held();
    expect(edit.onSigned).not.toHaveBeenCalled();
    expect(asked).toHaveLength(2);
    served.words = NEW_WORDS;
    states["w-edit"] = "LANDED";
    await free();
    expect(words()).toHaveValue("Third words.");
    await pressSign();
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(asked.map((one) => one.id)).toEqual(["w-edit", "w-tag-saltmaps", "w-edit-2"]);
    expect(edit.handed.at(-1)).toEqual(["w-edit-2"]);
  });

  it("the_rest_taken_meanwhile_over_an_unchanged_edit_closes_as_signed", async () => {
    const edit = await tagLanded({ "w-edit": lost });
    edit.answers["w-edit"] = refused("SIGNATURE_INVALID");
    states["w-edit"] = "RELAYING";
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(asked).toHaveLength(2);
  });

  // THE REST SERVED AS PENDING: signed on this device and never approved, it is
  // no part of what landed, so it stays the reader's change.
  it("a_tag_of_the_rest_served_as_pending_is_still_counted_and_signed", async () => {
    const edit = await wordsLanded({ "w-tag-saltmaps": refused("SIGNATURE_INVALID") });
    await addTag("tidepools");
    await held();
    served = { words: NEW_WORDS, tags: [], cited: [], pending: { tags: ["saltmaps"] } };
    states = { "w-edit": "LANDED", "w-tag-saltmaps": "AWAITING_APPROVAL" };
    await free();
    expect(count()).toHaveTextContent("You're signing 2 things");
    expect(refusedLine()).toHaveTextContent("This tag didn't land.");
    await pressSign();
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(edit.handed.at(-1)).toEqual(["w-tag-saltmaps-2", "w-tag-tidepools"]);
  });

  /** The words landed and the citation beside them is signed, never approved, and served as pending. */
  async function citationOut() {
    const edit = open({ "w-cite-p-cited": lost });
    await type(NEW_WORDS);
    await cite();
    states = { "w-edit": "RELAYING", "w-cite-p-cited": "AWAITING_APPROVAL" };
    await pressSign();
    await screen.findByText("Retry");
    served.pending = { cited: [claim("p-cited")] };
    return edit;
  }
  const wordsSettle = (cited: StagedWriteState) => {
    served.words = NEW_WORDS;
    states = { "w-edit": "LANDED", "w-cite-p-cited": cited };
  };
  const citesAsked = () =>
    asked.filter((one) => one.op === "cite").map((one) => [one.input.relevance, one.input.support]);

  it("a_citation_of_the_rest_served_as_pending_is_still_counted_and_signed", async () => {
    const edit = await citationOut();
    await addTag("tidepools");
    await held();
    wordsSettle("AWAITING_APPROVAL");
    await free();
    expect(count()).toHaveTextContent("You're signing 2 things");
    await pressSign();
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(edit.handed.at(-1)).toEqual(["w-tag-tidepools", "w-cite-p-cited-2"]);
  });

  it("a_citation_of_the_rest_set_again_is_signed_at_the_pair_chosen", async () => {
    const edit = await citationOut();
    fireEvent.click(screen.getByTestId("comment-edit-reference-0-select"));
    fireEvent.click(screen.getByTestId("comment-edit-reference-pair-exact-route"));
    for (const track of ["directed", "interest"]) {
      fireEvent.change(screen.getByTestId(`comment-edit-reference-pair-tracks-${track}`), { target: { value: "0.3" } });
    }
    fireEvent.click(screen.getByTestId("comment-edit-reference-pair-done"));
    await held();
    wordsSettle("AWAITING_APPROVAL");
    await free();
    await pressSign();
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(citesAsked()).toEqual([
      [0.1, 0.1],
      [0.3, 0.3],
    ]);
  });

  it("a_citation_of_the_rest_taken_while_the_edit_holds_is_put_on_once", async () => {
    const edit = await citationOut();
    await addTag("tidepools");
    await held();
    // Approved after all, from another tab: its landing is waited for as well.
    wordsSettle("RELAYING");
    await pause();
    await held();
    served = { words: NEW_WORDS, tags: [], cited: [claim("p-cited")] };
    states["w-cite-p-cited"] = "LANDED";
    await free();
    expect(count()).toHaveTextContent("You're signing 1 thing");
    await pressSign();
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(citesAsked()).toEqual([[0.1, 0.1]]);
    expect(edit.handed.at(-1)).toEqual(["w-tag-tidepools"]);
  });

  // The hold reads on while nothing is drawn (the `act` keeps every render back
  // over several reads): a read by the part as it was, before the rest joined
  // it, finds all of that landed and may not call the edit settled.
  it("a_read_begun_before_the_grown_part_was_drawn_never_calls_it_settled", async () => {
    await tagLanded({ "w-edit": lost });
    await type("Third words.");
    await held();
    served.tags = ["saltmaps"];
    states = { "w-edit": "RELAYING", "w-tag-saltmaps": "LANDED" };
    await pause();
    expect(screen.getByTestId("commentEdit.settling.line")).toBeInTheDocument();
    expect(commit()).toBeDisabled();
    served.words = NEW_WORDS;
    states["w-edit"] = "LANDED";
    await free();
    expect(words()).toHaveValue("Third words.");
    expect(count()).toHaveTextContent("You're signing 1 thing");
  });

  it("the_remainder_of_a_withdrawal_served_as_pending_is_never_lost", async () => {
    served.cited = [claim("u-ada", 1.5, 2)];
    writesOf = (id) => (id === "w-uncite-u-ada" ? ["w-un-1", "w-un-2"] : [id]);
    open({ "w-un-2": lost });
    fireEvent.click(await screen.findByTestId(byNode("commentEdit.references.stagedReference.remove", "1")));
    states = { "w-un-1": "RELAYING", "w-un-2": "AWAITING_APPROVAL" };
    await pressSign();
    await held();
    served = { words: OLD_WORDS, tags: [], cited: [claim("u-ada", 0.5, 1)], pending: { cited: [] } };
    states["w-un-1"] = "LANDED";
    await free();
    expect(count()).toHaveTextContent("You're signing 1 thing");
  });

  // The words of an edit not landed are served whatever was asked for, so they
  // are never what the edit stands on.
  it("the_readers_words_served_back_as_pending_are_never_dropped_later", async () => {
    await tagLanded({ "w-edit": refused("SIGNATURE_INVALID"), "w-edit-2": expired });
    await addTag("tidepools");
    await held();
    served = { words: OLD_WORDS, tags: ["saltmaps"], cited: [], pending: { words: NEW_WORDS } };
    states["w-tag-saltmaps"] = "LANDED";
    await free();
    expect(count()).toHaveTextContent("You're signing 2 things");
    states = { "w-edit": "AWAITING_APPROVAL", "w-edit-2": "EXPIRED", "w-tag-tidepools": "RELAYING" };
    await pressSign();
    await screen.findByText(NOT_THROUGH);
    await addTag("kelp");
    await held();
    served = { words: OLD_WORDS, tags: ["saltmaps", "tidepools"], cited: [] };
    states["w-tag-tidepools"] = "LANDED";
    await free();
    expect(words()).toHaveValue(NEW_WORDS);
    expect(count()).toHaveTextContent("You're signing 2 things");
  });

  it("words_typed_back_to_what_landed_are_not_signed_again", async () => {
    const edit = await wordsLanded();
    await type("Third words.");
    await type(NEW_WORDS);
    await addTag("tidepools");
    await held();
    served.words = NEW_WORDS;
    states["w-edit"] = "LANDED";
    await free();
    expect(count()).toHaveTextContent("You're signing 2 things");
    await pressSign();
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(asked.filter((one) => one.op === "edit")).toHaveLength(1);
  });

  it("no_word_back_over_a_changed_rest_found_taken_stays_open_over_the_change", async () => {
    const edit = await tagLanded({ "w-edit": lost });
    await type("Third words.");
    await held();
    served.tags = ["saltmaps"];
    states["w-tag-saltmaps"] = "LANDED";
    await free();
    states["w-edit"] = "APPROVAL_UNCONFIRMED";
    await pressSign();
    await screen.findByText(NO_WORD_BACK);
    states["w-edit"] = "RELAYING";
    edit.answers["w-edit"] = done;
    fireEvent.click(screen.getByText("Retry"));
    await held();
    expect(edit.onSigned).not.toHaveBeenCalled();
    expect(words()).toHaveValue("Third words.");
    served.words = NEW_WORDS;
    states["w-edit"] = "LANDED";
    await free();
    await pressSign();
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(asked.filter((one) => one.op === "edit").map((one) => one.input.content)).toEqual([NEW_WORDS, "Third words."]);
  });

  // A withdrawal is several records that net together: what is left of one is
  // reckoned anew from the citation as it stands, never signed as it was.
  it("a_withdrawal_landed_in_part_holds_at_once_and_is_reckoned_anew", async () => {
    served.cited = [claim("u-ada", 1.5, 2)];
    writesOf = (id) => (id === "w-uncite-u-ada" ? ["w-un-1", "w-un-2"] : [id]);
    const edit = open({ "w-un-2": expired });
    fireEvent.click(await screen.findByTestId(byNode("commentEdit.references.stagedReference.remove", "1")));
    expect(count()).toHaveTextContent("You're signing 2 things");
    states = { "w-un-1": "RELAYING", "w-un-2": "EXPIRED" };
    await pressSign();
    await held();
    expect(edit.onSigned).not.toHaveBeenCalled();
    served.cited = [claim("u-ada", 0.5, 1)];
    states["w-un-1"] = "LANDED";
    await free();
    expect(count()).toHaveTextContent("You're signing 1 thing");
    await pressSign();
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(edit.handed.at(-1)).toEqual(["w-uncite-u-ada-2"]);
  });

  it("a_read_with_no_answer_keeps_the_hold", async () => {
    await wordsLanded();
    await type("Third words.");
    await held();
    delete states["w-edit"];
    await pause();
    await held();
  });
});

// CommentEdit.md, its last line: the edit comes back from the key's restore as
// it was, and so does what it knows of the signing it had out.
describe("an edit back from the key's restore knows the signing it had out", () => {
  afterEach(() => forgetHeldEdits());

  /** The key is gone at the next press, and the reader goes to restore it. */
  async function restoreTrip(edit: ReturnType<typeof open>, answers: Parameters<typeof open>[0]) {
    const { identity } = edit;
    const read = identity.actorKey;
    identity.actorKey = () => Promise.resolve(null);
    fireEvent.click(screen.getByText("Retry"));
    fireEvent.click(await screen.findByTestId("comment-edit-restore"));
    edit.unmount();
    identity.actorKey = read;
    const back = open(answers, { identity });
    await screen.findByTestId("commentEdit.words.input");
    return back;
  }

  it("no_word_back_still_stands_and_retry_asks_the_same_signing", async () => {
    const edit = open({ "w-edit": refused("APPROVAL_OUTCOME_UNKNOWN") });
    await type(NEW_WORDS);
    states = { "w-edit": "APPROVAL_UNCONFIRMED" };
    await pressSign();
    await screen.findByText(NO_WORD_BACK);
    const back = await restoreTrip(edit, {});
    expect(screen.getByText(NO_WORD_BACK)).toBeInTheDocument();
    states = { "w-edit": "RELAYING" };
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(back.onSigned).toHaveBeenCalledTimes(1));
    expect(back.handed).toEqual([["w-edit"]]);
    expect(asked).toHaveLength(1);
  });

  it("a_rest_signed_meanwhile_is_read_first_and_never_signed_beside", async () => {
    const edit = await tagLanded({ "w-edit": lost });
    const back = await restoreTrip(edit, {});
    states["w-edit"] = "RELAYING";
    await pressSign();
    await waitFor(() => expect(back.onSigned).toHaveBeenCalledTimes(1));
    expect(back.handed).toEqual([]);
    expect(asked).toHaveLength(2);
  });

  it("discard_lets_the_old_signing_go", async () => {
    const edit = await tagLanded({ "w-edit": lost });
    await edit.identity.saveHandshake("w-edit", null as never);
    const back = await restoreTrip(edit, {});
    fireEvent.click(screen.getByTestId("commentEdit.header.leave"));
    fireEvent.click(screen.getByTestId("comment-edit-discard-confirm-discard"));
    await waitFor(() => expect(back.onLeave).toHaveBeenCalledTimes(1));
    expect(await back.identity.handshakeIds()).toEqual([]);
  });
});

describe("leaving an edit of which a part landed", () => {
  const dialog = () => screen.getByTestId("comment-edit-discard-confirm");
  const WAYS = [
    ["the_x", () => screen.getByTestId("commentEdit.header.leave")],
    ["the_back_arrow", () => screen.getByTestId("commentEdit.header.back")],
    ["discard_the_edit", () => screen.getByTestId("commentEdit.fault.discard")],
  ] as const;

  /** The words landed, and a citation beside them was refused over a target that stands: the notice. */
  async function underTheNotice() {
    const edit = open({ "w-cite-p-cited": expired });
    await edit.identity.saveHandshake("w-cite-p-cited", null as never);
    await edit.identity.saveHandshake("w-other", null as never);
    await type(NEW_WORDS);
    await cite();
    states = { "w-edit": "RELAYING", "w-cite-p-cited": "EXPIRED" };
    await pressSign();
    await screen.findByTestId("commentEdit.fault.notice");
    return edit;
  }

  it.each(WAYS)("by_%s_asks_discard_the_rest_and_keep_writing_changes_nothing", async (_way, control) => {
    const { onLeave, onSigned, handed } = await underTheNotice();
    fireEvent.click(control());
    await waitFor(() => expect(dialog()).toHaveAttribute("open"));
    expect(dialog()).toHaveTextContent("Discard the rest?");
    expect(dialog()).toHaveTextContent("What landed stays. The rest isn't kept.");
    fireEvent.click(screen.getByTestId("comment-edit-discard-confirm-keep"));
    await waitFor(() => expect(dialog()).not.toHaveAttribute("open"));
    expect(words()).toHaveValue(NEW_WORDS);
    expect(count()).toHaveTextContent("You're signing 1 thing");
    expect(onLeave).not.toHaveBeenCalled();
    expect(onSigned).not.toHaveBeenCalled();
    expect(handed).toHaveLength(1);
  });

  it.each(WAYS)("by_%s_discard_lets_the_rest_go_and_leaves_once", async (_way, control) => {
    const { onLeave, handed, identity } = await underTheNotice();
    fireEvent.click(control());
    expect(dialog()).toHaveTextContent("Discard the rest?");
    fireEvent.click(screen.getByTestId("comment-edit-discard-confirm-discard"));
    await waitFor(() => expect(onLeave).toHaveBeenCalledTimes(1));
    expect(await identity.handshakeIds()).toEqual(["w-other"]);
    expect(handed).toHaveLength(1);
    expect(asked).toHaveLength(2);
  });

  it("asks_the_same_while_a_change_holds_and_after_it_settled", async () => {
    await wordsLanded();
    await addTag("tidepools");
    await held();
    fireEvent.click(screen.getByTestId("commentEdit.header.leave"));
    expect(dialog()).toHaveTextContent("Discard the rest?");
    fireEvent.click(screen.getByTestId("comment-edit-discard-confirm-keep"));
    served.words = NEW_WORDS;
    states["w-edit"] = "LANDED";
    await free();
    fireEvent.click(screen.getByTestId("commentEdit.header.leave"));
    expect(dialog()).toHaveTextContent("Discard the rest?");
  });

  it("asks_discard_the_changes_where_nothing_landed", async () => {
    open();
    await type(NEW_WORDS);
    fireEvent.click(screen.getByTestId("commentEdit.header.leave"));
    expect(dialog()).toHaveTextContent("Discard the changes?");
    expect(dialog()).toHaveTextContent("Nothing is kept.");
  });
});
