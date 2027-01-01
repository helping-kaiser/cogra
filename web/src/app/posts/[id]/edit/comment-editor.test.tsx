// The comment edit's controller — CommentEdit.md and CommentEditVideo.md
// compiled to behavior through the real batch: the bytes the edit takes go up
// (the encoder stubbed — jsdom has no canvas — and the upload answered by MSW,
// held open where a line needs it running), a press is held at the gate, and
// a clip's new face is signed as the clip's cover pointer.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { cleanup } from "@testing-library/react";
import { commentEditHoldKey, forgetHeldEdits, holdEditForRestore, peekHeldEdit } from "@/lib/compose/edit-restore-hold";
import type { HeldCommentEdit } from "./comment-editor";
import { CombinedGraphQLErrors } from "@apollo/client/errors";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { ActNotLandedNotice } from "@/app/feed/compose-notice";
import type { CommentView } from "@/lib/api/content-api";
import type { UserError } from "@/lib/api/outcome";
import { useActiveAccountId } from "@/lib/session/provider";
import { TabOpenerContext } from "@/lib/session/tab-follows-account";
import { createTokenStore } from "@/lib/session/token-store";
import { signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { echoedMedia } from "@/test/media-echo";
import { fakeIdentityStore, holdKeyRead } from "@/test/identity";
import { byNode } from "@/test/data-node";
import { backupAnswers, forgetTheLostLock, KEY_GONE_LAW, loseTheLock, NO_BACKUP_LAW } from "@/test/key-gone";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { IDBFactory } from "fake-indexeddb";
import type { ReactNode } from "react";
import type { WriteResult } from "@/lib/signing/write-signer";
import { listDidntSignRows, resetDidntSignForTests, sweepDidntSignRows } from "@/lib/didnt-sign/rows";
import { citable, fateById, graphIdsWithout, stagedEdit, stagedWriteState, viewerStagedWrites } from "@/test/staged-edits";
import { SLOW_NETWORK_MS } from "@/lib/ui2/waiting-commit";
import { CommentEditor } from "./comment-editor";

// The device's upload digest, pinned so the server can echo it (test/media-echo.ts).
vi.mock("@/lib/api/media-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/media-api")>()),
  uploadDigestOf: async () => "ee".repeat(32),
}));

const server = startMswServer(
  // No other edit of the comment is staged, unless a test says so.
  viewerStagedWrites(),
  gqlLink.query("CommentSelfMark", ({ variables }) =>
    HttpResponse.json({
      data: {
        comment: { __typename: "Comment", id: variables.id, sensitiveSelfMark: false, sensitiveReason: null },
      },
    }),
  ),
  // The kept placements' digests, read back by id at sign time.
  gqlLink.query("MediaAttachmentStatus", ({ variables }) =>
    HttpResponse.json({
      data: {
        mediaAttachment: {
          ...echoedMedia(variables.id as string),
          digest: "11".repeat(32),
          uploadDigest: "11".repeat(32),
        },
      },
    }),
  ),
);

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return store;
}

/** jsdom has no canvas and no WebP encoder, so the encode is stubbed whole. */
function installEncoder() {
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 1200, height: 1200, close: () => {} })),
  );
  class Canvas {
    constructor(
      public width: number,
      public height: number,
    ) {}
    getContext() {
      return { drawImage: () => {} };
    }
    async convertToBlob({ type }: { type: string }) {
      return new Blob([new Uint8Array(8) as BlobPart], { type });
    }
  }
  vi.stubGlobal("OffscreenCanvas", Canvas);
  Object.defineProperty(URL, "createObjectURL", { value: () => "blob:preview", configurable: true });
  Object.defineProperty(URL, "revokeObjectURL", { value: () => {}, configurable: true });
}

/** Each upload waits on its own latch and lands READY under the next id, or fails. */
function uploads() {
  const latches: { release: (outcome: "land" | "fail") => void }[] = [];
  let next = 0;
  server.use(
    gqlLink.mutation("UploadMedia", async () => {
      const outcome = await new Promise<"land" | "fail">((resolve) => latches.push({ release: resolve }));
      if (outcome === "fail") return HttpResponse.error();
      return HttpResponse.json({
        data: {
          uploadMedia: { __typename: "UploadMediaPayload", media: echoedMedia(`up-${next++}`), userErrors: [] },
        },
      });
    }),
  );
  return {
    async answer(outcome: "land" | "fail" = "land") {
      await waitFor(() => expect(latches.length).toBeGreaterThan(0));
      latches.shift()!.release(outcome);
    },
  };
}

function prepared(capture: (input: Record<string, unknown>) => void = () => {}) {
  server.use(
    gqlLink.mutation("PrepareCommentEdit", ({ variables }) => {
      capture(variables.input as Record<string, unknown>);
      return HttpResponse.json({
        data: {
          prepareCommentEdit: {
            __typename: "PrepareContentPayload",
            node: "c1",
            writes: [
              {
                __typename: "PreparedWrite",
                id: "w-edit",
                family: "REVIEW",
                canonicalProposal: "cHJvcG9zYWw=",
                gcAfterEpochs: 8,
              },
            ],
            userErrors: [],
          },
        },
      });
    }),
  );
}

function media(id: string, extra: Record<string, unknown> = {}) {
  return {
    __typename: "MediaAttachment",
    id,
    url: `https://media.test/${id}.webp`,
    altText: null,
    status: "NORMAL",
    mimeType: "image/webp",
    options: { __typename: "MediaOptions", aspectRatio: "1:1", durationMs: null },
    coverMedia: null,
    coverTaken: false,
    ...extra,
  };
}

const CLIP = media("clip-1", {
  url: "https://media.test/clip-1.mp4",
  mimeType: "video/mp4",
  options: { __typename: "MediaOptions", aspectRatio: "9:16", durationMs: 18_000 },
  coverMedia: {
    __typename: "MediaAttachment",
    id: "face-1",
    url: "https://media.test/face-1.webp",
    status: "NORMAL",
    options: { __typename: "MediaOptions", aspectRatio: "1:1" },
  },
  coverTaken: false,
});

function comment(attachments: Record<string, unknown>[] = []): CommentView {
  return {
    __typename: "Comment",
    id: "c1",
    content: { __typename: "ModeratedText", value: "Eighteen seconds of the same headland.", status: "NORMAL" },
    attachments,
    attachmentsStatus: "NORMAL",
    sensitiveSelfMark: false,
    sensitiveReason: null,
    topics: [],
    // A card read carries the count; the rows are the edit's own read.
    referenceCount: 0,
    landing: { __typename: "Landing", state: "LANDED" },
    license: { __typename: "License", attribution: 0, provenance: 0 },
  } as unknown as CommentView;
}

/** Answers `CommentReferences` for c1 with `rows`, counting the reads. */
function servedCitations(rows: unknown[], answer: "rows" | "fail" = "rows") {
  const log = { reads: 0, answer };
  server.use(
    gqlLink.query("CommentReferences", ({ variables }) => {
      log.reads += 1;
      expect(variables).toMatchObject({ id: "c1", includePending: true });
      if (log.answer === "fail") return HttpResponse.error();
      return HttpResponse.json({ data: { comment: { __typename: "Comment", id: "c1", references: rows } } });
    }),
  );
  return log;
}

function draw(
  target: CommentView,
  signer = fakeWriteSigner(),
  settlingPollMs?: number,
  keyOnDevice = true,
  extra: { resume?: boolean; threadFrom?: string | null; store?: ReturnType<typeof fakeIdentityStore> } = {},
) {
  const onLeave = vi.fn();
  const onSigned = vi.fn();
  const onRemoved = vi.fn();
  renderWithProviders(
    <CommentEditor
      store={extra.store ?? fakeIdentityStore({ keyOnDevice })}
      comment={target}
      parentId={null}
      postId="p1"
      targetLabel="The long way home"
      onLeave={onLeave}
      onSigned={onSigned}
      onRemoved={onRemoved}
      settlingPollMs={settlingPollMs}
      resume={extra.resume}
      threadFrom={extra.threadFrom}
    />,
    { store: signedInStore(), writeSigner: signer },
  );
  return { signer, onLeave, onSigned, onRemoved };
}

function picture(name: string) {
  return new File([new Uint8Array([1, 2, 3]) as BlobPart], name, { type: "image/jpeg" });
}

async function pickInto(testId: string, files: File[]) {
  const input = await screen.findByTestId(testId);
  Object.defineProperty(input, "files", { value: files, configurable: true });
  fireEvent.change(input);
  await act(async () => {});
}

const save = () => screen.getByTestId("commentEdit.sign");
/** The press, once the author's own mark is read and the commit answers. */
const pressSave = async () => {
  await waitFor(() => expect(save()).toBeEnabled());
  fireEvent.click(save());
};
const gate = () => screen.queryByTestId("commentEdit.gate");

beforeEach(() => installEncoder());

describe("CommentEditor — + Add pictures and the gate (CommentEdit)", () => {
  // CommentEdit.md: "WHEN press Sign the edit GIVEN an upload is running ->
  // Sign the edit refuses a second press AND NEVER anything is signed before
  // the last upload lands" … "the last upload lands GIVEN Sign the edit was
  // pressed while the uploads ran -> signing proceeds AND NEVER a second press
  // is asked".
  it("holds a press while the picture uploads and signs the moment it lands", async () => {
    let sent: Record<string, unknown> | null = null;
    prepared((input) => (sent = input));
    const bytes = uploads();
    const { signer, onSigned } = draw(comment([media("m1")]));
    await pickInto("comment-edit-media-input", [picture("a.jpg")]);
    expect(await screen.findByTestId("commentEdit.gate")).toHaveTextContent(
      "Uploading 0 of 1 — signing waits for the picture.",
    );
    await waitFor(() => expect(save()).toBeEnabled());
    fireEvent.click(save());
    fireEvent.click(save());
    // CommentEdit.md:191: the X is named Close from the press itself.
    expect(screen.getByTestId("commentEdit.header.leave")).toHaveAttribute("aria-label", "Close");
    await waitFor(() => expect(save()).toHaveTextContent("Signing the edit…"), { timeout: 1000 });
    expect(screen.getByTestId("commentEdit.header.leave")).toHaveAttribute("aria-label", "Close");
    expect(signer.signStaged).not.toHaveBeenCalled();
    await bytes.answer("land");
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(signer.signStaged).toHaveBeenCalledTimes(1);
    expect((sent as unknown as { attachments: { mediaId: string }[] }).attachments.map((a) => a.mediaId)).toEqual([
      "m1",
      "up-0",
    ]);
  });

  // CommentEdit.md: "an upload fails GIVEN Sign the edit was pressed while the
  // uploads ran -> the held press drops AND the gate line takes its fault
  // reading AND … the header back arrow and the header X answer again AND
  // NEVER anything is signed".
  it("drops the held press on a failed upload, and the ways out answer again", async () => {
    prepared();
    const bytes = uploads();
    const { signer, onLeave } = draw(comment());
    await pickInto("comment-edit-media-input", [picture("a.jpg")]);
    await pressSave();
    await bytes.answer("fail");
    await waitFor(() => expect(gate()).toHaveTextContent("One picture didn't upload. Signing waits for it."));
    expect(save()).toBeDisabled();
    expect(save()).toHaveTextContent("Sign the edit");
    expect(signer.signStaged).not.toHaveBeenCalled();
    // CommentEdit.md:101: the X is named as at rest again.
    expect(screen.getByTestId("commentEdit.header.leave")).toHaveAttribute("aria-label", "Leave — the edit is discarded");
    fireEvent.click(screen.getByTestId("commentEdit.header.leave"));
    // A batch holding an act asks first.
    await waitFor(() => expect(screen.getByTestId("comment-edit-discard-confirm")).toHaveAttribute("open"));
    expect(onLeave).not.toHaveBeenCalled();
  });

  // CommentEdit.md: "press Retry GIVEN the held press dropped -> the gate runs
  // again AND NEVER signing proceeds until Sign the edit is pressed again".
  it("re-gates on Retry and signs nothing until Sign is pressed again", async () => {
    prepared();
    const bytes = uploads();
    const { signer, onSigned } = draw(comment());
    await pickInto("comment-edit-media-input", [picture("a.jpg")]);
    await pressSave();
    await bytes.answer("fail");
    fireEvent.click(await screen.findByTestId("commentEdit.gate.retry"));
    await bytes.answer("land");
    await waitFor(() => expect(gate()).not.toBeInTheDocument());
    expect(signer.signStaged).not.toHaveBeenCalled();
    await pressSave();
    await waitFor(() => expect(onSigned).toHaveBeenCalled());
  });

  // CommentEdit.md: "press Remove it under the pictures GIVEN nothing else the
  // edit took is uploading -> the failed picture leaves the batch AND the gate
  // line goes AND Sign the edit is enabled".
  it("Remove it under the pictures takes the failed one out and un-gates Sign", async () => {
    prepared();
    const bytes = uploads();
    draw(comment([media("m1")]));
    await pickInto("comment-edit-media-input", [picture("a.jpg")]);
    await bytes.answer("fail");
    fireEvent.click(await screen.findByTestId("comment-edit-upload-error-remove"));
    await waitFor(() => expect(gate()).not.toBeInTheDocument());
    expect(screen.getByTestId("commentEdit.pictures.add")).toHaveTextContent("+ Add pictures · 1 of 4");
    expect(save()).not.toBeDisabled();
  });

  // copy-voice, *Refused files*: "That's more than a comment carries — up to
  // four pictures." — never a picture dropped in silence.
  it("refuses a fifth picture in words under the pictures, never in a dialog", async () => {
    uploads();
    draw(comment([media("m1"), media("m2"), media("m3")]));
    await pickInto("comment-edit-media-input", [picture("four.jpg"), picture("five.jpg")]);
    expect(await screen.findByTestId("comment-edit-refusals")).toHaveTextContent(
      "That's more than a comment carries — up to four pictures.",
    );
    expect(screen.getByTestId("commentEdit.pictures.add")).toHaveTextContent("+ Add pictures · 4 of 4");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  // CommentEdit.md: "the count the signing prepared differs from the count
  // the footer read -> the held press drops … AND NEVER anything is signed".
  it("drops the press when the prepared count is not the one the foot read", async () => {
    server.use(
      gqlLink.mutation("PrepareCommentEdit", () =>
        HttpResponse.json({
          data: {
            prepareCommentEdit: {
              __typename: "PrepareContentPayload",
              node: "c1",
              writes: ["a", "b"].map((id) => ({
                __typename: "PreparedWrite",
                id,
                family: "REVIEW",
                canonicalProposal: "cHJvcG9zYWw=",
                gcAfterEpochs: 8,
              })),
              userErrors: [],
            },
          },
        }),
      ),
    );
    const { signer } = draw(comment());
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    expect(await screen.findByTestId("comment-edit-signed-actions-subline")).toHaveTextContent(
      "The count changed while you were editing — check it, then sign again.",
    );
    expect(signer.signStaged).not.toHaveBeenCalled();
  });

  // CommentEdit.md: "the write rule refuses the edit -> nothing is staged or
  // spent AND the notice's fact ends …" / "press Not now on the write rule's
  // notice -> the notice goes AND the comment edit stands again with the
  // changes as they were".
  it("stands the write rule's notice, and Not now gives the edit back as it was", async () => {
    server.use(
      gqlLink.mutation("PrepareCommentEdit", () =>
        HttpResponse.json({
          data: {
            prepareCommentEdit: {
              __typename: "PrepareContentPayload",
              node: null,
              writes: [],
              userErrors: [{ __typename: "UserError", code: "WRITE_RULE_FAILED", field: null, message: "no" }],
            },
          },
        }),
      ),
    );
    const { signer } = draw(comment());
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    expect(await screen.findByTestId("comment-edit-write-rule")).toHaveTextContent(
      "Nothing was signed — your edit is still here.",
    );
    expect(signer.signStaged).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("comment-edit-not-now"));
    expect(screen.queryByTestId("comment-edit-write-rule")).not.toBeInTheDocument();
    expect(screen.getByTestId("commentEdit.words.input")).toHaveValue("New words.");
  });

  // CommentEdit.md:147 (round 87, jakob 2026-12-11): Sign the edit with the
  // key not on this browser -> the key-absent seal, its way out Not now, back
  // to the edit with the changes as they were; nothing staged or signed;
  // never Keep the draft, restore later.
  it("stands the key-absent seal with Restore the key and Not now, staging nothing", async () => {
    let prepared = 0;
    server.use(
      gqlLink.mutation("PrepareCommentEdit", () => {
        prepared += 1;
        return HttpResponse.error();
      }),
    );
    const { signer } = draw(comment(), fakeWriteSigner(), undefined, false);
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    const notice = await screen.findByTestId("comment-edit-key-absent");
    expect(notice).toHaveTextContent("Your key isn't on this browser");
    // Restore.md:39, CommentEdit.md's last line (G5c): the restore returns over
    // the thread to this edit; the editor holds its changes in memory alone.
    expect(screen.getByTestId("comment-edit-restore")).toHaveAttribute(
      "href",
      `/restore?from=${encodeURIComponent("/posts/p1?comment=c1&editing=c1")}`,
    );
    expect(screen.queryByText(/Keep the draft, restore later/)).toBeNull();
    expect(prepared).toBe(0);
    expect(signer.signStaged).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("comment-edit-not-now"));
    expect(screen.queryByTestId("comment-edit-key-absent")).not.toBeInTheDocument();
    expect(screen.getByTestId("commentEdit.words.input")).toHaveValue("New words.");
    expect(save()).toBeInTheDocument();
  });

  // NetworkError.md:13 — a FORBIDDEN answer reads the not-through line,
  // never "You can't do that here.", the bug notice or the connection line.
  it("reads a FORBIDDEN prepare as That didn't go through., nothing signed", async () => {
    server.use(
      gqlLink.mutation("PrepareCommentEdit", () =>
        HttpResponse.json({
          data: null,
          errors: [{ message: "member account required", extensions: { code: "FORBIDDEN" } }],
        }),
      ),
    );
    const { signer } = draw(comment());
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    expect(await screen.findByTestId("comment-edit-failed")).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.queryByTestId("comment-edit-refused")).toBeNull();
    expect(screen.getByTestId("commentEdit.fault.retry")).toBeInTheDocument();
    expect(screen.queryByText(/You can't do that here|reach the server/)).toBeNull();
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(screen.getByTestId("commentEdit.words.input")).toHaveValue("New words.");
  });

  it("reads a write the server refuses FORBIDDEN as That didn't go through., never the bug notice", async () => {
    prepared();
    const signer = fakeWriteSigner({
      signStaged: vi.fn((staged) =>
        Promise.resolve({
          kind: "refused" as const,
          id: staged.id,
          errors: [{ code: "FORBIDDEN" as const, message: "not yours", field: null }],
        }),
      ),
    });
    draw(comment(), signer);
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    expect(await screen.findByTestId("comment-edit-failed")).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.queryByTestId("commentEdit.fault.notice")).toBeNull();
    expect(screen.getByTestId("commentEdit.fault.retry")).toBeInTheDocument();
  });

  // NetworkError.md:13-19 — the rest of the answered whole-edit faults.
  it.each([
    ["an INTERNAL", "INTERNAL", "That didn't go through. Try again."],
    ["an EMAIL_NOT_VERIFIED", "EMAIL_NOT_VERIFIED", "Verify your email first — the link is in your inbox."],
  ])("reads %s prepare as its own line, never a lost answer", async (_name, code, line) => {
    server.use(
      gqlLink.mutation("PrepareCommentEdit", () =>
        HttpResponse.json({ data: null, errors: [{ message: "no", extensions: { code } }] }),
      ),
    );
    const { signer } = draw(comment());
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    expect(await screen.findByTestId("comment-edit-failed")).toHaveTextContent(line);
    expect(screen.getByTestId("commentEdit.fault.retry")).toHaveTextContent("Retry");
    expect(signer.signStaged).not.toHaveBeenCalled();
  });

  it.each([
    [
      "a SIGNATURE_INVALID",
      (id: string) => ({
        kind: "refused" as const,
        id,
        errors: [{ code: "SIGNATURE_INVALID" as const, message: "", field: null }],
      }),
    ],
    [
      "a BAD_INPUT naming no field",
      (id: string) => ({
        kind: "refused" as const,
        id,
        errors: [{ code: "BAD_INPUT" as const, message: "", field: null }],
      }),
    ],
    [
      "an INTERNAL on a signing leg",
      (id: string) => ({
        kind: "failed" as const,
        id,
        cause: new CombinedGraphQLErrors({ errors: [{ message: "no", extensions: { code: "INTERNAL" } }] }),
      }),
    ],
  ])("reads %s as That didn't go through., never the bug notice or the no-answer line", async (_name, result) => {
    prepared();
    const signer = fakeWriteSigner({ signStaged: vi.fn((staged) => Promise.resolve(result(staged.id))) });
    draw(comment(), signer);
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    expect(await screen.findByTestId("comment-edit-failed")).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.queryByTestId("commentEdit.fault.notice")).toBeNull();
    expect(screen.getByTestId("commentEdit.fault.retry")).toBeInTheDocument();
  });

  // NetworkError.md:3 — a lost answer says the network error's own line.
  it("says That didn't send. Try again. when no answer reaches the edit", async () => {
    prepared();
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    const signer = fakeWriteSigner({
      signStaged: vi.fn((staged) => Promise.resolve({ kind: "failed" as const, id: staged.id, cause: new Error("offline") })),
    });
    draw(comment(), signer);
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    const line = await screen.findByTestId("comment-edit-failed");
    expect(line).toHaveTextContent("That didn't send. Try again.");
    expect(line).not.toHaveTextContent(/reach the server/);
    // In the commit's place, an outlined Retry under it where Sign the edit
    // stood (CommentEdit.md:97, NetworkError.md:3; seam 352).
    expect(screen.queryByTestId("comment-edit-save")).toBeNull();
    expect(screen.getByTestId("commentEdit.fault.retry").className).toContain("border-outline");
    expect(screen.getByTestId("commentEdit.words.input")).toHaveValue("New words.");
  });
});

describe("CommentEditor — a clip's face (CommentEditVideo)", () => {
  // CommentEditVideo.md: "a picture comes back from the picker -> it passes
  // through the cover's crop, locked to the comment's square" … "the edit with
  // a new cover is signed -> the clip's attachment points at the new picture
  // AND NEVER the clip itself changes".
  it("crops the face at the comment's square and signs the clip pointing at it", async () => {
    let sent: { attachments: Record<string, unknown>[] } | null = null;
    prepared((input) => (sent = input as never));
    const bytes = uploads();
    const { onSigned } = draw(comment([CLIP]));
    fireEvent.click(await screen.findByTestId("commentEdit.cover.change"));
    await pickInto("comment-edit-cover-input", [picture("face.jpg")]);
    // The crop explains nothing (round 44): the stage, the zoom and Next.
    const crop = await screen.findByTestId("comment-edit-cover-crop");
    expect(within(crop).getByTestId("coverCrop.viewport")).toBeInTheDocument();
    expect(crop).not.toHaveTextContent("The cover takes the video's shape.");
    fireEvent.click(screen.getByTestId("coverCrop.next"));
    expect(await screen.findByTestId("commentEdit.gate")).toHaveTextContent(
      "Uploading 0 of 1 — signing waits for the cover.",
    );
    expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent("You're signing 1 thing");
    await pressSave();
    await bytes.answer("land");
    await waitFor(() => expect(onSigned).toHaveBeenCalled());
    expect(sent!.attachments).toEqual([
      expect.objectContaining({ mediaId: "clip-1", coverMediaId: "up-0", coverTaken: null }),
    ]);
  });

  // CommentEditVideo (round 24): A NEW FACE RIDES THE EDIT RECORD — staging it
  // when nothing has yet, adding nothing when it is already staged; `Cover
  // changed` is no row.
  it("adds nothing to the count when the edit's record is already staged", async () => {
    uploads();
    draw(comment([CLIP]));
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent("You're signing 1 thing");
    fireEvent.click(screen.getByTestId("commentEdit.cover.change"));
    await pickInto("comment-edit-cover-input", [picture("face.jpg")]);
    fireEvent.click(await screen.findByTestId("coverCrop.next"));
    await screen.findByTestId("commentEdit.gate");
    expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent("You're signing 1 thing");
    expect(screen.queryByText("Cover changed")).not.toBeInTheDocument();
  });

  it("the cover crop's back arrow gives the cover row back, the picture unused", async () => {
    draw(comment([CLIP]));
    await pickInto("comment-edit-cover-input", [picture("face.jpg")]);
    await screen.findByTestId("comment-edit-cover-crop");
    fireEvent.click(screen.getByLabelText("Back to the edit"));
    expect(await screen.findByTestId("commentEdit.cover.change")).toBeInTheDocument();
    expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent("Nothing to sign yet");
  });

  // CommentEditVideo.md: "press Remove it under the cover row -> the new cover
  // leaves the batch AND the cover row reads as it stood before the edit".
  it("Remove it under the cover row puts the face back as it stood", async () => {
    const bytes = uploads();
    draw(comment([CLIP]));
    await pickInto("comment-edit-cover-input", [picture("face.jpg")]);
    fireEvent.click(await screen.findByTestId("coverCrop.next"));
    await bytes.answer("fail");
    fireEvent.click(await screen.findByTestId("comment-edit-cover-error-remove"));
    await waitFor(() => expect(gate()).not.toBeInTheDocument());
    expect(screen.getByTestId("commentEdit.cover.thumb")).toBeInTheDocument();
    expect(save()).not.toBeDisabled();
  });

  // CommentEditVideo.md: "tap the clip's remove control -> the clip leaves
  // whole, taking the comment's media with it AND the comment is its words".
  it("takes the clip out whole, leaving the comment its words", async () => {
    let sent: { attachments: unknown[] | null } | null = null;
    prepared((input) => (sent = input as never));
    const { onSigned } = draw(comment([CLIP]));
    fireEvent.click(await screen.findByLabelText("Remove this video"));
    expect(screen.queryByTestId("commentEdit.video.thumb")).not.toBeInTheDocument();
    expect(screen.getByTestId("commentEdit.pictures.add")).toHaveTextContent("+ Add pictures or a video");
    await pressSave();
    await waitFor(() => expect(onSigned).toHaveBeenCalled());
    // An omitted gallery is a comment without one (api-spec.md, edit as complete state).
    expect(sent!.attachments ?? []).toEqual([]);
  });
});

// TagPicker.md:29 / ReferencePicker.md:37: the cap reads per comment "from a
// reply's composer or a comment's edit" (W-EDIT-PICKER-CAP).
describe("CommentEditor — the pickers' cap", () => {
  const topic = (name: string) => ({
    __typename: "TopicClaim",
    hashtag: { __typename: "Hashtag", id: `ht-${name}`, name: { __typename: "ModeratedText", value: name, status: "NORMAL" } },
    relevance: 0.1,
    confidence: 1,
    pending: false,
  });
  const reference = (id: string) => ({
    __typename: "ReferenceClaim",
    targetId: `l1-${id}`,
    relevance: 0.1,
    support: 0.1,
    withdrawalCost: 1,
    pending: false,
    target: { __typename: "User", id, handle: id, displayName: { __typename: "ModeratedText", value: id } },
  });
  const holding = (over: Record<string, unknown>) => ({ ...comment(), ...over }) as unknown as CommentView;

  it("TagPicker.md:29 holds at ten: Up to 10 tags per comment.", async () => {
    draw(holding({ topics: Array.from({ length: 10 }, (_, i) => topic(`tag${i}`)) }));
    fireEvent.click(await screen.findByTestId("commentEdit.tags.add"));
    await screen.findByRole("searchbox", { name: "Name a tag" });
    expect(screen.getByTestId("tagPicker.cap")).toHaveTextContent("Up to 10 tags per comment.");
  });

  it("ReferencePicker.md:37 holds at ten: Up to 10 citations per comment.", async () => {
    servedCitations(Array.from({ length: 10 }, (_, i) => reference(`u-${i}`)));
    draw(holding({ referenceCount: 10 }));
    fireEvent.click(await screen.findByTestId("commentEdit.references.add"));
    await screen.findByRole("searchbox", { name: "Cite something" });
    expect(screen.getByTestId("referencePicker.cap")).toHaveTextContent("Up to 10 citations per comment.");
  });
});

// THE EDIT OPENS ON THE WHOLE CITATION SET (api-spec.md "Query budgets"): a
// comment's card carries the count, so the edit reads the rows by id as it
// opens, and holds its fields back until they are in — an edit that opened on
// fewer citations than stand would sign a set the author never chose.
describe("CommentEditor — the citations it reads as it opens", () => {
  const cited = (id: string) => ({
    __typename: "ReferenceClaim",
    targetId: `l1-${id}`,
    relevance: 0.1,
    support: 0.1,
    withdrawalCost: 1,
    rawRelevance: 0.1,
    rawSupport: 0.1,
    pending: false,
    target: { __typename: "User", id, handle: id, displayName: { __typename: "ModeratedText", value: id } },
  });
  const counted = (n: number) => ({ ...comment(), referenceCount: n }) as unknown as CommentView;

  it("holds all three citations of a card counting three, read by id, and stages none of them", async () => {
    const log = servedCitations([cited("ada"), cited("bo"), cited("cy")]);
    draw(counted(3));
    // Nothing to edit before the rows are in: the fields wait.
    expect(screen.queryByTestId("commentEdit.words.input")).toBeNull();
    const list = await screen.findByTestId("comment-edit-reference-list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(log.reads).toBe(1);
    expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent("Nothing to sign yet");
  });

  it("reads nothing, and opens at once, on a comment that cites nothing", async () => {
    const log = servedCitations([]);
    draw(counted(0));
    expect(screen.getByTestId("commentEdit.words.input")).toBeInTheDocument();
    await act(async () => {});
    expect(log.reads).toBe(0);
  });

  it("says Loading… past 200ms while the rows are out", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    server.use(
      gqlLink.query("CommentReferences", async () => {
        await held;
        return HttpResponse.json({ data: { comment: { __typename: "Comment", id: "c1", references: [cited("ada")] } } });
      }),
    );
    draw(counted(1));
    expect(await screen.findByTestId("comment-edit-loading", {}, { timeout: 1000 })).toHaveTextContent("Loading…");
    release();
    expect(await screen.findByTestId("commentEdit.words.input")).toBeInTheDocument();
    expect(screen.queryByTestId("comment-edit-loading")).toBeNull();
  });

  it("says the house line over Retry when the read gets no answer, and opens on the retry's rows", async () => {
    const log = servedCitations([cited("ada"), cited("bo")], "fail");
    const { onLeave } = draw(counted(2));
    expect(await screen.findByTestId("comment-edit-load-failed")).toHaveTextContent("Can't reach the server.");
    expect(screen.queryByTestId("commentEdit.words.input")).toBeNull();
    log.answer = "rows";
    fireEvent.click(screen.getByTestId("comment-edit-load-retry"));
    const list = await screen.findByTestId("comment-edit-reference-list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(log.reads).toBe(2);
    expect(onLeave).not.toHaveBeenCalled();
  });
});

// RefPairEdit.md, over a comment: a citation's records net, so an edit signs
// the record its author picked and never the pair the citation comes to.
describe("CommentEditor — a standing citation's pair (RefPairEdit)", () => {
  const cited = (raw: number, shown = raw) => ({
    __typename: "ReferenceClaim",
    targetId: "l1-ada",
    relevance: shown,
    support: 0.1,
    withdrawalCost: 1,
    rawRelevance: raw,
    rawSupport: 0.1,
    pending: false,
    target: {
      __typename: "User",
      id: "ada",
      handle: "ada",
      displayName: { __typename: "ModeratedText", value: "ada" },
    },
  });
  const counted = () => ({ ...comment(), referenceCount: 1 }) as unknown as CommentView;
  const line = () => screen.getByTestId("commentEdit.acts.line");

  function referencePrepared() {
    const inputs: unknown[] = [];
    server.use(
      gqlLink.mutation("PrepareReference", ({ variables }) => {
        inputs.push(variables.input);
        return HttpResponse.json({
          data: {
            prepareReference: {
              __typename: "PreparePayload",
              writes: [
                {
                  __typename: "PreparedWrite",
                  id: "w-cite",
                  family: "REFERENCE",
                  canonicalProposal: "cHJvcG9zYWw=",
                  gcAfterEpochs: 8,
                },
              ],
              userErrors: [],
            },
          },
        });
      }),
    );
    return inputs;
  }

  async function pickOnCitation(directed: number) {
    fireEvent.click(await screen.findByTestId("comment-edit-reference-0-select"));
    fireEvent.click(screen.getByTestId("comment-edit-reference-pair-exact-route"));
    fireEvent.change(screen.getByTestId("comment-edit-reference-pair-tracks-directed"), {
      target: { value: String(directed) },
    });
  }

  it.each([
    // 0.10 + 0.20 = 0.30.
    [0.1, 0.2, "+0.30 / +0.10"],
    // 0.90 + 0.50 = 1.40, read as +1.00.
    [0.9, 0.5, "+1.00 / +0.10"],
  ])("signs the pick over a citation standing at %s, never what it comes to", async (raw, pick, reads) => {
    servedCitations([cited(raw)]);
    const inputs = referencePrepared();
    const { signer, onSigned } = draw(counted());
    await pickOnCitation(pick);
    expect(screen.getByTestId("comment-edit-reference-pair-landing-exact")).toHaveTextContent(reads);
    expect(screen.getByTestId("comment-edit-reference-pair-note")).toHaveTextContent(
      "Signed with the comment, as its own action. Removing it signs 1 thing.",
    );
    fireEvent.click(screen.getByTestId("comment-edit-reference-pair-done"));
    expect(line()).toHaveTextContent("You're signing 1 thing");
    await pressSave();
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(inputs).toEqual([{ artifact: "c1", target: "ada", relevance: pick, support: 0 }]);
    const expected = vi.mocked(signer.sign).mock.calls[0]![1] as unknown as {
      writes: { family: string; pDirected: number; pInterest: number }[];
    };
    expect(expected.writes).toHaveLength(1);
    expect(expected.writes[0]).toMatchObject({ family: "reference", pDirected: pick, pInterest: 0 });
  });

  it("RefPairEdit.md:27 leaves the batch empty on Done over an unmoved pick", async () => {
    servedCitations([cited(0.1)]);
    draw(counted());
    fireEvent.click(await screen.findByTestId("comment-edit-reference-0-select"));
    fireEvent.click(screen.getByTestId("comment-edit-reference-pair-done"));
    expect(line()).toHaveTextContent("Nothing to sign yet");
  });

  it("Remove citation withdraws the citation as its × does", async () => {
    servedCitations([cited(1.4, 1)].map((row) => ({ ...row, withdrawalCost: 2 })));
    draw(counted());
    fireEvent.click(await screen.findByTestId("comment-edit-reference-0-select"));
    fireEvent.click(screen.getByTestId("comment-edit-reference-pair-remove"));
    expect(screen.getByText(/Withdrawn:/)).toBeInTheDocument();
    expect(line()).toHaveTextContent("You're signing 2 things");
  });
});

// RETRY ASKS THE SAME SIGNING AGAIN (SigningAfterClose.md:27, CommentEdit.md:139):
// the batch this edit prepared, never a second prepare beside it.
describe("CommentEditor — Retry after a signing that did not answer", () => {
  // CommentEdit.md:127: "Sign the edit refuses a second press until the signing
  // answers", from the press itself, while the key is still being looked up.
  it("a_second_press_before_the_first_has_read_the_key_signs_nothing_more", async () => {
    let prepares = 0;
    prepared(() => {
      prepares += 1;
    });
    const { signer, onSigned } = draw(comment());
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await waitFor(() => expect(save()).toBeEnabled());
    fireEvent.click(save());
    fireEvent.click(save());
    await waitFor(() => expect(onSigned).toHaveBeenCalled());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(prepares).toBe(1);
    expect(signer.signStaged).toHaveBeenCalledTimes(1);
  });

  it("asks the first batch again: prepareCommentEdit runs once and the edit is taken", async () => {
    let prepares = 0;
    prepared(() => {
      prepares += 1;
    });
    const signer = fakeWriteSigner({
      signStaged: async (write) => ({ kind: "failed", id: write.id, cause: new Error("no answer") }),
      signAgain: vi.fn(async (ids: readonly string[]) =>
        ids.map((id) => ({ kind: "done" as const, id, state: "RELAYING" as const })),
      ),
    });
    const { onSigned } = draw(comment(), signer);
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    fireEvent.click(await screen.findByTestId("commentEdit.fault.retry"));

    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(prepares).toBe(1);
    expect(signer.signAgain).toHaveBeenCalledWith(["w-edit"], expect.anything());
  });

  // K-REJECTED-SAME-INTENT-SKIPS-STATE-READ: the same edit, its re-ask refused
  // by the device's intent check, over a first edit already relaying.
  it("a re-ask the device refuses reads the states first: an edit already relaying is taken", async () => {
    let prepares = 0;
    prepared(() => {
      prepares += 1;
    });
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    const signer = fakeWriteSigner({
      signStaged: async (write) => ({ kind: "failed", id: write.id, cause: new Error("no answer") }),
      signAgain: vi.fn(async (ids: readonly string[]) =>
        ids.map((id) => ({ kind: "rejectedByDevice" as const, id, reason: "intent mismatch" })),
      ),
    });
    const { onSigned } = draw(comment(), signer);
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    const retry = await screen.findByTestId("commentEdit.fault.retry");
    server.use(stagedWriteState("RELAYING"));
    fireEvent.click(retry);

    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(signer.signAgain).toHaveBeenCalledWith(["w-edit"], expect.anything());
    expect(prepares).toBe(1);
  });
});

// BN-EDIT-SETTLING: one edit of a comment is in flight at a time, so while the
// comment or its last edit has not landed the edit holds (CommentEdit.md:157-171,
// CommentEditVideo.md:115-119).
describe("CommentEditor — the edit holds while the last change settles (CommentEdit.md:157-171)", () => {
  function pending(): CommentView {
    return { ...comment(), landing: { __typename: "Landing", state: "PENDING" } } as unknown as CommentView;
  }

  function standing(state: () => "LANDED" | "PENDING", removed = false) {
    server.use(
      gqlLink.query("CommentEditStanding", () =>
        HttpResponse.json({
          data: {
            comment: {
              __typename: "Comment",
              id: "c1",
              landing: { __typename: "Landing", state: state() },
              removal: removed ? { __typename: "Removal", at: "2026-12-01T10:00:00Z", by: "AUTHOR" } : null,
            },
          },
        }),
      ),
    );
  }

  function refusedInFlight() {
    server.use(
      gqlLink.mutation("PrepareCommentEdit", () =>
        HttpResponse.json({
          data: {
            prepareCommentEdit: {
              __typename: "PrepareContentPayload",
              node: null,
              writes: null,
              userErrors: [
                {
                  __typename: "UserError",
                  code: "BAD_INPUT",
                  message: "an edit of this content is already in flight",
                  field: ["id"],
                },
              ],
            },
          },
        }),
      ),
    );
  }

  it("opens_held_while_the_last_edit_has_not_landed", async () => {
    servedCitations([]);
    standing(() => "PENDING");
    let prepares = 0;
    prepared(() => (prepares += 1));
    const { signer } = draw(pending());
    const line = await screen.findByTestId("commentEdit.settling.line");
    expect(line).toHaveTextContent("Your last change is still settling.");
    expect(screen.getByTestId("commentEdit.settling")).toHaveAttribute("role", "status");
    expect(line.className).not.toContain("text-error");
    expect(screen.queryByTestId("commentEdit.acts")).toBeNull();
    fireEvent.change(screen.getByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    expect(save()).toBeVisible();
    expect(save()).toBeDisabled();
    expect(save()).toHaveTextContent("Sign the edit");
    fireEvent.click(save());
    expect(prepares).toBe(0);
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(screen.queryByTestId("commentEdit.fault.notice")).toBeNull();
  });

  it("the_hold_goes_when_the_last_edit_lands_and_sign_answers_the_batch", async () => {
    servedCitations([]);
    let state: "LANDED" | "PENDING" = "PENDING";
    standing(() => state);
    prepared();
    const { onSigned } = draw(pending(), fakeWriteSigner(), 20);
    await screen.findByTestId("commentEdit.settling.line");
    fireEvent.change(screen.getByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    state = "LANDED";
    await waitFor(() => expect(screen.queryByTestId("commentEdit.settling")).toBeNull());
    expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent("You're signing 1 thing");
    await pressSave();
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
  });

  it("a_refusal_at_id_while_the_last_edit_settles_holds_the_edit_never_the_bug_notice", async () => {
    servedCitations([]);
    refusedInFlight();
    standing(() => "PENDING");
    const { signer } = draw(comment());
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    await screen.findByTestId("commentEdit.settling.line");
    expect(save()).toBeDisabled();
    expect(screen.getByTestId("commentEdit.words.input")).toHaveValue("New words.");
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(screen.queryByTestId("commentEdit.fault.notice")).toBeNull();
    expect(screen.queryByTestId("comment-edit-refused")).toBeNull();
    expect(screen.queryByTestId("commentEdit.fault.retry")).toBeNull();
  });

  // CommentEdit.md:171 — removed while the edit stood open: the edit closes
  // onto the post's page, the comment wearing its mark; nothing signed, no
  // Retry, no bug notice.
  it("a_refusal_at_id_of_a_removed_comment_closes_onto_the_post_with_its_mark", async () => {
    servedCitations([]);
    refusedInFlight();
    standing(() => "PENDING", true);
    const { signer, onRemoved, onLeave } = draw(comment());
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    await waitFor(() =>
      expect(onRemoved).toHaveBeenCalledWith(expect.objectContaining({ at: "2026-12-01T10:00:00Z", by: "AUTHOR" })),
    );
    expect(onLeave).not.toHaveBeenCalled();
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(screen.queryByTestId("commentEdit.settling")).toBeNull();
    expect(screen.queryByTestId("comment-edit-refused")).toBeNull();
    expect(screen.queryByTestId("commentEdit.fault.retry")).toBeNull();
    expect(screen.queryByText("This shouldn't have happened")).toBeNull();
  });

  it("a_refusal_at_id_of_a_landed_whole_comment_is_the_general_refusal", async () => {
    servedCitations([]);
    refusedInFlight();
    standing(() => "LANDED");
    const { onRemoved } = draw(comment());
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    await screen.findByTestId("comment-edit-refused");
    expect(onRemoved).not.toHaveBeenCalled();
    expect(screen.queryByTestId("commentEdit.settling")).toBeNull();
  });

  // The edit's own read is part of the press (CommentEdit.md:173), so its
  // answer words the fault: CommentEdit.md:137 GIVEN ... the server answers
  // INTERNAL ... -> commentEdit.fault reads That didn't go through. Try again.;
  // NetworkError.md:37 AND NEVER the line says the server can't be reached.
  // :135 no answer keeps That didn't send. Try again.
  it.each([
    [
      "INTERNAL",
      () => HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "INTERNAL" } }] }),
      "That didn't go through. Try again.",
    ],
    ["no answer", () => HttpResponse.error(), "That didn't send. Try again."],
  ])("a_refusal_at_id_whose_read_is_answered_%s_says_that_answers_line", async (_answer, reply, words) => {
    servedCitations([]);
    refusedInFlight();
    server.use(gqlLink.query("CommentEditStanding", () => reply()));
    const { signer } = draw(comment());
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    expect(await screen.findByTestId("comment-edit-failed")).toHaveTextContent(words);
    expect(screen.getByTestId("commentEdit.fault.retry")).toBeInTheDocument();
    expect(screen.getByTestId("commentEdit.words.input")).toHaveValue("New words.");
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(screen.queryByTestId("commentEdit.settling")).toBeNull();
    expect(screen.queryByTestId("commentEdit.fault.notice")).toBeNull();
  });
});


// CommentEdit.md, its last line; Restore.md:39 (G5c): a restore begun at the
// key-absent seal returns to this edit with the changes as they were; nothing
// of it lies on the device.
describe("a comment edit's restore", () => {
  afterEach(() => forgetHeldEdits());

  it("comment_edit_md_the_seal_holds_the_edit_in_memory_alone_and_returns_over_the_thread", async () => {
    const databases = async () => (await indexedDB.databases()).map((db) => db.name).sort();
    const stored = () => [Object.keys(localStorage).sort(), Object.keys(sessionStorage).sort()];
    draw(comment(), fakeWriteSigner(), undefined, false, { threadFrom: "saved" });
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "Kept across the restore." } });
    await pressSave();
    await screen.findByTestId("comment-edit-key-absent");
    const before = { kept: stored(), databases: await databases() };
    const restore = screen.getByTestId("comment-edit-restore");
    expect(restore).toHaveAttribute(
      "href",
      `/restore?from=${encodeURIComponent("/posts/p1?comment=c1&from=saved&editing=c1")}`,
    );
    fireEvent.click(restore);
    const held = peekHeldEdit<HeldCommentEdit>(commentEditHoldKey("c1"));
    expect(held?.comment.id).toBe("c1");
    expect(held?.parentId).toBeNull();
    expect(stored()).toEqual(before.kept);
    expect(await databases()).toEqual(before.databases);
    expect(JSON.stringify([...Object.values(localStorage), ...Object.values(sessionStorage)])).not.toContain("Kept across");
  });

  it("comment_edit_md_back_from_the_restore_the_edit_stands_with_the_changes_as_they_were", async () => {
    draw(comment(), fakeWriteSigner(), undefined, false);
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "Kept across the restore." } });
    await pressSave();
    fireEvent.click(await screen.findByTestId("comment-edit-restore"));
    cleanup();
    draw(comment(), fakeWriteSigner(), undefined, true, { resume: true });
    expect(await screen.findByTestId("commentEdit.words.input")).toHaveValue("Kept across the restore.");
    // Taken once it stands: a later opening starts from the comment.
    await waitFor(() => expect(peekHeldEdit(commentEditHoldKey("c1"))).toBeNull());
  });

  it("an_opening_not_marked_as_a_return_ignores_a_hold", async () => {
    holdEditForRestore(commentEditHoldKey("c1"), { comment: comment(), parentId: null, editing: { draft: "stale" } });
    draw(comment());
    expect(await screen.findByTestId("commentEdit.words.input")).not.toHaveValue("stale");
  });
});

// CommentEdit.md:195, given an account that can never sign again; :147 keeps
// `Not now`, the way back to the edit.
it("says the account can't sign anymore at Sign the edit, with Not now alone", async () => {
  server.use(backupAnswers("none"));
  loseTheLock("acct-1");
  try {
    const { signer } = draw(comment(), fakeWriteSigner(), undefined, false);
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    await waitFor(() => expect(screen.getByTestId("comment-edit-key-absent").textContent).toBe(KEY_GONE_LAW));
    expect(screen.queryByTestId("comment-edit-restore")).not.toBeInTheDocument();
    expect(screen.queryByTestId("comment-edit-key-help")).not.toBeInTheDocument();
    expect(signer.signStaged).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("comment-edit-not-now"));
    expect(screen.getByTestId("commentEdit.words.input")).toHaveValue("New words.");
    expect(save()).toBeInTheDocument();
  } finally {
    forgetTheLostLock("acct-1");
  }
});

// KeyElsewhereNoBackup.md:17
it("says at the key-absent seal that there is no backup, with no restore", async () => {
  server.use(backupAnswers("none"));
  draw(comment(), fakeWriteSigner(), undefined, false);
  fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
  await pressSave();
  await waitFor(() => expect(screen.getByTestId("comment-edit-key-absent")).toHaveTextContent(NO_BACKUP_LAW));
  expect(screen.queryByTestId("comment-edit-restore")).not.toBeInTheDocument();
  expect(screen.getByTestId("comment-edit-key-help")).toBeInTheDocument();
  expect(screen.getByTestId("comment-edit-not-now")).toBeInTheDocument();
});

// CommentEdit.md:149, a staged citation whose target never landed. The server
// refuses such a target BAD_INPUT at `target` (references.rs) and an act over it
// STAGED_WRITE_EXPIRED, never saying so by the code: nothing answers for the
// target any more, and one that landed always does.
describe("CommentEditor — a cited post that never landed (CommentEdit.md:149)", () => {
  const WORDS = "This post didn't land, so it can't be cited. Remove it";
  const line = () => screen.findByTestId("comment-edit-citation-fault");

  async function cite() {
    fireEvent.click(await screen.findByTestId("commentEdit.references.add"));
    fireEvent.change(await screen.findByRole("searchbox", { name: "Cite something" }), { target: { value: "fold" } });
    fireEvent.click(await screen.findByTestId(byNode("referencePicker.result", "1")));
    fireEvent.click(screen.getByTestId(byNode("referencePicker.done")));
    await screen.findByTestId("commentEdit.words.input");
  }

  const citation = (answer: { writes: unknown; userErrors: unknown[] }) =>
    gqlLink.mutation("PrepareReference", () =>
      HttpResponse.json({ data: { prepareReference: { __typename: "PreparePayload", ...answer } } }),
    );

  it("says_so_before_anything_is_staged_and_remove_it_unstages_it", async () => {
    let edits = 0;
    prepared(() => (edits += 1));
    server.use(citable("p-dead"), ...graphIdsWithout(() => ["p-dead"]));
    const { signer } = draw(comment());
    await cite();
    fireEvent.change(screen.getByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    expect(await line()).toHaveTextContent(WORDS);
    expect(screen.queryByText("Retry")).toBeNull();
    // The commit stays live (SealFaultRow.md:5), and a press with the citation
    // still staged brings the same line back and signs nothing (:23).
    expect(save()).not.toBeDisabled();
    let reads = 0;
    server.use(...graphIdsWithout(() => (void (reads += 1), ["p-dead"])));
    await pressSave();
    await waitFor(() => expect(reads).toBeGreaterThan(0));
    expect(await line()).toHaveTextContent(WORDS);
    expect(edits).toBe(0);
    expect(signer.signStaged).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("comment-edit-citation-fault-remove"));
    expect(screen.queryByTestId("comment-edit-citation-fault")).toBeNull();
    expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent("You're signing 1 thing");
    expect(save()).not.toBeDisabled();
  });

  it("says_so_when_the_target_dies_before_its_prepare", async () => {
    let reads = 0;
    server.use(
      citable("p-dead"),
      ...graphIdsWithout(() => (++reads > 1 ? ["p-dead"] : [])),
      citation({
        writes: null,
        userErrors: [
          { __typename: "UserError", code: "BAD_INPUT", message: "no such reference target", field: ["target"] },
        ],
      }),
    );
    const { signer } = draw(comment());
    await cite();
    await pressSave();
    expect(await line()).toHaveTextContent(WORDS);
    expect(signer.signStaged).not.toHaveBeenCalled();
  });

  it("says_so_when_the_target_dies_while_it_signs", async () => {
    let dead = false;
    let reads = 0;
    server.use(
      citable("p-dead"),
      ...graphIdsWithout(() => (void (reads += 1), dead ? ["p-dead"] : [])),
      citation({
        writes: [
          {
            __typename: "PreparedWrite",
            id: "w-cite",
            family: "REFERENCE",
            canonicalProposal: "cHJvcG9zYWw=",
            gcAfterEpochs: 8,
          },
        ],
        userErrors: [],
      }),
    );
    const signAgain = vi.fn(async () => []);
    const { signer } = draw(
      comment(),
      fakeWriteSigner({
        signAgain,
        signStaged: vi.fn(async (staged) => {
          dead = true;
          return {
            kind: "refused" as const,
            id: staged.id,
            errors: [{ code: "STAGED_WRITE_EXPIRED" as const, message: "", field: null }],
          };
        }),
      }),
    );
    await cite();
    await pressSave();
    expect(await line()).toHaveTextContent(WORDS);
    expect(screen.queryByTestId("commentEdit.fault.notice")).toBeNull();
    expect(screen.queryByText("Retry")).toBeNull();
    // SealFaultRow.md:23 again, now over a batch that was signed once.
    expect(save()).not.toBeDisabled();
    const before = reads;
    await pressSave();
    await waitFor(() => expect(reads).toBeGreaterThan(before));
    expect(await line()).toHaveTextContent(WORDS);
    expect(signer.signStaged).toHaveBeenCalledTimes(1);
    expect(signAgain).not.toHaveBeenCalled();
  });
});

// NetworkError.md:25: "ALWAYS a pad, a dialog and an edit screen read no word
// back by their own fault shapes, the line in their fault's place, Retry in
// their commit's, and their way out reading Close"; the words and the lock
// are :11's.
describe("CommentEditor — the approval got no word back (NetworkError.md:11, :25)", () => {
  const NO_WORD_BACK = "Can't reach the server — this may or may not have gone through.";
  const PLAIN = "That didn't send. Try again.";
  const LEAVE = "Leave — the edit is discarded";

  beforeEach(() => {
    const idb = new IDBFactory();
    resetDidntSignForTests(() => idb);
  });

  const refusedAs = (id: string, code: UserError["code"]) => ({
    kind: "refused" as const,
    id,
    errors: [{ code, message: "", field: null }],
  });
  const lost = (id: string) => ({ kind: "failed" as const, id, cause: new Error("offline") });
  const outcomeUnknown = async (staged: { id: string }) => refusedAs(staged.id, "APPROVAL_OUTCOME_UNKNOWN");
  const allRefused = (code: UserError["code"]) =>
    vi.fn(async (ids: readonly string[]) => ids.map((id) => refusedAs(id, code)));
  const answeredInternal = (query: string, seen: () => void = () => {}) =>
    gqlLink.query(query, () => {
      seen();
      return HttpResponse.json({ errors: [{ message: "m", extensions: { code: "INTERNAL" } }] });
    });

  function counted() {
    const asked = { edits: 0 };
    prepared(() => (asked.edits += 1));
    return asked;
  }
  async function press() {
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
  }
  const fields = () => screen.getByTestId("comment-edit-fields");
  const wayOut = () => screen.getByTestId("commentEdit.header.leave");

  function stands(things = "1 thing") {
    const fault = screen.getByTestId("commentEdit.fault");
    expect(fault).toHaveTextContent(NO_WORD_BACK);
    expect(within(fault).getByTestId("commentEdit.fault.retry").className).toContain("border-outline");
    expect(screen.queryByTestId("commentEdit.sign")).toBeNull();
    expect(screen.queryByTestId("commentEdit.fault.notice")).toBeNull();
    expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent(`You're signing ${things}`);
    expect(wayOut()).toHaveAttribute("aria-label", "Close");
    expect(fields()).toHaveAttribute("inert");
  }
  function free() {
    expect(screen.queryByText(NO_WORD_BACK)).toBeNull();
    expect(wayOut()).toHaveAttribute("aria-label", LEAVE);
    expect(fields()).not.toHaveAttribute("inert");
  }

  it("an_approval_the_server_could_not_settle_reads_no_word_back", async () => {
    counted();
    const { onSigned } = draw(comment(), fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown) }));
    await press();
    await screen.findByText(NO_WORD_BACK);
    stands();
    expect(onSigned).not.toHaveBeenCalled();
  });

  // After no answer the server is asked at once, once, and nothing is signed
  // by it; a read with no answer either leaves the line (design's three
  // conditions on NetworkError.md:11).
  it("no_answer_asks_the_server_once_and_an_unconfirmed_approval_reads_no_word_back", async () => {
    counted();
    let reads = 0;
    server.use(
      gqlLink.query("StagedWrite", ({ variables }) => {
        reads += 1;
        return HttpResponse.json({
          data: { stagedWrite: stagedEdit({ id: variables.id as string, state: "APPROVAL_UNCONFIRMED", seq: 4 }) },
        });
      }),
    );
    const signAgain = vi.fn(async () => []);
    const { signer } = draw(comment(), fakeWriteSigner({ signStaged: vi.fn(async (staged) => lost(staged.id)), signAgain }));
    await press();
    await screen.findByText(NO_WORD_BACK);
    stands();
    expect(reads).toBe(1);
    expect(signer.signStaged).toHaveBeenCalledTimes(1);
    expect(signAgain).not.toHaveBeenCalled();
  });

  it("no_answer_whose_own_read_gets_no_answer_either_reads_no_word_back", async () => {
    counted();
    server.use(gqlLink.query("StagedWrite", () => HttpResponse.error()));
    draw(comment(), fakeWriteSigner({ signStaged: vi.fn(async (staged) => lost(staged.id)) }));
    await press();
    await screen.findByText(NO_WORD_BACK);
    stands();
  });

  // NetworkError.md:3's side: no approval left the device.
  it("no_answer_before_the_approval_left_keeps_the_plain_line_and_a_free_edit", async () => {
    counted();
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    draw(comment(), fakeWriteSigner({ signStaged: vi.fn(async (staged) => lost(staged.id)) }));
    await press();
    await screen.findByText(PLAIN);
    free();
  });

  it("no_answer_to_an_edit_the_server_took_closes_as_a_signed_edit", async () => {
    counted();
    server.use(stagedWriteState("RELAYING"));
    const { onSigned } = draw(comment(), fakeWriteSigner({ signStaged: vi.fn(async (staged) => lost(staged.id)) }));
    await press();
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
  });

  it("retry_asks_the_same_signing_and_an_unreachable_server_keeps_the_line", async () => {
    const asked = counted();
    const signAgain = vi.fn(async (ids: readonly string[]) => ids.map(lost));
    draw(comment(), fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown), signAgain }));
    await press();
    await screen.findByText(NO_WORD_BACK);
    server.use(gqlLink.query("StagedWrite", () => HttpResponse.error()));
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(signAgain).toHaveBeenCalledWith(["w-edit"], expect.anything()));
    await screen.findByText(NO_WORD_BACK);
    stands();
    expect(asked.edits).toBe(1);
  });

  it("retry_on_an_edit_taken_after_all_closes_as_a_signed_edit", async () => {
    const asked = counted();
    const signAgain = vi.fn(async (ids: readonly string[]) =>
      ids.map((id) => ({ kind: "done" as const, id, state: "RELAYING" as const })),
    );
    const { onSigned } = draw(comment(), fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown), signAgain }));
    await press();
    await screen.findByText(NO_WORD_BACK);
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(asked.edits).toBe(1);
  });

  // While the approval may have gone through, no answer about something else
  // takes the line's place.
  it("a_retry_whose_other_reads_are_answered_internal_keeps_the_line", async () => {
    const asked = counted();
    const signAgain = vi.fn(async (ids: readonly string[]) => ids.map(lost));
    draw(comment(), fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown), signAgain }));
    await press();
    await screen.findByText(NO_WORD_BACK);
    let reads = 0;
    const seen = () => void (reads += 1);
    server.use(answeredInternal("ContentGraphIds", seen), answeredInternal("StagedWrite", seen));
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(reads).toBeGreaterThan(0));
    await screen.findByText("Retry");
    stands();
    expect(asked.edits).toBe(1);
  });

  // FORBIDDEN is the signer's answer for every write where the key here is not
  // the account's: it ends the batch, and is no word of the approval.
  it.each(["FORBIDDEN", "INTERNAL"] as const)(
    "a_re_ask_refused_whole_%s_keeps_the_lock_while_the_approval_is_unconfirmed",
    async (code) => {
      const asked = counted();
      const signAgain = allRefused(code);
      draw(comment(), fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown), signAgain }));
      await press();
      await screen.findByText(NO_WORD_BACK);
      server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
      fireEvent.click(screen.getByText("Retry"));
      await waitFor(() => expect(signAgain).toHaveBeenCalled());
      await screen.findByText("Retry");
      stands();
      expect(asked.edits).toBe(1);
    },
  );

  // The same way through a plain fault: the first press was answered INTERNAL,
  // which says nothing of whether the approval went out.
  it("a_re_ask_refused_whole_after_a_plain_fault_never_prepares_beside_an_unconfirmed_approval", async () => {
    const asked = counted();
    const signAgain = allRefused("FORBIDDEN");
    server.use(gqlLink.query("StagedWrite", () => HttpResponse.error()));
    draw(
      comment(),
      fakeWriteSigner({
        signStaged: vi.fn(async (staged) => ({
          kind: "failed" as const,
          id: staged.id,
          cause: new CombinedGraphQLErrors({ errors: [{ message: "no", extensions: { code: "INTERNAL" } }] }),
        })),
        signAgain,
      }),
    );
    await press();
    await screen.findByText("That didn't go through. Try again.");
    server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
    fireEvent.click(screen.getByText("Retry"));
    await screen.findByText(NO_WORD_BACK);
    stands();
    expect(asked.edits).toBe(1);
  });

  // The header's X, named from the press itself (CommentEdit.md:191, :139).
  it("the_x_is_named_close_from_the_press_and_from_a_plain_faults_retry", async () => {
    let answer: () => void = () => {};
    const waits = () => new Promise<void>((resolve) => (answer = resolve));
    counted();
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    const signStaged = vi.fn(async (staged: { id: string }) => (await waits(), lost(staged.id)));
    const signAgain = vi.fn(async (ids: readonly string[]) => (await waits(), ids.map(lost)));
    draw(comment(), fakeWriteSigner({ signStaged, signAgain }));
    await screen.findByTestId("commentEdit.words.input");
    expect(wayOut()).toHaveAttribute("aria-label", LEAVE);
    await press();
    expect(wayOut()).toHaveAttribute("aria-label", "Close");
    await waitFor(() => expect(signStaged).toHaveBeenCalledTimes(1));
    expect(wayOut()).toHaveAttribute("aria-label", "Close");
    answer();
    await screen.findByText(PLAIN);
    await waitFor(() => expect(wayOut()).toHaveAttribute("aria-label", LEAVE));
    fireEvent.click(screen.getByText("Retry"));
    expect(wayOut()).toHaveAttribute("aria-label", "Close");
    await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
    expect(wayOut()).toHaveAttribute("aria-label", "Close");
    answer();
    await screen.findByText(PLAIN);
    await waitFor(() => expect(wayOut()).toHaveAttribute("aria-label", LEAVE));
  });

  // CommentEdit.md:191, its second half, in the moment the press reads the key.
  it("the_x_asks_nothing_while_the_press_still_reads_the_key", async () => {
    counted();
    const store = fakeIdentityStore({ keyOnDevice: true });
    const { onLeave, onSigned } = draw(comment(), fakeWriteSigner(), undefined, true, { store });
    await screen.findByTestId("commentEdit.words.input");
    const key = holdKeyRead(store);
    await press();
    expect(key.asked()).toBeGreaterThan(0);
    expect(wayOut()).toHaveAttribute("aria-label", "Close");
    fireEvent.click(wayOut());
    await act(async () => {});
    expect(screen.getByTestId("comment-edit-discard-confirm")).not.toHaveAttribute("open");
    expect(onLeave).not.toHaveBeenCalled();
    await act(() => key.answer());
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
  });

  it("the_x_answers_again_once_the_key_is_found_missing", async () => {
    counted();
    const store = fakeIdentityStore({ keyOnDevice: true });
    draw(comment(), fakeWriteSigner(), undefined, true, { store });
    await screen.findByTestId("commentEdit.words.input");
    const key = holdKeyRead(store);
    await press();
    await act(() => key.answer("none"));
    await waitFor(() => expect(wayOut()).toHaveAttribute("aria-label", LEAVE));
    fireEvent.click(wayOut());
    await waitFor(() => expect(screen.getByTestId("comment-edit-discard-confirm")).toHaveAttribute("open"));
  });

  it("a_changed_edit_whose_first_approval_is_unconfirmed_never_closes_as_signed", async () => {
    const asked = counted();
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    const { onSigned } = draw(
      comment(),
      fakeWriteSigner({ signStaged: vi.fn(async (staged) => lost(staged.id)), signAgain: vi.fn(async () => []) }),
    );
    await press();
    await screen.findByText(PLAIN);
    fireEvent.change(screen.getByTestId("commentEdit.words.input"), { target: { value: "Other words." } });
    server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
    fireEvent.click(screen.getByText("Retry"));
    await screen.findByText(NO_WORD_BACK);
    stands();
    expect(onSigned).not.toHaveBeenCalled();
    expect(asked.edits).toBe(1);
  });

  // The batch of two: the record, and a citation beside it.
  async function pressTwo() {
    const asked = counted();
    server.use(
      citable("p-alive"),
      gqlLink.mutation("PrepareReference", () =>
        HttpResponse.json({
          data: {
            prepareReference: {
              __typename: "PreparePayload",
              writes: [
                {
                  __typename: "PreparedWrite",
                  id: "w-cite",
                  family: "REFERENCE",
                  canonicalProposal: "cHJvcG9zYWw=",
                  gcAfterEpochs: 8,
                },
              ],
              userErrors: [],
            },
          },
        }),
      ),
    );
    fireEvent.click(await screen.findByTestId("commentEdit.references.add"));
    fireEvent.change(await screen.findByRole("searchbox", { name: "Cite something" }), { target: { value: "fold" } });
    fireEvent.click(await screen.findByTestId(byNode("referencePicker.result", "1")));
    fireEvent.click(screen.getByTestId(byNode("referencePicker.done")));
    await press();
    return asked;
  }

  // NetworkError.md:5, :11, :63: the server answered that the signing expired.
  // Its Retry asks what became of it and signs a fresh edit, nothing of the
  // first being alive (DidntSign.md:33, SigningAfterClose.md:27).
  it("an_expired_signing_reads_the_answered_refusal_and_retry_signs_a_fresh_edit", async () => {
    const asked = counted();
    server.use(stagedWriteState("EXPIRED"), viewerStagedWrites([]));
    const signAgain = allRefused("NOT_FOUND");
    let signings = 0;
    const { signer, onSigned } = draw(
      comment(),
      fakeWriteSigner({
        signStaged: vi.fn(async (staged) =>
          (signings += 1) === 1
            ? refusedAs(staged.id, "STAGED_WRITE_EXPIRED")
            : { kind: "done" as const, id: staged.id, state: "RELAYING" as const },
        ),
        signAgain,
      }),
    );
    await press();
    await waitFor(() => expect(signer.signStaged).toHaveBeenCalledTimes(1));
    const fault = await screen.findByRole("alert");
    expect(fault.textContent).toBe("That didn't go through. Try again.");
    expect(screen.queryByTestId("commentEdit.sign")).toBeNull();
    expect(screen.queryByTestId("commentEdit.fault.notice")).toBeNull();
    expect(screen.queryByText("Back")).toBeNull();
    free();
    expect(asked.edits).toBe(1);
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(signAgain).toHaveBeenCalledWith(["w-edit"], expect.anything());
    expect(asked.edits).toBe(2);
    expect(signer.signStaged).toHaveBeenCalledTimes(2);
  });

  // NetworkError.md:17, "NEVER a second act is signed" (:25 for an edit): the words were
  // taken and the citation beside them is dead, so the edit stays open over the
  // citation alone (CommentEdit.md:227) and nothing is prepared over what landed.
  it("a_re_ask_refused_whole_over_a_batch_taken_in_part_stays_open_and_never_prepares_again", async () => {
    const signAgain = allRefused("FORBIDDEN");
    const { signer, onSigned } = draw(comment(), fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown), signAgain }));
    const asked = await pressTwo();
    await screen.findByText(NO_WORD_BACK);
    const signed = vi.mocked(signer.signStaged).mock.calls.length;
    server.use(fateById({ "w-edit": "RELAYING", "w-cite": "EXPIRED" }));
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() =>
      expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent("You're signing 1 thing"),
    );
    await waitFor(() => expect(screen.queryByText(NO_WORD_BACK)).toBeNull());
    expect(onSigned).not.toHaveBeenCalled();
    expect(signAgain).toHaveBeenCalledTimes(1);
    expect(asked.edits).toBe(1);
    expect(signer.signStaged).toHaveBeenCalledTimes(signed);
  });

  it.each([
    ["STAGED_WRITE_EXPIRED", "INTERNAL"],
    ["BAD_INPUT", "APPROVAL_OUTCOME_UNKNOWN"],
    ["NOT_FOUND", "INTERNAL"],
  ] as const)("a_mixed_answer_%s_beside_%s_keeps_the_lock_while_one_write_is_unconfirmed", async (first, second) => {
    const signAgain = vi.fn(async () => [refusedAs("w-edit", first), refusedAs("w-cite", second)]);
    draw(comment(), fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown), signAgain }));
    await pressTwo();
    await screen.findByText(NO_WORD_BACK);
    server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(signAgain).toHaveBeenCalled());
    await screen.findByText("Retry");
    stands("2 things");
  });

  it("a_mixed_answer_frees_the_edit_once_the_server_holds_no_approval_out", async () => {
    const signAgain = vi.fn(async () => [refusedAs("w-edit", "STAGED_WRITE_EXPIRED"), refusedAs("w-cite", "INTERNAL")]);
    draw(comment(), fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown), signAgain }));
    await pressTwo();
    await screen.findByText(NO_WORD_BACK);
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(screen.queryByText(NO_WORD_BACK)).toBeNull());
    await screen.findByText("Retry");
    free();
  });

  // The first signing expired untaken: only then is a new one prepared.
  it("an_expired_signing_is_prepared_afresh_and_the_new_one_is_taken", async () => {
    const asked = counted();
    let signings = 0;
    const { onSigned } = draw(
      comment(),
      fakeWriteSigner({
        signStaged: vi.fn(async (staged) =>
          ++signings === 1 ? outcomeUnknown(staged) : { kind: "done" as const, id: staged.id, state: "RELAYING" as const },
        ),
        signAgain: allRefused("STAGED_WRITE_EXPIRED"),
      }),
    );
    await press();
    await screen.findByText(NO_WORD_BACK);
    server.use(stagedWriteState("EXPIRED"));
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(asked.edits).toBe(2);
  });

  // The words can outrun the lock in a change already under way; Retry asks
  // about what was signed.
  it("retry_asks_about_the_batch_as_it_was_signed_whatever_the_form_became", async () => {
    const asked = counted();
    const signAgain = allRefused("APPROVAL_OUTCOME_UNKNOWN");
    let answer: (() => void) | null = null;
    draw(
      comment(),
      fakeWriteSigner({
        signStaged: vi.fn(
          (staged) =>
            new Promise<WriteResult>((resolve) => {
              answer = () => void outcomeUnknown(staged).then(resolve);
            }),
        ),
        signAgain,
      }),
    );
    await press();
    await waitFor(() => expect(answer).not.toBeNull());
    expect(fields()).toHaveAttribute("inert");
    fireEvent.change(screen.getByTestId("commentEdit.words.input"), { target: { value: "" } });
    answer!();
    await screen.findByText(NO_WORD_BACK);
    fireEvent.click(screen.getByText("Retry"));
    await waitFor(() => expect(signAgain).toHaveBeenCalledWith(["w-edit"], expect.anything()));
    await screen.findByText(NO_WORD_BACK);
    expect(asked.edits).toBe(1);
  });

  // A press held for its uploads locks nothing: what may change is still the edit's.
  it("a_press_held_for_its_uploads_leaves_the_fields_free", async () => {
    counted();
    uploads();
    draw(comment());
    await pickInto("comment-edit-media-input", [picture("a.jpg")]);
    await press();
    await waitFor(() => expect(gate()).not.toBeNull());
    expect(fields()).not.toHaveAttribute("inert");
  });

  // A picker opened over that held press stands over the edit when the signing
  // goes, and gives way to the line.
  it("a_picker_left_open_over_a_held_press_gives_way_to_the_line", async () => {
    counted();
    const latch = uploads();
    draw(comment(), fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown) }));
    await pickInto("comment-edit-media-input", [picture("a.jpg")]);
    await press();
    fireEvent.click(await screen.findByTestId("commentEdit.references.add"));
    await screen.findByTestId("comment-edit-picker");
    await latch.answer();
    await screen.findByText(NO_WORD_BACK);
    expect(screen.queryByTestId("comment-edit-picker")).toBeNull();
    stands();
  });

  // DidntSign.md:61: "GIVEN the act's approval got no word back, before or
  // after its surface closed"; its kinds hold Edit (:7), its mark the
  // comment's glyph.
  it.each(["commentEdit.header.leave", "commentEdit.header.back"])(
    "%s_closes_the_edit_unasked_and_leaves_its_row_on_didnt_sign",
    async (way) => {
      counted();
      const { onLeave, onSigned } = draw(comment(), fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown) }));
      await press();
      await screen.findByText(NO_WORD_BACK);
      fireEvent.click(screen.getByTestId(way));
      await waitFor(() => expect(onLeave).toHaveBeenCalledTimes(1));
      expect(onSigned).not.toHaveBeenCalled();
      expect(screen.getByTestId("comment-edit-discard-confirm")).not.toHaveAttribute("open");
      const rows = await listDidntSignRows("acct-1");
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        kind: "edit",
        name: "New words.",
        mark: { kind: "comment" },
        state: "noWordBack",
        retry: { kind: "staged", writeIds: ["w-edit"] },
      });
    },
  );

  // DidntSign.jsx draws the name on one line under its own ellipsis, so the
  // row keeps more of the comment than a line can show.
  it("a_long_comments_row_keeps_its_words_for_the_rows_own_ellipsis", async () => {
    const words = "The tide tables were wrong again this morning, so we waited on the slipway for an hour.";
    counted();
    const { onLeave } = draw(comment(), fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown) }));
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: words } });
    await pressSave();
    await screen.findByText(NO_WORD_BACK);
    fireEvent.click(wayOut());
    await waitFor(() => expect(onLeave).toHaveBeenCalledTimes(1));
    expect((await listDidntSignRows("acct-1"))[0]!.name).toBe(words);
  });

  // ComposeExpired.md:13: the card quotes the name inside a sentence that
  // wraps, so it keeps the first 60 characters while the row keeps the words.
  it("a_long_comments_did_not_land_card_quotes_its_first_60_characters", async () => {
    const words = "The tide tables were wrong again this morning, so we waited on the slipway for an hour.";
    counted();
    const { onLeave } = draw(comment(), fakeWriteSigner({ signStaged: vi.fn(outcomeUnknown) }));
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: words } });
    await pressSave();
    await screen.findByText(NO_WORD_BACK);
    fireEvent.click(wayOut());
    await waitFor(() => expect(onLeave).toHaveBeenCalledTimes(1));
    const expired = await sweepDidntSignRows("acct-1", async () => "expired");
    expect(expired).toHaveLength(1);
    render(<ActNotLandedNotice card={{ id: "c1", kind: "edit", name: expired[0]!.name, at: 1 }} onDismiss={() => {}} />);
    expect(screen.getByTestId(byNode("feed.didntLand.body")).textContent).toBe(
      "Your edit of \"The tide tables were wrong again this morning, so we waited \" couldn't finish settling. Nothing was signed.",
    );
  });
});

// CommentEdit.md:183, the same comment's edit prepared somewhere else.
describe("CommentEditor — the edit was opened somewhere else (CommentEdit.md:183)", () => {
  const ELSEWHERE = "This edit was opened somewhere else. It can't be signed from here, but your text stays to copy.";
  const listed = [
    stagedEdit({ id: "w-other", state: "AWAITING_PRE_SIGN", seq: 5, family: "review" }),
    stagedEdit({ id: "w-edit", state: "EXPIRED", seq: 4, family: "review" }),
  ];
  const expired = (id: string) => ({
    kind: "refused" as const,
    id,
    errors: [{ code: "STAGED_WRITE_EXPIRED" as const, message: "", field: null }],
  });

  function stands() {
    // The line wears its registered ids (nodes.json, CommentEdit).
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, unknown> }> };
    const line = screen.getByTestId("commentEdit.elsewhere.line");
    expect(line.textContent).toBe(ELSEWHERE);
    expect(screen.getByTestId("commentEdit.elsewhere")).toContainElement(line);
    expect(Object.keys(registry.screens.CommentEdit!.nodes)).toEqual(
      expect.arrayContaining(["commentEdit.elsewhere", "commentEdit.elsewhere.line"]),
    );
    expect(screen.queryByTestId("commentEdit.acts")).toBeNull();
    expect(save()).toBeVisible();
    expect(save()).toBeDisabled();
    expect(screen.getByTestId("commentEdit.words.input")).toHaveValue("New words.");
    expect(screen.queryByText("Retry")).toBeNull();
    expect(screen.queryByTestId("commentEdit.fault.notice")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  }

  it("says_so_at_the_press", async () => {
    prepared();
    server.use(viewerStagedWrites(listed));
    draw(comment(), fakeWriteSigner({ signStaged: vi.fn(async (staged) => expired(staged.id)) }));
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    await screen.findByText(ELSEWHERE);
    stands();
  });

  it("says_so_at_retry_and_never_prepares_over_the_newer_one", async () => {
    let edits = 0;
    prepared(() => (edits += 1));
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    draw(
      comment(),
      fakeWriteSigner({
        signStaged: vi.fn(async (staged) => ({ kind: "failed" as const, id: staged.id, cause: new Error("offline") })),
        signAgain: vi.fn(async (ids: readonly string[]) => ids.map(expired)),
      }),
    );
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    await screen.findByText("Retry");
    server.use(viewerStagedWrites(listed), stagedWriteState("EXPIRED"));
    fireEvent.click(screen.getByText("Retry"));
    await screen.findByText(ELSEWHERE);
    stands();
    expect(edits).toBe(1);
  });
});

// The registered ids are the ids (nodes.json, `commentEdit.fault`).
it("wears_the_faults_registered_ids", async () => {
  prepared();
  server.use(stagedWriteState("AWAITING_APPROVAL"));
  draw(
    comment(),
    fakeWriteSigner({
      signStaged: vi.fn(async (staged) => ({ kind: "failed" as const, id: staged.id, cause: new Error("offline") })),
    }),
  );
  fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
  await pressSave();
  expect(await screen.findByTestId("commentEdit.fault")).toHaveTextContent("That didn't send. Try again.");
  expect(screen.getByTestId("commentEdit.fault.retry")).toHaveTextContent("Retry");
});

/** Turns enough for a press to have reached its prepare, were it going to. */
const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)));

/** The author's own mark on c1, as the edit's own read answers it. */
const markRead = (sensitive: boolean, reason: string | null) => ({
  data: { comment: { __typename: "Comment", id: "c1", sensitiveSelfMark: sensitive, sensitiveReason: reason } },
});

const mediaIds = (input: Record<string, unknown>) =>
  ((input.attachments ?? []) as { mediaId: string }[]).map((entry) => entry.mediaId);

// CommentEdit.md:81, :99: nothing is signed before the last upload lands,
// whichever control asks. An edit re-states its whole gallery, so one prepared
// short of a picture takes that picture away for good.
describe("CommentEditor — no edit is prepared short of a picture", () => {
  const limitedOnce = () => {
    let presses = 0;
    return fakeWriteSigner({
      signStaged: vi.fn(async (staged) => {
        presses += 1;
        return presses === 1
          ? {
              kind: "refused" as const,
              id: staged.id,
              errors: [{ code: "RATE_LIMITED" as const, message: "", field: null }],
            }
          : { kind: "done" as const, id: staged.id, state: "RELAYING" as const };
      }),
    });
  };

  /** The edit over m1, its first signing stopped by the limit: the bug notice stands. */
  async function atTheNotice(sent: Record<string, unknown>[]) {
    prepared((input) => sent.push(input));
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    const drawn = draw(comment([media("m1")]), limitedOnce());
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await waitFor(() => expect(save()).toBeEnabled());
    fireEvent.click(save());
    await screen.findByTestId("commentEdit.fault.notice.retry");
    expect(sent.map(mediaIds)).toEqual([["m1"]]);
    return drawn;
  }

  it("try_again_over_a_running_upload_waits_and_prepares_the_whole_gallery", async () => {
    const sent: Record<string, unknown>[] = [];
    const { signer, onSigned } = await atTheNotice(sent);
    const bytes = uploads();
    await pickInto("comment-edit-media-input", [picture("a.jpg")]);
    fireEvent.click(await screen.findByTestId("commentEdit.fault.notice.retry"));
    await settled();
    expect(sent).toHaveLength(1);
    expect(signer.signStaged).toHaveBeenCalledTimes(1);
    await bytes.answer("land");
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(sent.map(mediaIds)).toEqual([["m1"], ["m1", "up-0"]]);
    expect(signer.signStaged).toHaveBeenCalledTimes(2);
  });

  it("try_again_over_a_failed_upload_prepares_and_signs_nothing", async () => {
    const sent: Record<string, unknown>[] = [];
    const { signer, onSigned } = await atTheNotice(sent);
    const bytes = uploads();
    await pickInto("comment-edit-media-input", [picture("a.jpg")]);
    await bytes.answer("fail");
    await screen.findByTestId("comment-edit-upload-error-remove");
    fireEvent.click(screen.getByTestId("commentEdit.fault.notice.retry"));
    await settled();
    expect(sent).toHaveLength(1);
    expect(signer.signStaged).toHaveBeenCalledTimes(1);
    expect(onSigned).not.toHaveBeenCalled();
  });
});

// The edit's record re-states the author's own mark, so an edit signed before
// that mark is read would sign it away.
describe("CommentEditor — the author's own mark is read before anything is prepared", () => {
  async function newWords() {
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
  }
  async function signOnceEnabled() {
    await waitFor(() => expect(save()).toBeEnabled());
    fireEvent.click(save());
  }

  it("a_press_before_the_mark_is_read_prepares_nothing_and_the_edit_then_carries_the_mark", async () => {
    const sent: Record<string, unknown>[] = [];
    prepared((input) => sent.push(input));
    let answer!: () => void;
    const out = new Promise<void>((resolve) => (answer = resolve));
    server.use(
      gqlLink.query("CommentSelfMark", async () => {
        await out;
        return HttpResponse.json(markRead(true, "A dead seabird."));
      }),
    );
    const { signer, onSigned } = draw(comment());
    await newWords();
    fireEvent.click(save());
    await settled();
    expect(sent).toEqual([]);
    expect(signer.signStaged).not.toHaveBeenCalled();
    answer();
    await signOnceEnabled();
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ sensitive: true, sensitiveReason: "A dead seabird." });
  });

  it("a_failed_read_of_the_mark_prepares_nothing_and_is_asked_again", async () => {
    const sent: Record<string, unknown>[] = [];
    prepared((input) => sent.push(input));
    let fails = true;
    server.use(
      gqlLink.query("CommentSelfMark", () => (fails ? HttpResponse.error() : HttpResponse.json(markRead(true, "A dead seabird.")))),
    );
    const { signer, onSigned } = draw(comment());
    await newWords();
    fireEvent.click(save());
    await settled();
    expect(sent).toEqual([]);
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(await screen.findByTestId("comment-edit-mark-failed")).toHaveTextContent("Can't reach the server.");
    fails = false;
    fireEvent.click(screen.getByTestId("comment-edit-mark-retry"));
    await signOnceEnabled();
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ sensitive: true, sensitiveReason: "A dead seabird." });
  });

  it("a_late_read_never_takes_back_the_mark_the_reader_has_set_since", async () => {
    const sent: Record<string, unknown>[] = [];
    prepared((input) => sent.push(input));
    let answer!: () => void;
    const out = new Promise<void>((resolve) => (answer = resolve));
    server.use(
      gqlLink.query("CommentSelfMark", async () => {
        await out;
        return HttpResponse.json(markRead(false, null));
      }),
    );
    const { onSigned } = draw(comment());
    fireEvent.click(await screen.findByTestId("commentEdit.facts.sensitive.action"));
    fireEvent.change(screen.getByTestId("comment-edit-sensitive-reason"), { target: { value: "A wound." } });
    fireEvent.click(screen.getByTestId("comment-edit-sensitive-done"));
    answer();
    await settled();
    await signOnceEnabled();
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(sent[0]).toMatchObject({ sensitive: true, sensitiveReason: "A wound." });
  });

  it("a_reason_read_while_the_mark_sheet_stands_open_is_not_lost_unseen", async () => {
    const sent: Record<string, unknown>[] = [];
    prepared((input) => sent.push(input));
    let answer!: () => void;
    const out = new Promise<void>((resolve) => (answer = resolve));
    server.use(
      gqlLink.query("CommentSelfMark", async () => {
        await out;
        return HttpResponse.json(markRead(true, "A dead seabird."));
      }),
    );
    const { onSigned } = draw(comment());
    fireEvent.click(await screen.findByTestId("commentEdit.facts.sensitive.action"));
    answer();
    await settled();
    // Done, the reason never touched: the switch alone is the reader's.
    fireEvent.click(screen.getByTestId("comment-edit-sensitive-done"));
    await signOnceEnabled();
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(sent[0]).toMatchObject({ sensitive: true, sensitiveReason: "A dead seabird." });
  });

  it("the_mark_set_before_a_restore_stands_when_the_edit_comes_back", async () => {
    const sent: Record<string, unknown>[] = [];
    prepared((input) => sent.push(input));
    draw(comment(), fakeWriteSigner(), undefined, false);
    fireEvent.click(await screen.findByTestId("commentEdit.facts.sensitive.action"));
    fireEvent.change(screen.getByTestId("comment-edit-sensitive-reason"), { target: { value: "A wound." } });
    await settled();
    fireEvent.click(screen.getByTestId("comment-edit-sensitive-done"));
    await signOnceEnabled();
    fireEvent.click(await screen.findByTestId("comment-edit-restore"));
    cleanup();
    const { onSigned } = draw(comment(), fakeWriteSigner(), undefined, true, { resume: true });
    await screen.findByTestId("commentEdit.words.input");
    // The mark's own read, were it asked again, has answered by now.
    await settled();
    await signOnceEnabled();
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(sent[0]).toMatchObject({ sensitive: true, sensitiveReason: "A wound." });
    forgetHeldEdits();
  });

  // copy-voice.md:2010, CommentNotFound.md:3-7: `NOT_FOUND` is the surface,
  // the answer no and never the failure voice, with nothing that retries.
  it("a_comment_the_server_does_not_know_reads_that_it_does_not_exist", async () => {
    server.use(gqlLink.query("CommentSelfMark", () => HttpResponse.json({ data: { comment: null } })));
    const { signer, onLeave } = draw(comment());
    const title = await screen.findByText("This comment doesn't exist.");
    expect(title).not.toHaveAttribute("role", "alert");
    expect(screen.queryByText(/Can't reach the server/)).not.toBeInTheDocument();
    expect(screen.queryByText("Retry")).not.toBeInTheDocument();
    expect(screen.queryByTestId("commentEdit.sign")).not.toBeInTheDocument();
    expect(signer.signStaged).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Back to the thread"));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });
});

// DiscardConfirm.md: Nothing is kept. The feed's Resume signs every staged
// write this browser still holds material for, so a discarded edit keeps none.
describe("CommentEditor — a discarded edit can no longer be signed", () => {
  it("discard_lets_go_of_the_staged_attempt_before_it_leaves", async () => {
    prepared();
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    const store = fakeIdentityStore({ keyOnDevice: true, handshakeIds: ["w-other"] });
    const cleared = vi.spyOn(store, "clearHandshake");
    const signer = fakeWriteSigner({
      signStaged: vi.fn(async (staged) => {
        await store.saveHandshake(staged.id, null as never);
        return { kind: "failed" as const, id: staged.id, cause: new Error("offline") };
      }),
    });
    const { onLeave } = draw(comment(), signer, undefined, true, { store });
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await waitFor(() => expect(save()).toBeEnabled());
    fireEvent.click(save());
    await screen.findByText("That didn't send. Try again.");
    expect(await store.handshakeIds()).toEqual(["w-other", "w-edit"]);
    fireEvent.click(screen.getByTestId("commentEdit.header.leave"));
    fireEvent.click(screen.getByTestId("comment-edit-discard-confirm-discard"));
    await waitFor(() => expect(onLeave).toHaveBeenCalledTimes(1));
    // The edit's own write alone, and before the way out.
    expect(await store.handshakeIds()).toEqual(["w-other"]);
    expect(cleared.mock.invocationCallOrder[0]).toBeLessThan(onLeave.mock.invocationCallOrder[0]!);
  });
});

// NetworkError.md:11: still working reads with nothing free to change.
describe("CommentEditor — nothing stands open over an edit that signs", () => {
  it("a_sheet_opened_over_a_held_press_closes_when_the_signing_starts_and_changes_nothing", async () => {
    const sent: Record<string, unknown>[] = [];
    prepared((input) => sent.push(input));
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    const bytes = uploads();
    let answer: (() => void) | null = null;
    draw(
      comment([media("m1")]),
      fakeWriteSigner({
        signStaged: vi.fn(
          (staged) =>
            new Promise<WriteResult>((resolve) => {
              answer = () => resolve({ kind: "failed", id: staged.id, cause: new Error("offline") });
            }),
        ),
      }),
    );
    await pickInto("comment-edit-media-input", [picture("a.jpg")]);
    await waitFor(() => expect(save()).toBeEnabled());
    fireEvent.click(save());
    fireEvent.click(await screen.findByTestId("commentEdit.facts.sensitive.action"));
    fireEvent.change(screen.getByTestId("comment-edit-sensitive-reason"), { target: { value: "A wound." } });
    expect(screen.getByTestId("comment-edit-sensitive-sheet")).toHaveAttribute("open");
    await bytes.answer("land");
    await waitFor(() => expect(answer).not.toBeNull());
    await waitFor(() => expect(screen.getByTestId("comment-edit-sensitive-sheet")).not.toHaveAttribute("open"));
    // A tap that still reaches the sheet on its way out changes nothing.
    fireEvent.click(screen.getByTestId("comment-edit-sensitive-done"));
    expect(screen.getByTestId("commentEdit.facts.sensitive.value")).toHaveTextContent("Not marked");
    expect(sent).toHaveLength(1);
    expect(mediaIds(sent[0]!)).toEqual(["m1", "up-0"]);
    expect(sent[0]).toMatchObject({ sensitive: false });
    answer!();
    await screen.findByText("That didn't send. Try again.");
  });
});

// CommentEdit.md:81, NetworkError.md:11: a held press goes on once nothing it
// waits for is left, and what the author is choosing stays theirs to choose.
describe("CommentEditor — a held press waits for the crop that stands open", () => {
  const covers = (sent: Record<string, unknown>[]) =>
    sent.map((input) => (input.attachments as { mediaId: string; coverMediaId: string | null }[]).map((entry) => [entry.mediaId, entry.coverMediaId]));

  /** Sign held for the first face's upload, a second face in the crop, the first face landed. */
  async function aSecondFaceInTheCrop() {
    const sent: Record<string, unknown>[] = [];
    prepared((input) => sent.push(input));
    const bytes = uploads();
    const drawn = draw(comment([CLIP]));
    await pickInto("comment-edit-cover-input", [picture("first.jpg")]);
    fireEvent.click(await screen.findByTestId("coverCrop.next"));
    await screen.findByTestId("commentEdit.gate");
    await pressSave();
    await pickInto("comment-edit-cover-input", [picture("second.jpg")]);
    await screen.findByTestId("comment-edit-cover-crop");
    await bytes.answer("land");
    // The landing, the render it brings and the release that could follow: a turn each.
    for (let turn = 0; turn < 3; turn++) await settled();
    expect(sent).toEqual([]);
    expect(drawn.signer.signStaged).not.toHaveBeenCalled();
    expect(screen.getByTestId("comment-edit-cover-crop")).toBeInTheDocument();
    return { ...drawn, sent, bytes };
  }

  it("next_sends_the_framed_face_up_and_the_held_press_signs_it", async () => {
    const { sent, bytes, signer, onSigned } = await aSecondFaceInTheCrop();
    fireEvent.click(screen.getByTestId("coverCrop.next"));
    await settled();
    expect(sent).toEqual([]);
    await bytes.answer("land");
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(covers(sent)).toEqual([[["clip-1", "up-1"]]]);
    expect(signer.signStaged).toHaveBeenCalledTimes(1);
  });

  // jakob 2026-12-24, question 104: leaving the crop by its arrow drops the press.
  it("the_back_arrow_drops_the_held_press", async () => {
    const { sent, signer, onSigned } = await aSecondFaceInTheCrop();
    fireEvent.click(screen.getByLabelText("Back to the edit"));
    for (let turn = 0; turn < 3; turn++) await settled();
    expect(sent).toEqual([]);
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(onSigned).not.toHaveBeenCalled();
    expect(save()).toHaveTextContent("Sign the edit");
    expect(save()).toBeEnabled();
    expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent("You're signing 1 thing");
    expect(screen.getByTestId("commentEdit.header.leave")).toHaveAttribute("aria-label", "Leave — the edit is discarded");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/The count changed/)).not.toBeInTheDocument();
    await pressSave();
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(covers(sent)).toEqual([[["clip-1", "up-0"]]]);
    expect(signer.signStaged).toHaveBeenCalledTimes(1);
  });

  // CommentEdit.md:87: the line says the network is slow, so the time the
  // author spent framing is none of it.
  it("time_spent_framing_over_a_held_press_never_reads_as_a_slow_network", async () => {
    const SLOW = "Still signing — the network is slow right now.";
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    try {
      await aSecondFaceInTheCrop();
      await act(() => vi.advanceTimersByTimeAsync(SLOW_NETWORK_MS + 1000));
      fireEvent.click(screen.getByTestId("coverCrop.next"));
      await settled();
      expect(screen.queryByText(SLOW)).not.toBeInTheDocument();
      // From the crop's close it counts as from a press.
      await act(() => vi.advanceTimersByTimeAsync(SLOW_NETWORK_MS));
      expect(screen.getByText(SLOW)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  // NetworkError.md:11, :25: the line and Retry stand, with no picture open
  // over them: a crop raised under the lock gives way.
  it("a_crop_raised_while_the_edit_signs_gives_way_to_no_word_back", async () => {
    prepared();
    let answer: (() => void) | null = null;
    draw(
      comment([CLIP]),
      fakeWriteSigner({
        signStaged: vi.fn(
          (staged) =>
            new Promise<WriteResult>((resolve) => {
              answer = () =>
                resolve({
                  kind: "refused",
                  id: staged.id,
                  errors: [{ code: "APPROVAL_OUTCOME_UNKNOWN", message: "", field: null }],
                });
            }),
        ),
      }),
    );
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
    await waitFor(() => expect(answer).not.toBeNull());
    await pickInto("comment-edit-cover-input", [picture("late.jpg")]);
    await screen.findByTestId("comment-edit-cover-crop");
    answer!();
    await screen.findByText("Can't reach the server — this may or may not have gone through.");
    expect(screen.queryByTestId("comment-edit-cover-crop")).not.toBeInTheDocument();
    expect(screen.getByText("Retry")).toBeInTheDocument();
  });
});

describe("CommentEditor — a pair's sheet open over an edit that signs changes nothing", () => {
  const claim = { relevance: 0.1, pending: false };
  const holding = () =>
    ({
      ...comment([media("m1")]),
      topics: [
        {
          __typename: "TopicClaim",
          hashtag: {
            __typename: "Hashtag",
            id: "ht-coast",
            name: { __typename: "ModeratedText", value: "coast", status: "NORMAL" },
          },
          confidence: 1,
          ...claim,
        },
      ],
      referenceCount: 1,
    }) as unknown as CommentView;

  it.each([
    ["tag", "comment-edit-tag-0-select", "comment-edit-tag-pair-untag"],
    ["reference", "comment-edit-reference-0-select", "comment-edit-reference-pair-remove"],
  ])("a_%s_let_go_of_in_its_sheet_while_the_edit_signs_stays", async (_kind, chip, letGo) => {
    servedCitations([
      {
        __typename: "ReferenceClaim",
        targetId: "l1-ada",
        support: 0.1,
        withdrawalCost: 1,
        rawRelevance: 0.1,
        rawSupport: 0.1,
        target: {
          __typename: "User",
          id: "ada",
          handle: "ada",
          displayName: { __typename: "ModeratedText", value: "ada" },
        },
        ...claim,
      },
    ]);
    const sent: Record<string, unknown>[] = [];
    prepared((input) => sent.push(input));
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    const bytes = uploads();
    let answer: (() => void) | null = null;
    draw(
      holding(),
      fakeWriteSigner({
        signStaged: vi.fn(
          (staged) =>
            new Promise<WriteResult>((resolve) => {
              answer = () => resolve({ kind: "failed", id: staged.id, cause: new Error("offline") });
            }),
        ),
      }),
    );
    await pickInto("comment-edit-media-input", [picture("a.jpg")]);
    await pressSave();
    fireEvent.click(await screen.findByTestId(chip));
    await bytes.answer("land");
    await waitFor(() => expect(answer).not.toBeNull());
    fireEvent.click(screen.getByTestId(letGo));
    expect(screen.queryByText(/Withdrawn:/)).not.toBeInTheDocument();
    expect(sent.map(mediaIds)).toEqual([["m1", "up-0"]]);
    answer!();
    await screen.findByText("That didn't send. Try again.");
    // The edit is what was signed: the record alone, the chip still on it.
    expect(screen.getByTestId(chip)).toBeInTheDocument();
    expect(screen.queryByText(/Withdrawn:/)).not.toBeInTheDocument();
  });

  /** Sign held for one picture's upload, over a comment that carries a tag and a citation. */
  async function heldOverPairs() {
    servedCitations([
      {
        __typename: "ReferenceClaim",
        targetId: "l1-ada",
        support: 0.1,
        withdrawalCost: 1,
        rawRelevance: 0.1,
        rawSupport: 0.1,
        target: {
          __typename: "User",
          id: "ada",
          handle: "ada",
          displayName: { __typename: "ModeratedText", value: "ada" },
        },
        ...claim,
      },
    ]);
    const sent: Record<string, unknown>[] = [];
    prepared((input) => sent.push(input));
    server.use(
      stagedWriteState("AWAITING_APPROVAL"),
      gqlLink.mutation("PrepareTag", () =>
        HttpResponse.json({
          data: {
            prepareTag: {
              __typename: "PreparePayload",
              writes: [
                {
                  __typename: "PreparedWrite",
                  id: "w-tag",
                  family: "TAG",
                  canonicalProposal: "cHJvcG9zYWw=",
                  gcAfterEpochs: 8,
                },
              ],
              userErrors: [],
            },
          },
        }),
      ),
    );
    const bytes = uploads();
    const out: { answer: (() => void) | null } = { answer: null };
    draw(
      holding(),
      fakeWriteSigner({
        signStaged: vi.fn(
          (staged) =>
            new Promise<WriteResult>((resolve) => {
              out.answer = () => resolve({ kind: "failed", id: staged.id, cause: new Error("offline") });
            }),
        ),
      }),
    );
    await pickInto("comment-edit-media-input", [picture("a.jpg")]);
    await waitFor(() => expect(save()).toBeEnabled());
    expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent("You're signing 1 thing");
    fireEvent.click(save());
    return { sent, bytes, out };
  }

  // CommentEdit.md:91: "the count the signing prepared differs from the count
  // the footer read -> the held press drops … AND NEVER anything is signed":
  // the footer read is the one the press was made on.
  it("a_count_that_moved_inside_the_hold_drops_the_press_and_prepares_nothing", async () => {
    const COUNT_CHANGED = "The count changed while you were editing — check it, then sign again.";
    const { sent, bytes, out } = await heldOverPairs();
    fireEvent.click(await screen.findByTestId("comment-edit-tag-0-select"));
    fireEvent.click(screen.getByTestId("comment-edit-tag-pair-untag"));
    expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent("You're signing 2 things");
    await bytes.answer("land");
    for (let turn = 0; turn < 3; turn++) await settled();
    expect(sent).toEqual([]);
    expect(out.answer).toBeNull();
    expect(await screen.findByText(COUNT_CHANGED)).toBeInTheDocument();
    expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent("You're signing 2 things");
    expect(save()).toHaveTextContent("Sign the edit");
    expect(screen.getByTestId("commentEdit.header.leave")).toHaveAttribute("aria-label", "Leave — the edit is discarded");
    // The press after it signs the count it reads (:93).
    fireEvent.click(save());
    await waitFor(() => expect(out.answer).not.toBeNull());
    expect(sent.map(mediaIds)).toEqual([["m1", "up-0"]]);
    expect(screen.queryByText(COUNT_CHANGED)).not.toBeInTheDocument();
  });

  // The commit rests over an edit with no words, so a press held into one drops.
  it("words_emptied_inside_the_hold_drop_the_press_and_prepare_nothing", async () => {
    const { sent, bytes, out } = await heldOverPairs();
    fireEvent.change(screen.getByTestId("commentEdit.words.input"), { target: { value: " " } });
    expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent("You're signing 1 thing");
    await bytes.answer("land");
    for (let turn = 0; turn < 3; turn++) await settled();
    expect(sent).toEqual([]);
    expect(out.answer).toBeNull();
    expect(save()).toHaveTextContent("Sign the edit");
    expect(save()).toBeDisabled();
    expect(screen.getByTestId("commentEdit.header.leave")).toHaveAttribute("aria-label", "Leave — the edit is discarded");
    expect(screen.queryByText(/The count changed/)).not.toBeInTheDocument();
    // Mended, it waits for a press of its own.
    fireEvent.change(screen.getByTestId("commentEdit.words.input"), { target: { value: "Mended." } });
    for (let turn = 0; turn < 3; turn++) await settled();
    expect(sent).toEqual([]);
    expect(save()).toBeEnabled();
    fireEvent.click(save());
    await waitFor(() => expect(out.answer).not.toBeNull());
    expect(sent.map((input) => input.content)).toEqual(["Mended."]);
  });

  it("words_emptied_and_written_again_inside_the_hold_still_sign", async () => {
    const { sent, bytes, out } = await heldOverPairs();
    fireEvent.change(screen.getByTestId("commentEdit.words.input"), { target: { value: "" } });
    await settled();
    fireEvent.change(screen.getByTestId("commentEdit.words.input"), { target: { value: "Mended." } });
    await bytes.answer("land");
    await waitFor(() => expect(out.answer).not.toBeNull());
    expect(sent.map((input) => input.content)).toEqual(["Mended."]);
  });

  // NetworkError.md:11: nothing is free to change once it signs. While the
  // press is only held, what is open stays open.
  it.each([
    ["tag", "comment-edit-tag-0-select", "comment-edit-tag-pair"],
    ["reference", "comment-edit-reference-0-select", "comment-edit-reference-pair"],
  ])("a_%s_sheet_open_over_a_held_press_closes_when_the_signing_starts", async (_kind, chip, pair) => {
    const { sent, bytes, out } = await heldOverPairs();
    fireEvent.click(await screen.findByTestId(chip));
    await settled();
    expect(screen.getByTestId(pair)).toHaveAttribute("open");
    await bytes.answer("land");
    await waitFor(() => expect(out.answer).not.toBeNull());
    await waitFor(() => expect(screen.getByTestId(pair)).not.toHaveAttribute("open"));
    fireEvent.click(screen.getByTestId(`${pair}-done`));
    expect(sent.map(mediaIds)).toEqual([["m1", "up-0"]]);
    out.answer!();
    await screen.findByText("That didn't send. Try again.");
    // Free again, the sheet stays down and the edit is what was signed.
    expect(screen.getByTestId(pair)).not.toHaveAttribute("open");
    expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent("You're signing 1 thing");
  });

  it("a_describe_sheet_open_over_a_held_press_closes_when_the_signing_starts", async () => {
    const { sent, bytes, out } = await heldOverPairs();
    fireEvent.click(within(screen.getByTestId("commentEdit.pictures.describeRow")).getByRole("button"));
    const sheet = screen.getByTestId("comment-edit-describe-sheet");
    fireEvent.change(within(sheet).getByRole("textbox"), { target: { value: "Never confirmed." } });
    expect(sheet).toHaveAttribute("open");
    await bytes.answer("land");
    await waitFor(() => expect(out.answer).not.toBeNull());
    await waitFor(() => expect(sheet).not.toHaveAttribute("open"));
    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent)).not.toContain("Never confirmed.");
  });
});

describe("CommentEditor — the reason is what the mark's sheet showed at Done", () => {
  /** The mark's sheet opened before the read answers; the read brings a stored reason. */
  async function openedBeforeTheRead() {
    const sent: Record<string, unknown>[] = [];
    prepared((input) => sent.push(input));
    let answer!: () => void;
    const out = new Promise<void>((resolve) => (answer = resolve));
    server.use(
      gqlLink.query("CommentSelfMark", async () => {
        await out;
        return HttpResponse.json(markRead(true, "A dead seabird."));
      }),
    );
    const { onSigned } = draw(comment());
    fireEvent.click(await screen.findByTestId("commentEdit.facts.sensitive.action"));
    return {
      async read() {
        answer();
        await settled();
      },
      async signedInput() {
        await pressSave();
        await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
        expect(sent).toHaveLength(1);
        return sent[0]!;
      },
    };
  }
  const type = (value: string) =>
    fireEvent.change(screen.getByTestId("comment-edit-sensitive-reason"), { target: { value } });
  const done = () => fireEvent.click(screen.getByTestId("comment-edit-sensitive-done"));

  it("a_reason_typed_and_cleared_over_a_read_that_brought_one_signs_none", async () => {
    const { read, signedInput } = await openedBeforeTheRead();
    await read();
    type("A wound.");
    type("");
    done();
    expect(await signedInput()).toMatchObject({ sensitive: true, sensitiveReason: null });
  });

  it("a_reason_typed_and_cleared_before_the_read_answers_signs_none", async () => {
    const { read, signedInput } = await openedBeforeTheRead();
    type("A wound.");
    type("");
    done();
    await read();
    expect(await signedInput()).toMatchObject({ sensitive: true, sensitiveReason: null });
  });

  it("a_reason_typed_in_a_sheet_dismissed_is_no_reason_of_the_next_opening", async () => {
    const { read, signedInput } = await openedBeforeTheRead();
    type("A wound.");
    act(() => screen.getByTestId<HTMLDialogElement>("comment-edit-sensitive-sheet").close());
    await waitFor(() => expect(screen.getByTestId("comment-edit-sensitive-sheet")).not.toHaveAttribute("open"));
    fireEvent.click(screen.getByTestId("commentEdit.facts.sensitive.action"));
    await read();
    // The field stands as it opened, never touched: the stored reason stays.
    done();
    expect(await signedInput()).toMatchObject({ sensitive: true, sensitiveReason: "A dead seabird." });
  });
});

// CommentEdit.md:137, :139, NetworkError.md:7, :11: a signing that breaks off on this
// device ends in the edit's fault, never in a commit that signs for good.
describe("CommentEditor — a signing that throws", () => {
  const THROWN = "store full: seed-looking-text";
  let warn: MockInstance<typeof console.warn>;
  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  /** An edit whose signing throws; the server says `state` of its write. */
  function throwing(state: Parameters<typeof stagedWriteState>[0]) {
    const sent: Record<string, unknown>[] = [];
    prepared((input) => sent.push(input));
    server.use(stagedWriteState(state));
    const signAgain = vi.fn(async (ids: readonly string[]) =>
      ids.map((id) => ({ kind: "done" as const, id, state: "RELAYING" as const })),
    );
    const signStaged = vi.fn(async (): Promise<WriteResult> => {
      throw new Error(THROWN);
    });
    const { onSigned } = draw(comment([media("m1")]), fakeWriteSigner({ signStaged, signAgain }));
    return { sent, signAgain, signStaged, onSigned };
  }
  async function pressed() {
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
    await pressSave();
  }
  async function readsTheFaultAndRetrySignsTheSame(edit: ReturnType<typeof throwing>) {
    await screen.findByText("That didn't go through. Try again.");
    expect(screen.getByTestId("commentEdit.header.leave")).toHaveAttribute("aria-label", "Leave — the edit is discarded");
    expect(screen.getByTestId("comment-edit-fields")).not.toHaveAttribute("inert");
    // Said once in the console, by its kind and never its words.
    expect(warn.mock.calls.flat().join("\n")).toContain("(Error)");
    expect(warn.mock.calls.flat().join("\n")).not.toContain(THROWN);
    fireEvent.click(screen.getByTestId("commentEdit.fault.retry"));
    await waitFor(() => expect(edit.onSigned).toHaveBeenCalledTimes(1));
    expect(edit.signAgain).toHaveBeenCalledWith(["w-edit"], expect.anything());
    expect(edit.signStaged).toHaveBeenCalledTimes(1);
    expect(edit.sent).toHaveLength(1);
  }

  it("a_signing_that_throws_at_the_press_reads_the_fault_and_retry_signs_the_same_edit", async () => {
    const edit = throwing("AWAITING_PRE_SIGN");
    await pressed();
    await readsTheFaultAndRetrySignsTheSame(edit);
  });

  it("a_signing_that_throws_after_a_held_press_reads_the_fault_and_retry_signs_the_same_edit", async () => {
    const bytes = uploads();
    const edit = throwing("AWAITING_PRE_SIGN");
    await pickInto("comment-edit-media-input", [picture("a.jpg")]);
    await pressSave();
    await bytes.answer("land");
    await readsTheFaultAndRetrySignsTheSame(edit);
    expect(edit.sent.map(mediaIds)).toEqual([["m1", "up-0"]]);
  });

  it("a_signing_that_throws_once_its_approval_was_taken_closes_as_a_signed_edit", async () => {
    const { sent, onSigned } = throwing("RELAYING");
    await pressed();
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    expect(sent).toHaveLength(1);
  });

  it("a_signing_that_throws_while_its_approval_is_unconfirmed_reads_no_word_back", async () => {
    const { onSigned } = throwing("APPROVAL_UNCONFIRMED");
    await pressed();
    await screen.findByText("Can't reach the server — this may or may not have gone through.");
    expect(screen.getByTestId("commentEdit.header.leave")).toHaveAttribute("aria-label", "Close");
    expect(screen.getByTestId("comment-edit-fields")).toHaveAttribute("inert");
    expect(onSigned).not.toHaveBeenCalled();
  });
});

// SignOutConfirm.md:41, and with nobody signed in too (jakob 2026-12-30,
// question 10): the next person at a shared browser may be another one.
describe("CommentEditor — what a press answered, with nobody signed in", () => {
  const A = "acct-1";
  const B = "acct-2";

  /** The tab as a page that stands keeps it: the first account's, whoever is active since. */
  const APage = ({ children }: { children: ReactNode }) => <TabOpenerContext value={A}>{children}</TabOpenerContext>;
  /** The tab at the sign-in screen, under an edit opened from a card: whoever is active, nobody too. */
  const TheSignIn = ({ children }: { children: ReactNode }) => (
    <TabOpenerContext value={useActiveAccountId()}>{children}</TabOpenerContext>
  );
  const TABS = { a_page: APage, the_sign_in: TheSignIn };

  const refused = (code: string) => ({
    node: null,
    writes: [],
    userErrors: [{ __typename: "UserError", code, field: null, message: "no" }],
  });
  const staged = (...ids: string[]) => ({
    writes: ids.map((id) => ({
      __typename: "PreparedWrite",
      id,
      family: "TAG",
      canonicalProposal: "cHJvcG9zYWw=",
      gcAfterEpochs: 8,
    })),
    userErrors: [],
  });

  async function tag() {
    fireEvent.click(await screen.findByTestId("commentEdit.tags.add"));
    fireEvent.change(await screen.findByRole("searchbox", { name: "Name a tag" }), { target: { value: "tidepools" } });
    fireEvent.click(await screen.findByTestId(byNode("tagPicker.tag", "tidepools")));
    fireEvent.click(screen.getByTestId(byNode("tagPicker.done")));
  }
  async function citation() {
    server.use(citable("p-cited"));
    fireEvent.click(await screen.findByTestId("commentEdit.references.add"));
    fireEvent.change(await screen.findByRole("searchbox", { name: "Cite something" }), { target: { value: "fold" } });
    fireEvent.click(await screen.findByTestId(byNode("referencePicker.result", "1")));
    fireEvent.click(screen.getByTestId(byNode("referencePicker.done")));
  }
  async function words() {
    fireEvent.change(await screen.findByTestId("commentEdit.words.input"), { target: { value: "New words." } });
  }

  const PREPARES = {
    tag: [tag, "PrepareTag", "prepareTag", "PreparePayload"],
    citation: [citation, "PrepareReference", "prepareReference", "PreparePayload"],
    words: [words, "PrepareCommentEdit", "prepareCommentEdit", "PrepareContentPayload"],
  } as const;

  /** What was changed, what its prepare answers (null: nothing), and where that is said. */
  const ANSWERS: readonly (readonly [string, keyof typeof PREPARES, object | null, () => HTMLElement | null])[] = [
    ["no_answer", "tag", null, () => screen.queryByText("That didn't send. Try again.")],
    ["not_through", "tag", refused("INTERNAL"), () => screen.queryByText("That didn't go through. Try again.")],
    ["the_write_rules_fault", "tag", refused("WRITE_RULE_FAILED"), () => screen.queryByTestId("comment-edit-write-rule")],
    ["a_tags_error", "tag", refused("NOT_FOUND"), () => screen.queryByText(/isn't there any more/)],
    ["a_citations_error", "citation", refused("NOT_FOUND"), () => screen.queryByText(/isn't there any more/)],
    ["the_refusal", "words", refused("NOT_FOUND"), () => screen.queryByTestId("comment-edit-refused")],
    ["another_count", "tag", staged("w1", "w2"), () => screen.queryByText(/The count changed while you were editing/)],
    // The prepare is taken; its signing gets no word back.
    [
      "no_word_back",
      "tag",
      staged("w1"),
      () => screen.queryByText("Can't reach the server — this may or may not have gone through."),
    ],
  ];

  /** A's edit, pressed once; `meanwhile` runs before the answer comes. Says what was prepared. */
  async function pressedAsA(
    what: keyof typeof PREPARES,
    answer: object | null,
    { tab = "a_page", meanwhile = () => {} }: { tab?: keyof typeof TABS; meanwhile?: () => void } = {},
  ) {
    const [change, operation, field, payload] = PREPARES[what];
    const asked: string[] = [];
    server.use(
      gqlLink.mutation("RefreshSession", () => HttpResponse.error()),
      gqlLink.mutation(operation, () => {
        asked.push(operation);
        meanwhile();
        return answer === null
          ? HttpResponse.error()
          : HttpResponse.json({ data: { [field]: { __typename: payload, ...answer } } });
      }),
    );
    const sign = vi.fn(async (writes: readonly { id: string }[]): Promise<WriteResult[]> =>
      writes.map(({ id }) => ({
        kind: "refused",
        id,
        errors: [{ code: "APPROVAL_OUTCOME_UNKNOWN", message: "", field: null }],
      })),
    );
    const onLeave = vi.fn();
    const onSigned = vi.fn();
    const Tab = TABS[tab];
    renderWithProviders(
      <Tab>
        <CommentEditor
          store={fakeIdentityStore({ keyOnDevice: true })}
          comment={comment()}
          parentId={null}
          postId="p1"
          targetLabel="The long way home"
          onLeave={onLeave}
          onSigned={onSigned}
          onRemoved={vi.fn()}
        />
      </Tab>,
      { store: signedInStore(), writeSigner: fakeWriteSigner({ sign }) },
    );
    await change();
    await pressSave();
    await waitFor(() => expect(asked).toHaveLength(1));
    /** Nothing was sent, left or closed by a change of account alone. */
    const nothingMore = () => {
      expect(asked).toEqual([operation]);
      expect(sign.mock.calls.length).toBeLessThanOrEqual(1);
      expect(onLeave).not.toHaveBeenCalled();
      expect(onSigned).not.toHaveBeenCalled();
    };
    return { nothingMore };
  }
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 80)));

  describe.each(["a_page", "the_sign_in"] as const)("the tab at %s", (tab) => {
    it.each(ANSWERS)("%s_is_hidden_and_there_again_once_its_account_is_back", async (_name, what, answer, said) => {
      const { nothingMore } = await pressedAsA(what, answer, { tab });
      await waitFor(() => expect(said()).toBeInTheDocument());
      signOutInAnotherTab();
      expect(said()).toBeNull();
      await settle();
      expect(said()).toBeNull();
      switchInAnotherTab(A);
      expect(said()).toBeInTheDocument();
      nothingMore();
    });
  });

  it.each(ANSWERS)("%s_that_comes_once_nobody_is_signed_in_waits_unsaid", async (name, what, answer, said) => {
    const { nothingMore } = await pressedAsA(what, answer, { meanwhile: signOutInAnotherTab });
    await settle();
    // Whatever the edit has to say of the press, not this line alone.
    expect(said()).toBeNull();
    expect(screen.queryByTestId("comment-edit-failed")).toBeNull();
    switchInAnotherTab(A);
    // A batch prepared over the change was never signed: it reads that nothing went out.
    const back = name === "no_word_back" ? screen.queryByText("That didn't send. Try again.") : said();
    expect(back).toBeInTheDocument();
    nothingMore();
  });

  it("the_line_is_there_again_at_a_return_no_word_came_of", async () => {
    const [, what, answer, said] = ANSWERS[0]!;
    await pressedAsA(what, answer);
    await waitFor(() => expect(said()).toBeInTheDocument());
    signOutInAnotherTab();
    expect(said()).toBeNull();
    writeFromAnotherTab(A);
    fireEvent.focus(window);
    expect(said()).toBeInTheDocument();
  });

  // Controls: green before nobody was a case of its own.
  it.each(ANSWERS)("control_%s_is_hidden_from_another_account", async (_name, what, answer, said) => {
    const { nothingMore } = await pressedAsA(what, answer);
    await waitFor(() => expect(said()).toBeInTheDocument());
    switchInAnotherTab(B);
    expect(said()).toBeNull();
    signOutInAnotherTab();
    switchInAnotherTab(B);
    expect(said()).toBeNull();
    switchInAnotherTab(A);
    expect(said()).toBeInTheDocument();
    nothingMore();
  });

  it.each(ANSWERS)("control_%s_stays_while_its_account_does", async (_name, what, answer, said) => {
    const { nothingMore } = await pressedAsA(what, answer);
    await waitFor(() => expect(said()).toBeInTheDocument());
    fireEvent.focus(window);
    await settle();
    expect(said()).toBeInTheDocument();
    nothingMore();
  });
});
