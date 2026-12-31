import { describe, expect, it } from "vitest";

import type { DidntSignRow } from "@/lib/didnt-sign/rows";
import { newReferenceDraft } from "@/lib/references/draft";
import { newTagDraft } from "@/lib/topics/draft";
import { postRestFace, postRestHref, postRestRow, readPostRest, replyRestRow, restActsOf } from "./post-rest";
import { emptyReply } from "./reply-wizard";
import { emptyWizard, type WizardState } from "./wizard";

const EXPECTATION = { kind: "expectation" as const, writes: [], netting: [] };
const STATE: WizardState = {
  ...emptyWizard(),
  step: "seal",
  mode: "words",
  words: "Low tide at the coast road",
  tags: [newTagDraft("saltmaps")],
  references: [newReferenceDraft("p-1", { kind: "Post", label: "The long way home", href: "/p/p-1" })],
  attempt: { node: "post-1", writes: ["p", "t", "c"], intent: "{}" },
};
const input = (state: WizardState) => ({
  state,
  landed: { tags: [false], references: [false] },
  expectation: EXPECTATION,
  pressedAt: 5,
  unheard: true,
});
const standing = async (state: WizardState): Promise<DidntSignRow> => ({
  ...(await postRestRow(input(state))),
  id: "r-1",
  state: "failed",
});

describe("the row of a part-landed post", () => {
  it("is named by its title, else its words, and stands from its press", async () => {
    expect(await postRestRow(input({ ...STATE, title: " Salt maps " }))).toMatchObject({ name: "Salt maps", pressedAt: 5 });
    expect(await postRestRow(input(STATE))).toMatchObject({ name: "Low tide at the coast road", state: "noWordBack" });
  });

  it("comes back as it was kept, and opens its seal by its own id", async () => {
    const row = await standing(STATE);
    expect(postRestHref(row)).toBe("/compose?rest=r-1");
    expect(readPostRest(row)).toMatchObject({ node: "post-1", landed: { tags: [false], references: [false] }, state: STATE });
  });

  it("another feeder's row, or a later build's shape, opens nothing", async () => {
    const row = await standing(STATE);
    const retry = row.retry as Extract<DidntSignRow["retry"], { kind: "staged" }>;
    for (const payload of [undefined, { ...retry.payload!, feeder: "other" }, { ...retry.payload!, version: 99 }]) {
      const other = { ...row, retry: { ...retry, payload } } as DidntSignRow;
      expect(readPostRest(other)).toBeNull();
      expect(postRestHref(other)).toBeNull();
    }
  });

  // DidntSign.md:47 keeps the refusal of an act; a notice that no refusal of
  // the press accounts for names none.
  it("keeps the press's refusals whatever stood on the seal, and no notice that names no act", async () => {
    const refusals = [{ kind: "bug" as const, place: 1 }];
    const keptWith = async (over: object) =>
      readPostRest({ ...(await standing(STATE)), ...(await postRestRow({ ...input(STATE), unheard: false, ...over })), state: "failed" })
        ?.refusals;
    expect(await keptWith({ fault: { kind: "notThrough", line: "" }, refusals })).toEqual(refusals);
    expect(await keptWith({ fault: null, refusals })).toEqual(refusals);
    expect(await keptWith({ fault: { kind: "bug" }, refusals })).toEqual(refusals);
    expect(await keptWith({ fault: { kind: "bug" }, refusals: [] })).toEqual([]);
  });

  it("wears the post's first picture, a clip's still, and none for a post of words", async () => {
    const picture = { id: "a", file: new Blob(["pic"], { type: "image/jpeg" }), kind: "picture", upload: { kind: "waiting" } };
    const still = { id: "s", file: new Blob(["still"], { type: "image/webp" }), frame: 0, upload: { kind: "waiting" } };
    const of = async (state: object) => postRestFace(await standing({ ...STATE, mode: "media", ...state } as WizardState));
    expect((await of({ assets: [picture] }))?.type).toBe("image/jpeg");
    expect((await of({ assets: [{ ...picture, kind: "video" }], autoCover: still }))?.type).toBe("image/webp");
    expect(await of({ assets: [{ ...picture, kind: "video" }] })).toBeNull();
    expect(postRestFace(await standing(STATE))).toBeNull();
  });
});

describe("the row of a part-landed reply", () => {
  it("is named by its words, keeps nothing to open, and its own card names what it answered", () => {
    const row = replyRestRow({
      state: {
        ...emptyReply({
          id: "p1",
          kind: "post",
          label: "The long way home",
          authorHandle: "ada",
          authorName: "Ada",
          avatarUrl: null,
          snippet: "The light.",
        }),
        words: "Still here.",
        tags: [newTagDraft("saltmaps")],
      },
      writes: ["r", "t"],
      expectation: EXPECTATION,
      pressedAt: 7,
      unheard: false,
    });
    expect(row).toEqual({
      kind: "comment",
      name: "Still here.",
      cardName: "The long way home",
      mark: { kind: "comment" },
      pressedAt: 7,
      state: "failed",
      retry: { kind: "staged", writeIds: ["r", "t"], expectation: EXPECTATION },
      restActs: [null, { kind: "tag", name: '#saltmaps on "Still here."' }],
    });
  });
});

describe("the names of the rest's acts", () => {
  it("cuts a long first line at a word, with the ellipsis closing it (ComposeExpired.md:27)", () => {
    const words = "One two three four five six seven eight nine ten eleven twelve thirteen";
    const [, tag] = restActsOf([newTagDraft("saltmaps")], [], words, false);
    expect(tag!.name).toBe('#saltmaps on "One two three four five six seven eight nine ten eleven…"');
    expect(restActsOf([newTagDraft("saltmaps")], [], words, true)[1]!.name).toContain("thirteen");
  });
});
