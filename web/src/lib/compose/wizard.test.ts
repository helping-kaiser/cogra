// The wizard's every branch, exercised on the model rather than through five
// screens. What is worth breaking here is not the happy path: it is the reader
// who changes their mind mid-flow, the eleventh picture, the upload that fails
// after four succeed, and the seal reached while bytes are still moving.

import { describe, expect, it } from "vitest";

import { CENTERED } from "@/lib/ui2/media/crop";
import { PUBLIC_DOMAIN } from "@/lib/license";
import { NOT_A_RETRY_LIMIT_LINE } from "@/lib/ui2/task-page";
import {
  allLimited,
  UPLOAD_LIMITED,
  advanceGate,
  attachmentClaims,
  BODY_MAX_CHARS,
  bodyContent,
  bodyGate,
  DESCRIPTION_MAX_CHARS,
  descriptionContent,
  detailsGate,
  effectiveCover,
  emptyWizard,
  isVerticalClip,
  nextStep,
  POST_ATTACHMENT_CAP,
  previousStep,
  sealGate,
  SENSITIVE_REASON_MAX_CHARS,
  signedActions,
  skipsCoverStep,
  stepIndex,
  stepsFor,
  TITLE_MAX_CHARS,
  uploadsFailed,
  uploadsPending,
  wizardReducer,
  type WizardAction,
  type WizardState,
} from "./wizard";

const bytes = (n: number) => new Blob([new Uint8Array(n) as BlobPart]);

/** The gallery these ids make, undescribed — the default in these fixtures. */
const claims = (...mediaIds: readonly string[]) =>
  mediaIds.map((mediaId) => ({ mediaId, altText: null, coverMediaId: null, coverTaken: null }));

function run(state: WizardState, ...actions: readonly WizardAction[]): WizardState {
  return actions.reduce(wizardReducer, state);
}

function picks(count: number): WizardAction {
  return {
    type: "pick",
    assets: Array.from({ length: count }, (_, i) => ({ id: `a${i}`, file: bytes(8) })),
  };
}

function picksVideo(id = "v0"): WizardAction {
  return { type: "pick", assets: [{ id, file: bytes(64), kind: "video" }] };
}

/** A settled face, so a video draft can be walked past the cover gate. */
function chosen(frame = 0): WizardAction {
  return {
    type: "cover",
    cover: { id: "c0", file: bytes(4), frame, upload: { kind: "waiting" } },
  };
}

/** The silent frame-1 fallback, mirroring `chosen` but via the auto path. */
function autoChosen(): WizardAction {
  return {
    type: "autoCover",
    cover: { id: "auto0", file: bytes(4), frame: 0, upload: { kind: "waiting" } },
  };
}

function uploaded(state: WizardState): WizardState {
  return state.assets.reduce(
    (acc, asset) =>
      wizardReducer(acc, {
        type: "upload",
        id: asset.id,
        upload: { kind: "done", mediaId: `m-${asset.id}` },
      }),
    state,
  );
}

describe("the step sequence", () => {
  it("skips the crop screen for a words post", () => {
    expect(stepsFor({ ...emptyWizard(), mode: "words" })).toEqual(["pick", "details", "seal"]);
    expect(stepsFor(emptyWizard())).toEqual(["pick", "crop", "details", "seal"]);
  });

  it("swaps the crop screen for the cover screen on a video post", () => {
    // The graph branches Next at the pick screen — "pictures — the crop"
    // against "a video — its face" — and the crop board draws no video at all.
    const video = run(emptyWizard(), picksVideo());
    expect(stepsFor(video)).toEqual(["pick", "cover", "details", "seal"]);
  });

  it("walks forwards only through gates that open", () => {
    const empty = emptyWizard();
    // Nothing picked: the pick screen holds.
    expect(wizardReducer(empty, { type: "advance" }).step).toBe("pick");

    const withMedia = run(empty, picks(1), { type: "advance" });
    expect(withMedia.step).toBe("crop");
    expect(run(withMedia, { type: "advance" }).step).toBe("details");
    expect(run(withMedia, { type: "advance" }, { type: "advance" }).step).toBe("seal");
  });

  it("stops at the seal, which is signed rather than stepped past", () => {
    const sealed = run(emptyWizard(), picks(1), { type: "goto", step: "seal" });
    expect(nextStep(sealed)).toBeNull();
    expect(wizardReducer(sealed, { type: "advance" }).step).toBe("seal");
  });

  it("has no step before the first, where back leaves the wizard", () => {
    expect(previousStep(emptyWizard())).toBeNull();
    expect(wizardReducer(emptyWizard(), { type: "back" }).step).toBe("pick");
  });

  it("walks back through the mode's own sequence", () => {
    const words = run(emptyWizard(), { type: "mode", mode: "words" }, { type: "goto", step: "seal" });
    // A words post steps back to details, never to a crop screen it never had.
    expect(previousStep(words)).toBe("details");
    expect(run(words, { type: "back" }, { type: "back" }).step).toBe("pick");
  });

  it("starts unmarked, and keeps the reason when the mark is switched off", () => {
    const fresh = emptyWizard();
    expect(fresh.sensitive).toBe(false);
    expect(fresh.sensitiveReason).toBe("");

    const marked = run(
      fresh,
      { type: "sensitive", sensitive: true },
      { type: "sensitiveReason", sensitiveReason: "one rubbing includes a dead seabird" },
    );
    expect(marked.sensitive).toBe(true);

    // Switching off does not throw the words away — an author who toggles back
    // should not have to write them twice. What is SENT is gated on the switch.
    const off = wizardReducer(marked, { type: "sensitive", sensitive: false });
    expect(off.sensitive).toBe(false);
    expect(off.sensitiveReason).toBe("one rubbing includes a dead seabird");
  });

  it("reorders the set, and the first picture is what the cover means", () => {
    const three = run(emptyWizard(), picks(3));
    const moved = wizardReducer(three, { type: "reorder", from: 2, to: 0 });
    expect(moved.assets.map((a) => a.id)).toEqual(["a2", "a0", "a1"]);
  });

  it("carries the focus with the picture that moved, not with its old slot", () => {
    const three = run(emptyWizard(), picks(3), { type: "focus", index: 2 });
    const moved = wizardReducer(three, { type: "reorder", from: 2, to: 0 });
    // The reader was framing a2; they are still framing a2.
    expect(moved.focused).toBe(0);
    expect(moved.assets[moved.focused].id).toBe("a2");
  });

  it("shifts a bystander's focus by one when a picture moves past it", () => {
    const three = run(emptyWizard(), picks(3), { type: "focus", index: 0 });
    const moved = wizardReducer(three, { type: "reorder", from: 2, to: 0 });
    expect(moved.assets[moved.focused].id).toBe("a0");
  });

  it("ignores a reorder that goes nowhere or off the end", () => {
    const three = run(emptyWizard(), picks(3));
    expect(wizardReducer(three, { type: "reorder", from: 1, to: 1 })).toBe(three);
    expect(wizardReducer(three, { type: "reorder", from: 0, to: 9 })).toBe(three);
    expect(wizardReducer(three, { type: "reorder", from: -1, to: 0 })).toBe(three);
  });

  it("steps back ONE stage at a time down the media path", () => {
    // The ruling (jakob 2026-08-31): back steps back one stage — it never jumps
    // to the start and never leaves the wizard from the middle. The draft is
    // kept either way, so there is no cancellation affordance to reach.
    const sealed = run(emptyWizard(), picks(1), { type: "goto", step: "seal" });
    const details = wizardReducer(sealed, { type: "back" });
    expect(details.step).toBe("details");
    const crop = wizardReducer(details, { type: "back" });
    expect(crop.step).toBe("crop");
    const pick = wizardReducer(crop, { type: "back" });
    expect(pick.step).toBe("pick");
    // And the body survives every one of those steps — stepping back is not a
    // discard.
    expect(pick.assets).toHaveLength(1);
    expect(pick.mode).toBe("media");
  });

  it("refuses a goto the mode does not have", () => {
    const words = run(emptyWizard(), { type: "mode", mode: "words" });
    expect(wizardReducer(words, { type: "goto", step: "crop" }).step).toBe("pick");
  });
});

describe("the body XOR", () => {
  it("sends words on a words post and a gallery on a media post, never both", () => {
    const words = run(emptyWizard(), { type: "mode", mode: "words" }, { type: "words", words: "hi" });
    expect(bodyContent(words)).toBe("hi");
    expect(attachmentClaims(words)).toBeNull();

    const media = uploaded(run(emptyWizard(), picks(2)));
    expect(bodyContent(media)).toBeNull();
    expect(attachmentClaims(media)).toEqual(claims("m-a0", "m-a1"));
  });

  it("keeps the inactive side's draft, so a mis-tap loses nothing", () => {
    const both = run(
      emptyWizard(),
      { type: "mode", mode: "words" },
      { type: "words", words: "three weekends at low tide" },
      { type: "mode", mode: "media" },
      picks(1),
    );
    expect(both.words).toBe("three weekends at low tide");
    expect(both.assets).toHaveLength(1);
    // Only the active side is what the post is made of.
    expect(bodyContent(both)).toBeNull();

    const back = wizardReducer(both, { type: "mode", mode: "words" });
    expect(bodyContent(back)).toBe("three weekends at low tide");
    expect(attachmentClaims(back)).toBeNull();
  });

  it("returns to the pick screen when the body changes sides", () => {
    const cropping = run(emptyWizard(), picks(1), { type: "advance" });
    expect(cropping.step).toBe("crop");
    expect(wizardReducer(cropping, { type: "mode", mode: "words" }).step).toBe("pick");
  });

  it("does not move when the mode is set to what it already is", () => {
    const cropping = run(emptyWizard(), picks(1), { type: "advance" });
    expect(wizardReducer(cropping, { type: "mode", mode: "media" })).toBe(cropping);
  });

  it("refuses an empty body on either side", () => {
    expect(bodyGate(emptyWizard()).ok).toBe(false);
    const blank = run(emptyWizard(), { type: "mode", mode: "words" }, { type: "words", words: "   " });
    expect(bodyGate(blank)).toEqual({ ok: false, reason: "The post needs a body." });
  });

  // Scalar values, as every other cap: the astral fixture is the whole point.
  it("refuses a words-mode body past the cap, counting scalar values and not code units", () => {
    const withWords = (words: string) =>
      run(emptyWizard(), { type: "mode", mode: "words" }, { type: "words", words });

    const atCap = withWords("é".repeat(BODY_MAX_CHARS));
    expect(bodyGate(atCap).ok).toBe(true);

    const astralAtCap = withWords("🧂".repeat(BODY_MAX_CHARS));
    expect(astralAtCap.words.length).toBe(2 * BODY_MAX_CHARS);
    expect(bodyGate(astralAtCap).ok).toBe(true);

    const over = withWords("x".repeat(BODY_MAX_CHARS + 1));
    const blocked = bodyGate(over);
    expect(blocked.ok).toBe(false);
    expect(blocked.ok === false && blocked.reason).toBe("A post's words are at most 5,000 characters.");
  });
});

describe("the picker", () => {
  it("stops at the cap rather than letting the seal refuse the batch", () => {
    const full = run(emptyWizard(), picks(POST_ATTACHMENT_CAP + 4));
    expect(full.assets).toHaveLength(POST_ATTACHMENT_CAP);
    expect(bodyGate(full).ok).toBe(true);
  });

  it("takes only what still fits when picking twice", () => {
    const state = run(emptyWizard(), picks(8), {
      type: "pick",
      assets: [
        { id: "x0", file: bytes(1) },
        { id: "x1", file: bytes(1) },
        { id: "x2", file: bytes(1) },
      ],
    });
    expect(state.assets).toHaveLength(10);
    expect(state.assets.map((a) => a.id).slice(-2)).toEqual(["x0", "x1"]);
  });

  it("gives every pick a centred crop and no alt text", () => {
    const state = run(emptyWizard(), picks(1));
    expect(state.assets[0]!.crop).toEqual(CENTERED);
    expect(state.assets[0]!.altText).toBe("");
    expect(state.assets[0]!.upload).toEqual({ kind: "waiting" });
  });

  it("pulls the focus back in range when the focused asset is removed", () => {
    const state = run(emptyWizard(), picks(3), { type: "focus", index: 2 });
    expect(state.focused).toBe(2);
    const fewer = wizardReducer(state, { type: "unpick", id: "a2" });
    expect(fewer.assets).toHaveLength(2);
    expect(fewer.focused).toBe(1);
  });

  it("clamps a focus that points past the end", () => {
    const state = run(emptyWizard(), picks(2), { type: "focus", index: 99 });
    expect(state.focused).toBe(1);
    expect(run(emptyWizard(), { type: "focus", index: 3 }).focused).toBe(0);
  });

  // Round 5: "shape-switch must allow re-framing any section at any ratio". The
  // measured rectangle carries the OLD shape, so keeping it would bake the old
  // shape into the upload. With no stage width to measure against it is
  // dropped, and the cropper measures a fresh one against the original
  // picture. Where the reader had put each picture — the position and the
  // zoom — is theirs and stays.
  it("re-frames every picture against the original when the post's shape changes", () => {
    const framed = run(
      emptyWizard(),
      picks(2),
      {
        type: "crop",
        id: "a1",
        crop: {
          x: 12,
          y: -8,
          zoom: 2,
          area: { x: 0, y: 100, width: 800, height: 1000 },
          areaPercent: { x: 0, y: 10, width: 100, height: 80 },
        },
      },
      { type: "shape", shape: "wide" },
    );
    expect(framed.shape).toBe("wide");
    // BOTH units of the measured rectangle go: they describe the OLD shape's
    // framing, and a preview drawing one of them would draw the wrong section.
    expect(framed.assets[1]!.crop).toEqual({
      x: 12,
      y: -8,
      zoom: 2,
      area: null,
      areaPercent: null,
    });
    expect(framed.assets[0]!.crop.area).toBeNull();
  });

  // The hand test (2026-11-11): "when swapping from tall to square or wide the
  // image shrinks. i would just expect the rectangle/frame to change". A
  // 3000×4000 picture framed at 1× in tall stands 386.25 wide in a 412 frame;
  // a kept zoom would draw it 161.78 wide in wide. The shape changes around it
  // instead: the zoom rises to 2.3875, and the place it stood stays.
  it("keeps each measured picture's scale and position when the shape changes", () => {
    const framed = run(
      emptyWizard(),
      picks(2),
      {
        type: "crop",
        id: "a1",
        crop: {
          x: 10,
          y: -20,
          zoom: 1.2,
          area: { x: 0, y: 250, width: 3000, height: 3750 },
          areaPercent: { x: 0, y: 6.25, width: 100, height: 93.75 },
          on: { stage: 412, frame: 412 },
        },
      },
      { type: "shape", shape: "wide", stageWidth: 412 },
    );
    const crop = framed.assets[1]!.crop;
    expect(crop.zoom).toBe(1.2);
    expect(crop.x).toBe(10);
    expect(crop.y).toBe(-20);
    // Measured again, for the new shape, at the place it kept.
    expect(crop.area).toEqual({ x: 103, y: 1432, width: 2664, height: 1395 });
    // Never measured, so there is no size to keep it at: it stays as it was.
    expect(framed.assets[0]!.crop).toEqual({ x: 0, y: 0, zoom: 1, area: null, areaPercent: null });
  });

  // W-CROP-OFFSTAGE-RESHAPE. The first picture stands on the stage; the second,
  // framed earlier, is off it, so no cropper will measure it again before the
  // upload. Its rectangle is re-measured here for the new shape at the place it
  // kept — what the library measures for that framing on the 412 stage
  // (react-easy-crop 6.2.4 `computeCroppedArea`) — so the upload is never the
  // centred fallback.
  it("re-measures a picture that is off the stage at its kept place under the new shape", () => {
    const framed = run(
      emptyWizard(),
      picks(2),
      {
        type: "crop",
        id: "a1",
        crop: {
          x: 10,
          y: -20,
          zoom: 1.2,
          area: { x: 0, y: 250, width: 3000, height: 3750 },
          areaPercent: { x: 0, y: 6.25, width: 100, height: 93.75 },
          on: { stage: 412, frame: 412 },
        },
      },
      { type: "focus", index: 0 },
      { type: "shape", shape: "wide", stageWidth: 412 },
    );
    expect(framed.focused).toBe(0);
    const crop = framed.assets[1]!.crop;
    expect(crop).toMatchObject({ x: 10, y: -20, zoom: 1.2 });
    expect(crop.area).toEqual({ x: 103, y: 1432, width: 2664, height: 1395 });
    expect(crop.areaPercent!.x).toBeCloseTo(3.4458, 3);
    expect(crop.areaPercent!.y).toBeCloseTo(35.7988, 3);
    expect(crop.areaPercent!.width).toBeCloseTo(88.7978, 3);
    expect(crop.areaPercent!.height).toBeCloseTo(34.8683, 3);
  });

  it("leaves the framing untouched when the shape does not actually change", () => {
    const area = { x: 0, y: 100, width: 800, height: 1000 };
    const framed = run(
      emptyWizard(),
      picks(1),
      { type: "crop", id: "a0", crop: { x: 1, y: 2, zoom: 2, area, areaPercent: null } },
      { type: "shape", shape: "tall" },
    );
    expect(framed.assets[0]!.crop.area).toEqual(area);
  });
});

describe("the uploads", () => {
  it("blocks the seal while bytes are still moving, and says how many", () => {
    const state = run(emptyWizard(), picks(3), {
      type: "upload",
      id: "a0",
      upload: { kind: "done", mediaId: "m0" },
    });
    expect(uploadsPending(state)).toBe(2);
    expect(sealGate(state)).toEqual({ ok: false, reason: "2 pictures are still uploading." });

    const nearly = wizardReducer(state, {
      type: "upload",
      id: "a1",
      upload: { kind: "uploading" },
    });
    expect(sealGate(nearly)).toEqual({ ok: false, reason: "2 pictures are still uploading." });
  });

  // jakob's ruling: the seal waits for media to be READY to sign, not merely
  // uploaded — a still-PROCESSING asset (the fallback-browser-original re-encode)
  // counts exactly as an in-flight upload does, everywhere the count is read.
  it("counts a still-processing asset as pending, not done", () => {
    const state = run(
      emptyWizard(),
      picks(2),
      { type: "upload", id: "a0", upload: { kind: "done", mediaId: "m0" } },
      { type: "upload", id: "a1", upload: { kind: "processing", mediaId: "m1" } },
    );
    expect(uploadsPending(state)).toBe(1);
    expect(sealGate(state)).toEqual({ ok: false, reason: "One picture is still uploading." });
  });

  it("reports a failure ahead of a wait, because only one of them is actionable", () => {
    const state = run(
      emptyWizard(),
      picks(2),
      { type: "upload", id: "a0", upload: { kind: "failed", message: "gone", retryable: true } },
      { type: "upload", id: "a1", upload: { kind: "encoding" } },
    );
    expect(uploadsFailed(state)).toBe(1);
    expect(sealGate(state)).toEqual({ ok: false, reason: "One picture didn't upload." });
  });

  it("opens the seal once every asset has an id, and closes it again on a retry", () => {
    const done = uploaded(run(emptyWizard(), picks(2)));
    expect(sealGate(done).ok).toBe(true);
    expect(attachmentClaims(done)).toEqual(claims("m-a0", "m-a1"));

    // A retry puts one asset back in flight; the gate must close again rather
    // than leaving a stale "ready".
    const retrying = wizardReducer(done, { type: "upload", id: "a0", upload: { kind: "uploading" } });
    expect(sealGate(retrying).ok).toBe(false);
    expect(attachmentClaims(retrying)).toBeNull();
  });

  it("keeps the gallery in pick order however the uploads finish", () => {
    const state = run(
      emptyWizard(),
      picks(3),
      { type: "upload", id: "a2", upload: { kind: "done", mediaId: "third" } },
      { type: "upload", id: "a0", upload: { kind: "done", mediaId: "first" } },
      { type: "upload", id: "a1", upload: { kind: "done", mediaId: "second" } },
    );
    expect(attachmentClaims(state)).toEqual(claims("first", "second", "third"));
  });

  it("never asks the seal about uploads on a words post", () => {
    const words = run(
      emptyWizard(),
      picks(1),
      { type: "upload", id: "a0", upload: { kind: "failed", message: "gone", retryable: true } },
      { type: "mode", mode: "words" },
      { type: "words", words: "no pictures here" },
    );
    expect(sealGate(words).ok).toBe(true);
  });

  it("holds the advance at the seal step itself", () => {
    const stuck = run(emptyWizard(), picks(1), { type: "goto", step: "seal" });
    expect(advanceGate(stuck).ok).toBe(false);
    expect(advanceGate(uploaded(stuck)).ok).toBe(true);
  });
});

describe("the cost", () => {
  it("prices the post plus one act per topic and per citation", () => {
    const bare = emptyWizard();
    expect(signedActions(bare)).toBe(1);

    const withActs = run(
      bare,
      { type: "tags", tags: [{ name: "fieldnotes", relevance: 0.1, confidence: 1 }] },
      {
        type: "references",
        references: [
          { targetId: "t1", relevance: 0.1, support: 0.1, label: "", kind: "post" },
          { targetId: "t2", relevance: 0.1, support: 0.1, label: "", kind: "post" },
        ] as never,
      },
    );
    expect(signedActions(withActs)).toBe(4);
  });

  it("charges nothing for the pictures themselves", () => {
    const gallery = uploaded(run(emptyWizard(), picks(10)));
    expect(signedActions(gallery)).toBe(1);
  });
});

describe("the details and the sheets", () => {
  it("carries the optional fields and the sheets' state without gating on them", () => {
    const state = run(
      emptyWizard(),
      picks(1),
      { type: "title", title: "Salt maps of the coast road" },
      { type: "description", description: "Rubbings from three weekends." },
      { type: "goto", step: "details" },
    );
    expect(state.title).toBe("Salt maps of the coast road");
    expect(state.description).toBe("Rubbings from three weekends.");
    // Every field on the details screen is optional, so a filled one within
    // its cap hands over.
    expect(advanceGate(state).ok).toBe(true);
  });

  // The rules the details screen owns. The count is the SERVER'S unit —
  // scalar values — so the astral fixture is the whole point: `.length` would
  // read it as double and refuse a title the server takes.
  it("refuses a title past the cap, counting scalar values and not code units", () => {
    const withTitle = (title: string) =>
      run(emptyWizard(), picks(1), { type: "title", title }, { type: "goto", step: "details" });

    const atCap = withTitle("é".repeat(TITLE_MAX_CHARS));
    expect(advanceGate(atCap).ok).toBe(true);
    expect(sealGate(uploaded(atCap)).ok).toBe(true);

    const astralAtCap = withTitle("🧂".repeat(TITLE_MAX_CHARS));
    expect(astralAtCap.title.length).toBe(2 * TITLE_MAX_CHARS);
    expect(advanceGate(astralAtCap).ok).toBe(true);

    const over = withTitle("x".repeat(TITLE_MAX_CHARS + 1));
    const blocked = advanceGate(over);
    expect(blocked.ok).toBe(false);
    expect(blocked.ok === false && blocked.reason).toBe("A title is at most 100 characters.");
    // The seal is the boundary the server sees, so it refuses it too.
    expect(sealGate(uploaded(over)).ok).toBe(false);
  });

  // K8.1/D4 (design/readme.md:8179-8181): the words path composes no
  // description, and a swap from pictures to words drops the standing one —
  // never sent, never holding the words post up at its cap.
  it("swapping_pictures_for_words_drops_the_description", () => {
    const media = run(emptyWizard(), picks(1), {
      type: "description",
      description: "x".repeat(DESCRIPTION_MAX_CHARS + 1),
    });
    expect(descriptionContent({ ...media, description: "Beside the picture" })).toBe(
      "Beside the picture",
    );
    const words = run(media, { type: "mode", mode: "words" }, { type: "words", words: "hi" }, {
      type: "goto",
      step: "details",
    });
    expect(descriptionContent(words)).toBeNull();
    expect(bodyContent(words)).toBe("hi");
    expect(detailsGate(words).ok).toBe(true);
  });

  it("refuses a description past the cap, counting scalar values and not code units", () => {
    const withDescription = (description: string) =>
      run(
        emptyWizard(),
        picks(1),
        { type: "description", description },
        { type: "goto", step: "details" },
      );

    const atCap = withDescription("é".repeat(DESCRIPTION_MAX_CHARS));
    expect(advanceGate(atCap).ok).toBe(true);
    expect(sealGate(uploaded(atCap)).ok).toBe(true);

    const astralAtCap = withDescription("🧂".repeat(DESCRIPTION_MAX_CHARS));
    expect(astralAtCap.description.length).toBe(2 * DESCRIPTION_MAX_CHARS);
    expect(advanceGate(astralAtCap).ok).toBe(true);

    const over = withDescription("x".repeat(DESCRIPTION_MAX_CHARS + 1));
    const blocked = advanceGate(over);
    expect(blocked.ok).toBe(false);
    expect(blocked.ok === false && blocked.reason).toBe("A description is at most 500 characters.");
    expect(sealGate(uploaded(over)).ok).toBe(false);
  });

  // The reason is entered on the seal itself, so the seal is the only place
  // this cap is ever checked — and only while the mark is on: a leftover
  // over-length reason from a mark switched back off is never sent, so it
  // must not hold the seal shut.
  it("refuses an over-length sensitive reason only while marked", () => {
    const withReason = (sensitive: boolean, sensitiveReason: string) =>
      uploaded(run(emptyWizard(), picks(1), { type: "sensitive", sensitive }, { type: "sensitiveReason", sensitiveReason }));

    const atCap = withReason(true, "é".repeat(SENSITIVE_REASON_MAX_CHARS));
    expect(sealGate(atCap).ok).toBe(true);

    const astralAtCap = withReason(true, "🧂".repeat(SENSITIVE_REASON_MAX_CHARS));
    expect(astralAtCap.sensitiveReason.length).toBe(2 * SENSITIVE_REASON_MAX_CHARS);
    expect(sealGate(astralAtCap).ok).toBe(true);

    const over = withReason(true, "x".repeat(SENSITIVE_REASON_MAX_CHARS + 1));
    const blocked = sealGate(over);
    expect(blocked.ok).toBe(false);
    expect(blocked.ok === false && blocked.reason).toBe("A reason is at most 140 characters.");

    // The same over-length text, left behind by an unmark, is never sent and
    // so never refuses.
    const unmarked = withReason(false, "x".repeat(SENSITIVE_REASON_MAX_CHARS + 1));
    expect(sealGate(unmarked).ok).toBe(true);
  });

  it("starts on the account's default licence and the low-defaults stance", () => {
    expect(emptyWizard().license).toEqual(PUBLIC_DOMAIN);
    expect(emptyWizard().pDirected).toBe(0.1);
  });

  it("keeps the author's stance inside the contract's closed interval", () => {
    expect(wizardReducer(emptyWizard(), { type: "pDirected", pDirected: 4 }).pDirected).toBe(1);
    expect(wizardReducer(emptyWizard(), { type: "pDirected", pDirected: -9 }).pDirected).toBe(-1);
    expect(wizardReducer(emptyWizard(), { type: "pDirected", pDirected: -0.4 }).pDirected).toBe(-0.4);
  });

  it("carries alt text per asset", () => {
    const state = run(emptyWizard(), picks(2), {
      type: "altText",
      id: "a1",
      altText: "paper against the salt crust",
    });
    expect(state.assets[0]!.altText).toBe("");
    expect(state.assets[1]!.altText).toBe("paper against the salt crust");
  });
});

// A VIDEO POST IS A DIFFERENT BODY, not a picture post with one big picture:
// it takes one asset, skips the crop, carries a cover that is not an
// attachment, and reaches the server as two sequenced uploads. Each of those is
// a rule about the draft, so each is asserted here.
describe("a video post", () => {
  it("takes the body whole and skips the crop", () => {
    const state = run(emptyWizard(), picksVideo(), { type: "advance" });
    expect(state.assets).toHaveLength(1);
    expect(state.step).toBe("cover");
  });

  it("refuses to mix the kinds rather than replacing what is already picked", () => {
    // The outcome worth refusing over: three framed pictures silently thrown
    // away because a video landed on the drop zone.
    const pictures = run(emptyWizard(), picks(3));
    const after = run(pictures, picksVideo());
    expect(after.assets).toHaveLength(3);
    expect(after.assets.every((asset) => asset.kind !== "video")).toBe(true);

    const video = run(emptyWizard(), picksVideo());
    expect(run(video, picks(2)).assets).toHaveLength(1);
  });

  it("takes one video however many arrive at once", () => {
    const two = run(emptyWizard(), {
      type: "pick",
      assets: [
        { id: "v0", file: bytes(8), kind: "video" },
        { id: "v1", file: bytes(8), kind: "video" },
      ],
    });
    expect(two.assets).toHaveLength(1);
    expect(two.assets[0]!.id).toBe("v0");
  });

  it("lets a video post advance to the seal, and seal, with no cover chosen", () => {
    // The cover screen no longer walls off a faceless video (jakob,
    // 2026-09-10, "going without a cover is always possible"): the contract,
    // the database, and the backend all accept a null `coverMediaId`, so
    // both the advance past this screen and the seal at the end succeed
    // with `cover` still null. Auto-default on a successful capture is a
    // separate path, exercised elsewhere — this asserts the wall is gone
    // when nothing filled it.
    const atCover = run(emptyWizard(), picksVideo(), { type: "advance" });
    expect(atCover.step).toBe("cover");
    expect(atCover.cover).toBeNull();
    expect(advanceGate(atCover).ok).toBe(true);

    const atSeal = run(atCover, { type: "advance" }, { type: "advance" });
    expect(atSeal.step).toBe("seal");
    expect(atSeal.cover).toBeNull();

    const uploaded = run(atSeal, {
      type: "upload",
      id: "v0",
      upload: { kind: "done", mediaId: "m-v0" },
    });
    expect(sealGate(uploaded).ok).toBe(true);
  });

  it("counts the cover among the uploads the seal waits for", () => {
    // The cover is no attachment, but the video cannot be created without it,
    // so a seal that ignored it would sign a post whose body is not there.
    const ready = run(emptyWizard(), picksVideo(), chosen(), {
      type: "upload",
      id: "v0",
      upload: { kind: "done", mediaId: "m-v0" },
    });
    expect(uploadsPending(ready)).toBe(1);
    const gate = sealGate(ready);
    expect(gate.ok === false && gate.reason).toBe("The video is still uploading.");

    const done = run(ready, { type: "coverUpload", upload: { kind: "done", mediaId: "m-c0" } });
    expect(uploadsPending(done)).toBe(0);
    expect(sealGate(done).ok).toBe(true);
  });

  it("reports a failed cover as the video failing, because it is", () => {
    const failed = run(emptyWizard(), picksVideo(), chosen(), {
      type: "coverUpload",
      upload: { kind: "failed", message: "nope", retryable: true },
    });
    expect(uploadsFailed(failed)).toBe(1);
    const gate = sealGate(failed);
    expect(gate.ok === false && gate.reason).toBe("The video didn't upload.");
  });

  it("attaches the video alone, naming the poster on its placement", () => {
    const landed = run(emptyWizard(), picksVideo(), chosen(), {
      type: "upload",
      id: "v0",
      upload: { kind: "done", mediaId: "m-v0" },
    });
    // The poster is still on its way: publishing the clip faceless because
    // its cover was a moment behind would quietly drop what was picked.
    expect(attachmentClaims(landed)).toBeNull();

    const withPoster = wizardReducer(landed, {
      type: "coverUpload",
      upload: { kind: "done", mediaId: "m-c0" },
    });
    // One entry — the clip. The poster rides its placement, never a gallery
    // entry of its own, which is what keeps the counting rule one rule.
    // A cover this author picked is CHOSEN, never TAKEN — the bit the
    // contract's `coverTaken` carries.
    expect(attachmentClaims(withPoster)).toEqual([
      { mediaId: "m-v0", altText: null, coverMediaId: "m-c0", coverTaken: false },
    ]);
  });

  it("attaches a faceless clip with no poster named", () => {
    const done = run(emptyWizard(), picksVideo(), {
      type: "upload",
      id: "v0",
      upload: { kind: "done", mediaId: "m-v0" },
    });
    expect(attachmentClaims(done)).toEqual([
      { mediaId: "m-v0", altText: null, coverMediaId: null, coverTaken: false },
    ]);
  });

  it("takes the face with the clip when the clip is removed", () => {
    const state = run(emptyWizard(), picksVideo(), chosen(), { type: "unpick", id: "v0" });
    expect(state.assets).toHaveLength(0);
    expect(state.cover).toBeNull();
  });

  it("reads a pre-video draft as pictures rather than crashing on a missing kind", () => {
    // Drafts written before this shipped carry no `kind` at all.
    const legacy = run(emptyWizard(), picks(2));
    expect(stepsFor(legacy)).toEqual(["pick", "crop", "details", "seal"]);
  });
});

// The feed-video rulings, 2026-09-23: a clip that reaches upload with no
// chosen cover gets its own frame 1 uploaded silently through the same leg. A
// FAILED attempt reads as none at all, never as a refusal — that is the whole
// point of "silent" — and a CHOSEN cover always wins over it.
describe("the silent auto-cover", () => {
  it("lets a chosen cover win over the silent one", () => {
    const state = run(emptyWizard(), picksVideo(), autoChosen(), chosen());
    expect(effectiveCover(state.cover, state.autoCover)).toBe(state.cover);
  });

  it("counts a pending auto-cover among the uploads the seal waits for, same as a chosen one", () => {
    const state = run(emptyWizard(), picksVideo(), autoChosen(), {
      type: "upload",
      id: "v0",
      upload: { kind: "done", mediaId: "m-v0" },
    });
    expect(uploadsPending(state)).toBe(1);
    const gate = sealGate(state);
    expect(gate.ok === false && gate.reason).toBe("The video is still uploading.");
    // Unresolved either way: signing now would name no poster for a clip
    // whose still might land a moment later.
    expect(attachmentClaims(state)).toBeNull();

    const done = run(state, {
      type: "autoCoverUpload",
      upload: { kind: "done", mediaId: "m-auto0" },
    });
    expect(uploadsPending(done)).toBe(0);
    expect(sealGate(done).ok).toBe(true);
    // No author choice at all — the silent leg alone supplied it, so the
    // contract's `coverTaken` must say TAKEN.
    expect(attachmentClaims(done)).toEqual([
      { mediaId: "m-v0", altText: null, coverMediaId: "m-auto0", coverTaken: true },
    ]);
  });

  it("treats a failed auto-cover as none at all, not as a refusal to report", () => {
    const state = run(emptyWizard(), picksVideo(), autoChosen(), {
      type: "upload",
      id: "v0",
      upload: { kind: "done", mediaId: "m-v0" },
    });
    const failed = run(state, {
      type: "autoCoverUpload",
      upload: { kind: "failed", message: "nope", retryable: true },
    });
    // Neither pending nor failed: a chosen cover's failure blocks the seal
    // and speaks ("The video didn't upload."); the silent one drops out of
    // the count entirely and the video ships exactly as a faceless one would.
    expect(uploadsPending(failed)).toBe(0);
    expect(uploadsFailed(failed)).toBe(0);
    expect(sealGate(failed).ok).toBe(true);
    expect(attachmentClaims(failed)).toEqual([
      { mediaId: "m-v0", altText: null, coverMediaId: null, coverTaken: false },
    ]);
  });

  it("takes the silent face with the clip when the clip is removed", () => {
    const state = run(emptyWizard(), picksVideo(), autoChosen(), { type: "unpick", id: "v0" });
    expect(state.autoCover).toBeNull();
  });
});

// THE SHAPE-KEYED VIDEO STEPS (design/readme.md, the video-cover round: "No-
// cover is first-class, and the default is shape-keyed"; ComposePickVideo.md,
// ComposeDetailsVideo.md, ComposeCover.md). A vertical clip runs pick →
// details → seal, and the cover step is the details door's detour.
describe("the shape-keyed video steps", () => {
  function picksClip(clipRatio: number | null | undefined, id = "v0"): WizardAction {
    return { type: "pick", assets: [{ id, file: bytes(64), kind: "video", clipRatio }] };
  }

  it("keeps the clip's shape on the staged asset", () => {
    const state = run(emptyWizard(), picksClip(9 / 16));
    expect(state.assets[0]!.clipRatio).toBe(9 / 16);
  });

  it("calls a clip taller than wide vertical, and nothing else", () => {
    const shaped = (ratio: number | null | undefined) =>
      run(emptyWizard(), picksClip(ratio)).assets[0]!;
    expect(isVerticalClip(shaped(9 / 16))).toBe(true);
    // An exact square keeps the step: no band around 1:1.
    expect(isVerticalClip(shaped(1))).toBe(false);
    expect(isVerticalClip(shaped(16 / 9))).toBe(false);
    // A shape not known is not vertical — the step existing is the default.
    expect(isVerticalClip(shaped(null))).toBe(false);
    expect(isVerticalClip(shaped(undefined))).toBe(false);
    expect(isVerticalClip(shaped(Number.NaN))).toBe(false);
    expect(isVerticalClip(shaped(0))).toBe(false);
  });

  it("opens details with no cover step for a vertical clip", () => {
    // ComposePickVideo.md: press Next GIVEN the clip is vertical -> the
    // details stage opens AND NEVER the cover step opens.
    const state = run(emptyWizard(), picksClip(9 / 16), { type: "advance" });
    expect(state.step).toBe("details");
    expect(stepsFor(state)).toEqual(["pick", "details", "seal"]);
    expect(skipsCoverStep(state)).toBe(true);
  });

  it("opens the cover step for a horizontal, square or unknown clip", () => {
    for (const ratio of [16 / 9, 1, null]) {
      const state = run(emptyWizard(), picksClip(ratio), { type: "advance" });
      expect(state.step).toBe("cover");
      expect(skipsCoverStep(state)).toBe(false);
    }
  });

  it("goes back from a vertical clip's details to the pick", () => {
    // ComposeDetailsVideo.md: back GIVEN the clip skipped the cover step ->
    // the pick step comes back with the clip staged.
    const details = run(emptyWizard(), picksClip(9 / 16), { type: "advance" });
    const back = run(details, { type: "back" });
    expect(back.step).toBe("pick");
    expect(back.assets).toHaveLength(1);
  });

  it("goes back from a horizontal clip's details to the cover step", () => {
    const details = run(emptyWizard(), picksClip(16 / 9), { type: "advance" }, { type: "advance" });
    expect(details.step).toBe("details");
    expect(run(details, { type: "back" }).step).toBe("cover");
  });

  it("opens the cover step from the details door, and comes back to details", () => {
    // ComposeDetailsVideo.md: tap Add a cover -> the cover step opens AND its
    // Next comes back to this stage; ComposeCover.md: back GIVEN the step
    // was opened by Add a cover -> the details stage comes back.
    const details = run(emptyWizard(), picksClip(9 / 16), { type: "advance" });
    const atCover = run(details, { type: "openCover" });
    expect(atCover.step).toBe("cover");
    expect(nextStep(atCover)).toBe("details");
    expect(previousStep(atCover)).toBe("details");
    expect(run(atCover, { type: "advance" }).step).toBe("details");
    expect(run(atCover, { type: "back" }).step).toBe("details");
    // One level past details in the history: Back from it is a step down.
    expect(stepIndex(atCover)).toBe(stepIndex(details) + 1);
  });

  it("keeps a face chosen through the door across the way back to details", () => {
    const atCover = run(
      emptyWizard(),
      picksClip(9 / 16),
      { type: "advance" },
      { type: "openCover" },
      chosen(2),
      { type: "advance" },
    );
    expect(atCover.step).toBe("details");
    expect(atCover.cover?.frame).toBe(2);
  });

  it("offers the door nowhere but a vertical clip's details", () => {
    // A clip that came through the cover step shows no door — its step is
    // one Back away.
    const horizontal = run(emptyWizard(), picksClip(16 / 9), { type: "advance" }, { type: "advance" });
    expect(run(horizontal, { type: "openCover" })).toBe(horizontal);
    const pictures = run(emptyWizard(), picks(1), { type: "advance" }, { type: "advance" });
    expect(run(pictures, { type: "openCover" })).toBe(pictures);
    const atPick = run(emptyWizard(), picksClip(9 / 16));
    expect(run(atPick, { type: "openCover" })).toBe(atPick);
  });

  it("fills a shape a probe read late, but never rewrites one already known", () => {
    const unknown = run(emptyWizard(), picksClip(undefined));
    const filled = run(unknown, { type: "clipRatio", id: "v0", clipRatio: 9 / 16 });
    expect(filled.assets[0]!.clipRatio).toBe(9 / 16);
    const again = run(filled, { type: "clipRatio", id: "v0", clipRatio: 16 / 9 });
    expect(again.assets[0]!.clipRatio).toBe(9 / 16);
  });
});

// Round 88 lanes E and G (jakob 2026-12-16, point 25): a rate-limited upload
// reads the short limit form in the failed fact's place.
describe("a rate-limited upload", () => {
  const failed = (limited?: boolean) =>
    ({ kind: "failed", message: "x", retryable: true, ...(limited === undefined ? {} : { limited }) }) as const;

  // Round 88 lane G (jakob 2026-12-16, point 25, in its short form): the upload
  // hosts read the short form; the long not-a-retry line stays where it was.
  it("reads the short limit form, the long not-a-retry line unchanged", () => {
    expect(UPLOAD_LIMITED).toBe("Limit reached for now.");
    expect(NOT_A_RETRY_LIMIT_LINE).toBe("Limit reached for now. Try again in a little while.");
  });

  it("counts as limited only where every failed upload met the limit", () => {
    expect(allLimited([failed(true)])).toBe(true);
    expect(allLimited([failed(true), { kind: "done", mediaId: "m" }])).toBe(true);
    expect(allLimited([failed(true), failed()])).toBe(false);
    expect(allLimited([failed()])).toBe(false);
    expect(allLimited([{ kind: "uploading" }])).toBe(false);
    expect(allLimited([])).toBe(false);
  });
});
