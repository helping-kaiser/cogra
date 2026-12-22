import { describe, expect, it } from "vitest";

import { PUBLIC_DOMAIN } from "@/lib/license";
import { newReferenceDraft } from "@/lib/references/draft";
import { COMMENT_ATTACHMENT_CAP, commentAttachmentClaims } from "./comment-media";
import {
  advanceGate,
  COMMENT_BODY_MAX_CHARS,
  commentBodyProblem,
  DEFAULT_REPLY_STANCE,
  emptyReply,
  nextStep,
  previousStep,
  replyActLabel,
  replyReducer,
  replySummary,
  sealClosed,
  sealGate,
  sealLimited,
  sealUploads,
  signedActions,
  type ReplyAction,
  type ReplyState,
  type ReplyTarget,
} from "./reply-wizard";
import { effectiveCover, SENSITIVE_REASON_MAX_CHARS } from "./wizard";

const POST_TARGET: ReplyTarget = {
  id: "post-1",
  kind: "post",
  label: "The long way home",
  authorHandle: "ada",
  authorName: "Ada Okonkwo",
  avatarUrl: null,
  snippet: "The light does something at the third headland…",
};

const COMMENT_TARGET: ReplyTarget = {
  ...POST_TARGET,
  id: "comment-1",
  kind: "comment",
  label: "Tobias Lindqvist",
  authorHandle: "tobias",
  authorName: "Tobias Lindqvist",
  snippet: "That stretch after the second bend…",
};

function reduce(state: ReplyState, ...actions: readonly ReplyAction[]): ReplyState {
  return actions.reduce(replyReducer, state);
}

function withWords(words = "Something worth saying."): ReplyState {
  return reduce(emptyReply(POST_TARGET), { type: "words", words });
}

function picked(count: number): readonly { id: string; file: Blob }[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `asset-${index}`,
    file: new Blob(["x"], { type: "image/jpeg" }),
  }));
}

describe("emptyReply", () => {
  it("opens on the composer, pinned to what it answers", () => {
    const state = emptyReply(POST_TARGET);
    expect(state.step).toBe("compose");
    expect(state.target).toEqual(POST_TARGET);
  });

  it("starts at the policy stance the seal shows before anyone opens the pad", () => {
    expect(emptyReply(POST_TARGET).stance).toEqual({ pDirected: 0.1, pInterest: 0.1 });
    expect(DEFAULT_REPLY_STANCE).toEqual({ pDirected: 0.1, pInterest: 0.1 });
  });

  it("starts with no pictures, no topics, no citations and the default license", () => {
    const state = emptyReply(POST_TARGET);
    expect(state.media).toEqual([]);
    expect(state.tags).toEqual([]);
    expect(state.references).toEqual([]);
    expect(state.license).toEqual(PUBLIC_DOMAIN);
  });
});

describe("the two stages", () => {
  it("runs composer then seal, and the seal is the end of the sequence", () => {
    const composer = withWords();
    expect(nextStep(composer)).toBe("seal");
    const seal = replyReducer(composer, { type: "advance" });
    expect(seal.step).toBe("seal");
    expect(nextStep(seal)).toBeNull();
  });

  it("has nothing before the composer — the arrow leaves for the thread", () => {
    expect(previousStep(emptyReply(POST_TARGET))).toBeNull();
  });

  it("steps back to the composer from the seal", () => {
    const seal = reduce(withWords(), { type: "advance" });
    expect(replyReducer(seal, { type: "back" }).step).toBe("compose");
  });
});

describe("commentBodyProblem", () => {
  it("is quiet at the cap and speaks past it", () => {
    expect(commentBodyProblem("x".repeat(COMMENT_BODY_MAX_CHARS))).toBeNull();
    expect(commentBodyProblem("x".repeat(COMMENT_BODY_MAX_CHARS + 1))).toBe("A comment is at most 2,000 characters.");
  });
});

describe("the gate", () => {
  it("refuses a wordless comment — the words are the mandatory half", () => {
    const gate = advanceGate(emptyReply(POST_TARGET));
    expect(gate.ok).toBe(false);
    expect(gate.ok === false && gate.reason).toBe("A comment needs words.");
  });

  it("refuses whitespace as words", () => {
    expect(advanceGate(withWords("   \n  ")).ok).toBe(false);
  });

  it("lets words alone through — the pictures are the optional half", () => {
    expect(advanceGate(withWords()).ok).toBe(true);
  });

  // Scalar values, as every other cap in the compose lanes: the astral
  // fixture is the whole point — `.length` would read it as double and
  // refuse words the server takes.
  it("refuses words past the cap, counting scalar values and not code units", () => {
    const atCap = withWords("é".repeat(COMMENT_BODY_MAX_CHARS));
    expect(advanceGate(atCap).ok).toBe(true);

    const astralAtCap = withWords("🧂".repeat(COMMENT_BODY_MAX_CHARS));
    expect(astralAtCap.words.length).toBe(2 * COMMENT_BODY_MAX_CHARS);
    expect(advanceGate(astralAtCap).ok).toBe(true);

    const over = withWords("x".repeat(COMMENT_BODY_MAX_CHARS + 1));
    const blocked = advanceGate(over);
    expect(blocked.ok).toBe(false);
    expect(blocked.ok === false && blocked.reason).toBe("A comment is at most 2,000 characters.");
    // The seal is the boundary the server sees, so it refuses it too.
    expect(sealGate(over).ok).toBe(false);
  });

  // The reason is entered on the seal itself, so the seal is the only place
  // this cap is checked — and only while the mark is on, exactly as the post
  // wizard's own sealGate: a leftover reason from a mark switched back off is
  // never sent, so it must not hold the seal shut.
  it("refuses an over-length sensitive reason only while marked", () => {
    const withReason = (sensitive: boolean, reason: string) =>
      reduce(withWords(), { type: "sensitive", sensitive }, { type: "sensitiveReason", reason });

    const over = withReason(true, "x".repeat(SENSITIVE_REASON_MAX_CHARS + 1));
    const blocked = sealGate(over);
    expect(blocked.ok).toBe(false);
    expect(blocked.ok === false && blocked.reason).toBe("A reason is at most 140 characters.");

    const unmarked = withReason(false, "x".repeat(SENSITIVE_REASON_MAX_CHARS + 1));
    expect(sealGate(unmarked).ok).toBe(true);
  });

  // ReplyPicturesWeb's Next leads to the seal OR to the gated seal, so the
  // waiting belongs on the seal and never on the composer.
  it("does not hold the composer for uploads — the seal shows that wait", () => {
    const state = reduce(withWords(), { type: "pick", assets: picked(1) });
    expect(advanceGate(state).ok).toBe(true);
    expect(sealGate(state).ok).toBe(false);
  });

  it("holds the seal while a picture is still on its way", () => {
    const state = reduce(withWords(), { type: "pick", assets: picked(1) });
    const gate = sealGate(state);
    expect(gate.ok).toBe(false);
    expect(gate.ok === false && gate.reason).toBe("One picture is still uploading.");
  });

  it("opens once every picture has landed", () => {
    const state = reduce(
      withWords(),
      { type: "pick", assets: picked(1) },
      { type: "upload", id: "asset-0", upload: { kind: "done", mediaId: "m1" } },
    );
    expect(sealGate(state).ok).toBe(true);
  });

  it("names a failed upload rather than refusing silently", () => {
    const state = reduce(
      withWords(),
      { type: "pick", assets: picked(1) },
      {
        type: "upload",
        id: "asset-0",
        upload: { kind: "failed", message: "no", retryable: true },
      },
    );
    const gate = sealGate(state);
    expect(gate.ok === false && gate.reason).toBe("One picture didn't upload.");
  });

  it("advances and seals a video reply with no cover chosen", () => {
    // jakob, 2026-09-10, "nothing blocks you to go without a cover" — the
    // post wizard's ruling was unqualified, so it reaches this comment-scale
    // gate too. advanceGate never checked the cover to begin with (a reply
    // has no separate cover screen); this asserts sealGate — the one place
    // that used to wall on a null cover — no longer does either.
    const withVideo = reduce(withWords(), {
      type: "pick",
      assets: [{ id: "v0", file: new Blob(["v"], { type: "video/mp4" }), kind: "video" }],
    });
    expect(withVideo.cover).toBeNull();
    expect(advanceGate(withVideo).ok).toBe(true);

    const uploaded = replyReducer(withVideo, {
      type: "upload",
      id: "v0",
      upload: { kind: "done", mediaId: "m-v0" },
    });
    expect(sealGate(uploaded).ok).toBe(true);
  });
});

// The feed-video rulings, 2026-09-23, applied to the reply composer exactly
// as to the post wizard: a video that reaches upload with no chosen cover
// gets its own frame 1 uploaded silently, through the same leg. A failed
// attempt reads as none at all, and a chosen cover always wins over it.
describe("the silent auto-cover", () => {
  function withVideo(): ReplyState {
    return reduce(withWords(), {
      type: "pick",
      assets: [{ id: "v0", file: new Blob(["v"], { type: "video/mp4" }), kind: "video" }],
    });
  }

  function autoChosen(): ReplyAction {
    return {
      type: "autoCover",
      cover: {
        id: "auto0",
        file: new Blob(["f"], { type: "image/png" }),
        frame: 0,
        upload: { kind: "waiting" },
      },
    };
  }

  it("lets a chosen cover win over the silent one", () => {
    const state = reduce(withVideo(), autoChosen(), {
      type: "cover",
      cover: { id: "c0", file: new Blob(["c"]), frame: 0, upload: { kind: "waiting" } },
    });
    expect(effectiveCover(state.cover, state.autoCover)).toBe(state.cover);
  });

  it("sends a chosen cover as CHOSEN, never as taken, even over a silent one waiting behind it", () => {
    const state = reduce(
      withVideo(),
      autoChosen(),
      {
        type: "cover",
        cover: { id: "c0", file: new Blob(["c"]), frame: 0, upload: { kind: "waiting" } },
      },
      { type: "upload", id: "v0", upload: { kind: "done", mediaId: "m-v0" } },
      { type: "coverUpload", upload: { kind: "done", mediaId: "m-c0" } },
    );
    expect(commentAttachmentClaims(state.media, state.cover, state.autoCover)).toEqual([
      { mediaId: "m-v0", altText: null, coverMediaId: "m-c0", coverTaken: false },
    ]);
  });

  it("counts a pending auto-cover among the uploads the seal waits for", () => {
    const state = reduce(withVideo(), autoChosen(), {
      type: "upload",
      id: "v0",
      upload: { kind: "done", mediaId: "m-v0" },
    });
    const gate = sealGate(state);
    expect(gate.ok === false && gate.reason).toBe("The video is still uploading.");
    // Unresolved either way: signing now would name no poster for a clip
    // whose still might land a moment later.
    expect(commentAttachmentClaims(state.media, state.cover, state.autoCover)).toBeNull();

    const done = reduce(state, {
      type: "autoCoverUpload",
      upload: { kind: "done", mediaId: "m-auto0" },
    });
    expect(sealGate(done).ok).toBe(true);
    // No author choice at all — the silent leg alone supplied it, so the
    // contract's `coverTaken` must say TAKEN.
    expect(commentAttachmentClaims(done.media, done.cover, done.autoCover)).toEqual([
      { mediaId: "m-v0", altText: null, coverMediaId: "m-auto0", coverTaken: true },
    ]);
  });

  it("treats a failed auto-cover as none at all, not as a refusal to report", () => {
    const state = reduce(withVideo(), autoChosen(), {
      type: "upload",
      id: "v0",
      upload: { kind: "done", mediaId: "m-v0" },
    });
    const failed = reduce(state, {
      type: "autoCoverUpload",
      upload: { kind: "failed", message: "nope", retryable: true },
    });
    // Ships exactly as a comment's clip that never had a cover at all.
    expect(sealGate(failed).ok).toBe(true);
    expect(commentAttachmentClaims(failed.media, failed.cover, failed.autoCover)).toEqual([
      { mediaId: "m-v0", altText: null, coverMediaId: null, coverTaken: false },
    ]);
  });

  it("takes the silent face with the clip when the clip is removed", () => {
    const state = reduce(withVideo(), autoChosen(), { type: "unpick", id: "v0" });
    expect(state.autoCover).toBeNull();
  });
});

describe("advancing", () => {
  it("refuses to leave a composer the gate is holding", () => {
    const state = replyReducer(emptyReply(POST_TARGET), { type: "advance" });
    expect(state.step).toBe("compose");
  });
});

describe("the pictures", () => {
  it("takes picks into the tray", () => {
    const state = reduce(withWords(), { type: "pick", assets: picked(2) });
    expect(state.media).toHaveLength(2);
  });

  it("stops at four — the cap is a comment's, not a post's", () => {
    const state = reduce(withWords(), { type: "pick", assets: picked(6) });
    expect(state.media).toHaveLength(COMMENT_ATTACHMENT_CAP);
  });

  it("drops the one whose × was pressed", () => {
    const state = reduce(
      withWords(),
      { type: "pick", assets: picked(2) },
      { type: "unpick", id: "asset-0" },
    );
    expect(state.media.map((asset) => asset.id)).toEqual(["asset-1"]);
  });

  it("keeps each picture's own description", () => {
    const state = reduce(
      withWords(),
      { type: "pick", assets: picked(2) },
      { type: "altText", id: "asset-1", altText: "A film camera" },
    );
    expect(state.media[0]?.altText).toBe("");
    expect(state.media[1]?.altText).toBe("A film camera");
  });
});

describe("the stance", () => {
  it("takes the pad's pick", () => {
    const state = replyReducer(withWords(), {
      type: "stance",
      stance: { pDirected: -0.4, pInterest: 0.6 },
    });
    expect(state.stance).toEqual({ pDirected: -0.4, pInterest: 0.6 });
  });

  it("clamps to the contract's closed interval rather than trusting the caller", () => {
    const state = replyReducer(withWords(), {
      type: "stance",
      stance: { pDirected: 4, pInterest: -9 },
    });
    expect(state.stance).toEqual({ pDirected: 1, pInterest: -1 });
  });
});

describe("what it signs", () => {
  it("counts the comment alone as one act", () => {
    expect(signedActions(withWords())).toBe(1);
  });

  it("counts a topic and a citation as their own acts", () => {
    const state = reduce(
      withWords(),
      { type: "tags", tags: [{ name: "coastroad", relevance: 1, confidence: 1 }] },
      {
        type: "references",
        references: [
          newReferenceDraft("post-2", { kind: "Post", label: "Salt maps", href: "/posts/post-2" }),
        ],
      },
    );
    expect(signedActions(state)).toBe(3);
  });

  it("counts pictures as no acts at all — attaching mints nothing", () => {
    const state = reduce(withWords(), { type: "pick", assets: picked(4) });
    expect(signedActions(state)).toBe(1);
  });
});

describe("the seal's words", () => {
  it("says what is answered and how long the answer is", () => {
    expect(replySummary(withWords("Four"))).toBe('Reply to "The long way home" — 4 characters.');
  });

  it("counts one character without pluralising", () => {
    expect(replySummary(withWords("x"))).toBe('Reply to "The long way home" — 1 character.');
  });

  it("counts the trimmed words, not the whitespace around them", () => {
    expect(replySummary(withWords("  abc  "))).toBe(
      'Reply to "The long way home" — 3 characters.',
    );
  });

  it("ReplySealComment.md:3 reads back Reply to @tobias when the reply answers a comment", () => {
    expect(replySummary({ ...emptyReply(COMMENT_TARGET), words: "Four" })).toBe(
      "Reply to @tobias — 4 characters.",
    );
  });

  it("names the post it answers on the acts row", () => {
    expect(replyActLabel(POST_TARGET)).toBe("Reply to @ada's post");
  });

  it("names the comment it answers when the reply was pre-targeted", () => {
    expect(replyActLabel(COMMENT_TARGET)).toBe("Reply to @tobias's comment");
  });
});

// THE SEAL'S GATE AS THE BOARDS READ IT (ReplySealUploading.md:3-7,
// ReplySealUploadFailed.md:3-9): a wait never closes the commit; a failure,
// or anything the seal refuses before the wait, does.
describe("sealUploads and sealClosed", () => {
  const uploading = () => reduce(withWords(), { type: "pick", assets: picked(2) }, {
    type: "upload",
    id: "asset-0",
    upload: { kind: "done", mediaId: "m1" },
  });

  it("counts the pictures still moving, and leaves the commit open while they do", () => {
    const state = uploading();
    expect(sealUploads(state)).toEqual({ pending: 1, failed: 0, done: 1, total: 2, video: false, refused: false });
    expect(sealClosed(state)).toBeNull();
  });

  it("closes the commit on a failed picture, in the gate's own words", () => {
    const state = reduce(uploading(), {
      type: "upload",
      id: "asset-1",
      upload: { kind: "failed", message: "no", retryable: true },
    });
    expect(sealUploads(state)).toMatchObject({ pending: 0, failed: 1, refused: false });
    expect(sealClosed(state)).toBe("One picture didn't upload.");
  });

  // ReplySealUploadFailed.md (round 88 lane E, jakob 2026-12-16, point 25): the
  // gate reads the limit sentence where the server's RATE_LIMITED refused it.
  it("reply_seal_upload_failed_md_reads_limited_only_when_the_limit_refused_the_upload", () => {
    const limited = reduce(uploading(), {
      type: "upload",
      id: "asset-1",
      upload: { kind: "failed", message: "no", retryable: true, limited: true },
    });
    expect(sealLimited(limited)).toBe(true);
    const plain = reduce(uploading(), {
      type: "upload",
      id: "asset-1",
      upload: { kind: "failed", message: "no", retryable: true },
    });
    expect(sealLimited(plain)).toBe(false);
    expect(sealLimited(uploading())).toBe(false);
  });

  it("reads the gate as refused only when no failure can be retried", () => {
    const state = reduce(uploading(), {
      type: "upload",
      id: "asset-1",
      upload: { kind: "failed", message: "One picture didn't upload.", retryable: false },
    });
    expect(sealUploads(state)).toMatchObject({ failed: 1, refused: true });
  });

  it("still closes the commit for a refusal that comes before the wait", () => {
    const state = reduce(
      uploading(),
      { type: "sensitive", sensitive: true },
      { type: "sensitiveReason", reason: "x".repeat(SENSITIVE_REASON_MAX_CHARS + 1) },
    );
    expect(sealClosed(state)).toBe("A reason is at most 140 characters.");
  });

  it("reads a clip as one thing to wait for, naming the video", () => {
    const state = reduce(withWords(), {
      type: "pick",
      assets: [{ id: "clip", file: new Blob(["x"], { type: "video/mp4" }), kind: "video" }],
    });
    expect(sealUploads(state)).toEqual({ pending: 1, failed: 0, done: 0, total: 1, video: true, refused: false });
    expect(sealClosed(state)).toBeNull();
  });

  it("opens with nothing to wait for", () => {
    expect(sealUploads(withWords())).toEqual({ pending: 0, failed: 0, done: 0, total: 0, video: false, refused: false });
    expect(sealClosed(withWords())).toBeNull();
  });
});
