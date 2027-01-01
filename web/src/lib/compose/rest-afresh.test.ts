// The expired acts of a part-landed press, replaced one by one
// (NetworkError.md:89): what proves an expiry, what stands in the way of a new
// write, and two tabs on one draft.

import { beforeEach, describe, expect, it, vi } from "vitest";

import { failed, refused, success } from "@/lib/api/outcome";
import { newReferenceDraft } from "@/lib/references/draft";
import { newTagDraft } from "@/lib/topics/draft";
import { StagedActs, webLocks } from "@/test/staged-acts";
import { newestWrites, postRestAfresh, restAfresh, type RestAfreshDeps, type RestForm } from "./rest-afresh";
import type { SigningAttempt } from "./same-signing";

const FORM: RestForm = {
  tags: [newTagDraft("salt")],
  references: [newReferenceDraft("p-1", { kind: "Post", label: "The long way home", href: "/p/p-1" })],
};
const ATTEMPT: SigningAttempt = { node: "post-1", writes: ["w-post", "w-tag", "w-cite"], intent: "same" };
const LOCK = "cogra-didnt-sign-retry:post-1";

let acts: StagedActs;
beforeEach(() => {
  acts = new StagedActs();
  acts.stage("w-post", "post", "RELAYING");
  acts.stage("w-tag", "tag-salt", "EXPIRED");
  acts.stage("w-cite", "cite-p-1", "AWAITING_APPROVAL");
});

/** The seam onto `acts`; what is kept goes to `kept`. */
function seam(kept: string[][] = []): RestAfreshDeps {
  return {
    read: acts.read,
    staged: async () => success([...acts.writes].reverse()),
    tag: async (_target, tag) => success([acts.prepare(`tag-${tag.name}`)]),
    cite: async (_artifact, reference) => success([acts.prepare(`cite-${reference.targetId}`)]),
    keep: async (writes) => {
      kept.push([...writes]);
      return true;
    },
  };
}

describe("the proof before a new write", () => {
  it("prepares the one act that expired, once, on the content that is out, and keeps its write at the same place", async () => {
    const kept: string[][] = [];
    const deps = seam(kept);
    const tag = vi.fn(deps.tag);
    const answer = await restAfresh({ ...deps, tag }, ATTEMPT, FORM);
    expect(answer).toEqual({ kind: "afresh", writes: ["w-post", "tag-salt-afresh-1", "w-cite"] });
    expect(tag).toHaveBeenCalledWith("post-1", FORM.tags[0]);
    expect(acts.prepared).toEqual(["tag-salt"]);
    expect(kept).toEqual([["w-post", "tag-salt-afresh-1", "w-cite"]]);
  });

  it("prepares each act that expired, once", async () => {
    acts.set("EXPIRED", "w-cite");
    expect(await restAfresh(seam(), ATTEMPT, FORM)).toEqual({
      kind: "afresh",
      writes: ["w-post", "tag-salt-afresh-1", "cite-p-1-afresh-1"],
    });
    expect(acts.prepared).toEqual(["tag-salt", "cite-p-1"]);
  });

  it.each(["AWAITING_PRE_SIGN", "AWAITING_APPROVAL", "APPROVAL_UNCONFIRMED", "RELAYING", "LANDED"] as const)(
    "replaces no write that reads %s",
    async (state) => {
      acts.set(state, "w-tag");
      const kept: string[][] = [];
      expect(await restAfresh(seam(kept), ATTEMPT, FORM)).toEqual({ kind: "asIs" });
      expect(acts.prepared).toEqual([]);
      expect(kept).toEqual([]);
    },
  );

  it.each([
    ["known no more", success(null)],
    ["not answered", failed(new TypeError("Failed to fetch"))],
    ["refused", refused([{ code: "FORBIDDEN", message: "no", field: null }])],
  ] as const)("replaces no write whose read is %s", async (_name, read) => {
    // Nor the one beside it, proven expired: the signer signs no batch it cannot read whole.
    acts.set("EXPIRED", "w-cite");
    const deps = { ...seam(), read: async (id: string) => (id === "w-tag" ? read : acts.read(id)) };
    expect(await restAfresh(deps, ATTEMPT, FORM)).toEqual({ kind: "asIs" });
    expect(acts.prepared).toEqual([]);
  });

  it.each(["EXPIRED", "AWAITING_APPROVAL", "APPROVAL_UNCONFIRMED"] as const)(
    "replaces nothing where the post itself reads %s",
    async (state) => {
      acts.set(state, "w-post");
      expect(await restAfresh(seam(), ATTEMPT, FORM)).toEqual({ kind: "asIs" });
      expect(acts.prepared).toEqual([]);
    },
  );

  it("replaces nothing where the post itself is known no more, or the form is not the one the writes were made of", async () => {
    expect(await restAfresh(seam(), ATTEMPT, { ...FORM, references: [] })).toEqual({ kind: "asIs" });
    acts.gone.add("w-post");
    expect(await restAfresh(seam(), ATTEMPT, FORM)).toEqual({ kind: "asIs" });
    expect(acts.prepared).toEqual([]);
  });
});

describe("a live write of the same act", () => {
  it("is taken up, and none is prepared beside it: another tab made it, or a prepare's answer was lost", async () => {
    acts.stage("w-tag-2", "tag-salt");
    expect(await restAfresh(seam(), ATTEMPT, FORM)).toEqual({ kind: "afresh", writes: ["w-post", "w-tag-2", "w-cite"] });
    expect(acts.prepared).toEqual([]);
  });

  it("the one that is out comes before one that is not", async () => {
    acts.stage("w-tag-2", "tag-salt", "RELAYING");
    acts.stage("w-tag-3", "tag-salt");
    expect(await restAfresh(seam(), ATTEMPT, FORM)).toMatchObject({ writes: ["w-post", "w-tag-2", "w-cite"] });
  });

  const begun = ["SEALING", "AWAITING_APPROVAL", "APPROVAL_UNCONFIRMED", "RELAYING", "LANDED"] as const;
  const orders = ["newer", "older"] as const;
  it.each(begun.flatMap((state) => orders.map((order) => [state, order] as const)))(
    "begun (%s) and %s than an untouched one, it is the one taken up",
    async (state, order) => {
      if (order === "newer") acts.stage("w-untouched", "tag-salt");
      acts.stage("w-begun", "tag-salt", state);
      if (order === "older") acts.stage("w-untouched", "tag-salt");
      expect(await restAfresh(seam(), ATTEMPT, FORM)).toMatchObject({ writes: ["w-post", "w-begun", "w-cite"] });
      expect(acts.prepared).toEqual([]);
    },
  );

  it.each(begun.slice(1).flatMap((state, at) => orders.map((order) => [state, begun[at]!, order] as const)))(
    "%s is further along than %s, as the %s of the two",
    async (further, behind, order) => {
      if (order === "newer") acts.stage("w-behind", "tag-salt", behind);
      acts.stage("w-further", "tag-salt", further);
      if (order === "older") acts.stage("w-behind", "tag-salt", behind);
      expect(await restAfresh(seam(), ATTEMPT, FORM)).toMatchObject({ writes: ["w-post", "w-further", "w-cite"] });
    },
  );

  it.each(["AWAITING_PRE_SIGN", "CARRIED"] as const)(
    "two untouched (the second %s): another tab may be about to sign either, so nothing at all is replaced or prepared",
    async (state) => {
      acts.stage("w-cite-2", "cite-p-1");
      acts.stage("w-tag-2", "tag-salt");
      acts.stage("w-tag-3", "tag-salt", state);
      acts.set("EXPIRED", "w-cite");
      const kept: string[][] = [];
      expect(await restAfresh(seam(kept), ATTEMPT, FORM)).toEqual({ kind: "asIs" });
      expect(acts.prepared).toEqual([]);
      expect(kept).toEqual([]);
    },
  );

  it("two untouched ones of a later act keep an earlier act from being prepared too", async () => {
    acts.set("EXPIRED", "w-cite");
    acts.stage("w-cite-2", "cite-p-1");
    acts.stage("w-cite-3", "cite-p-1");
    expect(await restAfresh(seam(), ATTEMPT, FORM)).toEqual({ kind: "asIs" });
    expect(acts.prepared).toEqual([]);
  });

  it("an expired one, or one of another act, is none", async () => {
    acts.stage("w-tag-2", "tag-salt", "EXPIRED");
    acts.stage("w-other", "tag-pepper");
    expect(await restAfresh(seam(), ATTEMPT, FORM)).toMatchObject({ writes: ["w-post", "tag-salt-afresh-1", "w-cite"] });
    expect(acts.prepared).toEqual(["tag-salt"]);
  });

  it("is not known where the account's writes are not answered: nothing is prepared", async () => {
    const deps = { ...seam(), staged: async () => failed(new TypeError("Failed to fetch")) };
    expect(await restAfresh(deps, ATTEMPT, FORM)).toEqual({ kind: "asIs" });
    expect(acts.prepared).toEqual([]);
  });
});

describe("before anything is signed", () => {
  it("a keep that fails says so", async () => {
    expect(await restAfresh({ ...seam(), keep: async () => false }, ATTEMPT, FORM)).toEqual({ kind: "unsaved" });
  });

  it("a prepare that is refused stops there, and what was prepared before it is kept", async () => {
    acts.set("EXPIRED", "w-cite");
    const kept: string[][] = [];
    const no = refused([{ code: "FORBIDDEN", message: "no", field: null }]);
    const writes = ["w-post", "tag-salt-afresh-1", "w-cite"];
    expect(await restAfresh({ ...seam(kept), cite: async () => no }, ATTEMPT, FORM)).toEqual({
      kind: "stopped",
      writes,
      outcome: no,
    });
    expect(kept).toEqual([writes]);
  });

  it("a prepare that staged another count than one stops there", async () => {
    const deps = { ...seam(), tag: async () => success([acts.prepare("tag-salt"), acts.prepare("tag-salt")]) };
    expect(await restAfresh(deps, ATTEMPT, FORM)).toMatchObject({ kind: "stopped", writes: ATTEMPT.writes });
  });
});

describe("a post's rest, whose draft another tab can hold", () => {
  /** One browser's draft and rows, and a tab's press on them. */
  function browser() {
    const kept: { draft: SigningAttempt | null; row: boolean } = { draft: ATTEMPT, row: false };
    const press = (from: SigningAttempt = ATTEMPT, over: Partial<Parameters<typeof postRestAfresh>[0]> = {}) =>
      postRestAfresh(
        {
          ...seam(),
          held: async () => kept.draft,
          rowStands: async () => kept.row,
          keep: async (writes) => {
            kept.draft = { ...ATTEMPT, writes };
            return true;
          },
          ...over,
        },
        from,
        FORM,
      );
    return { kept, press };
  }
  const NEW = ["w-post", "tag-salt-afresh-1", "w-cite"];

  it("prepares nothing in a browser without Web Locks", async () => {
    const { kept, press } = browser();
    expect(await press()).toEqual({ kind: "asIs" });
    expect(acts.prepared).toEqual([]);
    expect(kept.draft).toBe(ATTEMPT);
  });

  it("prepares nothing in a browser that refuses the lock", async () => {
    webLocks();
    vi.spyOn(navigator.locks, "request").mockRejectedValue(new DOMException("no", "SecurityError"));
    expect(await browser().press()).toEqual({ kind: "asIs" });
    expect(acts.prepared).toEqual([]);
  });

  it("holds the lock a row's Retry takes, by the post's node, from the read to the save", async () => {
    const held = webLocks();
    const { press } = browser();
    const seen: boolean[] = [];
    const see = <T,>(value: T) => {
      seen.push(held.has(LOCK));
      return value;
    };
    await press(ATTEMPT, {
      read: (id) => see(acts.read(id)),
      tag: async () => see(success([acts.prepare("tag-salt")])),
      keep: async () => see(true),
    });
    expect(seen).toEqual([true, true, true, true, true]);
    expect(held.has(LOCK)).toBe(false);
  });

  it("two tabs pressing at once end with one new write", async () => {
    webLocks();
    const { kept, press } = browser();
    const [first, second] = await Promise.all([press(), press()]);
    expect(first).toEqual({ kind: "afresh", writes: NEW });
    expect(second).toEqual({ kind: "asIs" });
    expect(acts.prepared).toEqual(["tag-salt"]);
    // The second tab's next press finds the first one's write.
    expect(await press()).toEqual({ kind: "afresh", writes: NEW });
    expect(acts.prepared).toEqual(["tag-salt"]);
    expect(kept.draft?.writes).toEqual(NEW);
  });

  it("two tabs pressing one after the other end with one new write, and the draft is read under the lock", async () => {
    webLocks();
    const { press } = browser();
    expect(await press()).toEqual({ kind: "afresh", writes: NEW });
    // What the other tab put in the draft is taken up without another question.
    const staged = vi.fn(async () => success(acts.writes));
    expect(await press(ATTEMPT, { staged })).toEqual({ kind: "afresh", writes: NEW });
    expect(staged).not.toHaveBeenCalled();
    expect(acts.prepared).toEqual(["tag-salt"]);
  });

  it("a tab that wrote the old ids back over the draft still makes no second write", async () => {
    webLocks();
    const { kept, press } = browser();
    await press();
    kept.draft = ATTEMPT;
    expect(await press()).toEqual({ kind: "afresh", writes: NEW });
    expect(acts.prepared).toEqual(["tag-salt"]);
  });

  it("a prepare carried out late, beside one whose approval has left: the act lands once", async () => {
    webLocks();
    const { kept, press } = browser();
    // The prepare gets no answer; the server carries it out later.
    const lost = async () => failed(new TypeError("Failed to fetch"));
    expect(await press(ATTEMPT, { tag: lost })).toMatchObject({ kind: "stopped", writes: ATTEMPT.writes });
    // The next Retry prepares and signs another, whose approval gets no word back.
    expect(await press()).toEqual({ kind: "afresh", writes: NEW });
    acts.set("APPROVAL_UNCONFIRMED", NEW[1]!);
    acts.stage("w-late", "tag-salt");
    // A second tab of the old ids writes them back over the draft, and its Retry signs what it is given.
    kept.draft = ATTEMPT;
    const answer = await press();
    for (const id of answer.kind === "afresh" ? answer.writes : []) acts.sign(id);
    // The first approval is settled after all.
    acts.set("RELAYING", NEW[1]!);
    expect(acts.out("tag-salt")).toEqual([NEW[1]]);
  });

  it.each([
    ["no draft", null],
    ["another post's draft", { ...ATTEMPT, node: "post-2", writes: ["x-post", "x-tag", "x-cite"] }],
    ["other words", { ...ATTEMPT, intent: "other" }],
  ])("with %s kept it takes a live write up and prepares none", async (_name, draft) => {
    webLocks();
    const { kept, press } = browser();
    kept.draft = draft;
    expect(await press()).toEqual({ kind: "asIs" });
    expect(acts.prepared).toEqual([]);
    acts.stage("w-tag-2", "tag-salt");
    expect(await press()).toMatchObject({ kind: "afresh", writes: ["w-post", "w-tag-2", "w-cite"] });
    expect(acts.prepared).toEqual([]);
  });

  it("prepares nothing while a row stands, or where the rows do not answer", async () => {
    webLocks();
    const { kept, press } = browser();
    kept.row = true;
    expect(await press()).toEqual({ kind: "asIs" });
    kept.row = false;
    expect(await press(ATTEMPT, { rowStands: () => Promise.reject(new Error("no store")) })).toEqual({ kind: "asIs" });
    expect(acts.prepared).toEqual([]);
  });

  it("a row that came up while it prepared keeps the new write out of the draft", async () => {
    webLocks();
    const { kept, press } = browser();
    const tag = async () => {
      kept.row = true;
      return success([acts.prepare("tag-salt")]);
    };
    expect(await press(ATTEMPT, { tag })).toEqual({ kind: "unsaved" });
    expect(kept.draft).toBe(ATTEMPT);
  });
});

describe("two holders of one press that name its writes differently", () => {
  it("each act goes on as its newer write, and only what is not known is asked", async () => {
    const stands = vi.fn(async (id: string) => id === "live");
    expect(
      await newestWrites(
        ["w-post", "new", "old", "live", "same"],
        ["w-post", "left", "other-new", "other", "same"],
        new Set(["left"]),
        stands,
      ),
    ).toEqual(["w-post", "new", "other-new", "live", "same"]);
    expect(stands.mock.calls).toEqual([["old"], ["live"]]);
  });

  it("with nobody to ask, the other holder's stands for what is not known", async () => {
    expect(await newestWrites(["w-post", "a"], ["w-post", "b"], new Set())).toEqual(["w-post", "b"]);
  });
});
