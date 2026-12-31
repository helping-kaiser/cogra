import { CombinedGraphQLErrors } from "@apollo/client/errors";
import { describe, expect, it } from "vitest";

import { newReferenceDraft } from "@/lib/references/draft";
import { NOT_THROUGH_LINE, UNVERIFIED_LINE } from "@/lib/ui/error-messages";
import type { WriteResult } from "@/lib/signing/write-signer";
import {
  partLandedOf,
  restOf,
  restUnheard,
  sealFaultOf,
  sealFaultOfFailure,
  sealFaultOfOutcome,
  sealFaultOfPost,
  sealFaultOfReply,
  sealFaultOverExpiry,
  sealFaultOfResults,
} from "./seal-fault";

const refs = [
  newReferenceDraft("p-1", { kind: "Post", label: "One", href: "/posts/p-1" }),
  newReferenceDraft("p-2", { kind: "Post", label: "Two", href: "/posts/p-2" }),
];

describe("sealFaultOf", () => {
  it("reads the write rule as its notice, whatever else came with it", () => {
    expect(
      sealFaultOf(
        [
          { code: "NOT_FOUND", message: "", field: ["references", "1", "target"] },
          { code: "WRITE_RULE_FAILED", message: "", field: null },
        ],
        refs,
      ),
    ).toEqual({ kind: "writeRule" });
  });

  // SealFaultRow: the one honest way a picked target stops answering.
  it("names the citation whose target never landed", () => {
    expect(
      sealFaultOf([{ code: "NOT_FOUND", message: "", field: ["references", "1", "target"] }], refs),
    ).toEqual({ kind: "row", targetId: "p-2" });
  });

  // SealFaultBug: any other refusal of a staged act is ours, and no row is marked.
  it("reads every other refusal as the bug", () => {
    expect(sealFaultOf([{ code: "BAD_INPUT", message: "", field: ["tags", "0", "name"] }], refs)).toEqual({
      kind: "bug",
    });
    expect(sealFaultOf([], refs)).toEqual({ kind: "bug" });
  });

  // NetworkError.md:13: the server answered FORBIDDEN — the whole act did not
  // go through, wherever the code was anchored, and it outranks a row.
  it("reads FORBIDDEN as not through, never the bug or a row", () => {
    expect(sealFaultOf([{ code: "FORBIDDEN", message: "", field: null }], refs)).toEqual({ kind: "notThrough", line: NOT_THROUGH_LINE });
    expect(
      sealFaultOf(
        [
          { code: "NOT_FOUND", message: "", field: ["references", "1", "target"] },
          { code: "FORBIDDEN", message: "", field: ["references", "0", "target"] },
        ],
        refs,
      ),
    ).toEqual({ kind: "notThrough", line: NOT_THROUGH_LINE });
  });
});

// NetworkError.md:13-19 — every answered fault of the whole act, read once.
describe("sealFaultOf — the answered whole-act faults", () => {
  it.each(["INTERNAL", "SIGNATURE_INVALID"] as const)("reads %s as not through", (code) => {
    expect(sealFaultOf([{ code, message: "", field: null }], refs)).toEqual({
      kind: "notThrough",
      line: NOT_THROUGH_LINE,
    });
  });

  it("reads a BAD_INPUT naming no field as not through, and one naming a field as before", () => {
    expect(sealFaultOf([{ code: "BAD_INPUT", message: "", field: null }], refs)).toEqual({
      kind: "notThrough",
      line: NOT_THROUGH_LINE,
    });
    expect(sealFaultOf([{ code: "BAD_INPUT", message: "", field: [] }], refs)).toEqual({
      kind: "notThrough",
      line: NOT_THROUGH_LINE,
    });
    expect(sealFaultOf([{ code: "BAD_INPUT", message: "", field: ["content"] }], refs)).toEqual({ kind: "bug" });
  });

  it("reads EMAIL_NOT_VERIFIED in its own line", () => {
    expect(sealFaultOf([{ code: "EMAIL_NOT_VERIFIED", message: "", field: null }], refs)).toEqual({
      kind: "notThrough",
      line: UNVERIFIED_LINE,
    });
  });

  it("still reads the write rule first", () => {
    expect(
      sealFaultOf(
        [
          { code: "INTERNAL", message: "", field: null },
          { code: "WRITE_RULE_FAILED", message: "", field: null },
        ],
        refs,
      ),
    ).toEqual({ kind: "writeRule" });
  });
});

describe("sealFaultOfFailure / sealFaultOfResults", () => {
  const internal = new CombinedGraphQLErrors({ errors: [{ message: "no", extensions: { code: "INTERNAL" } }] });

  // NetworkError.md:13: an INTERNAL on the errors array is an answer.
  it("reads a transport INTERNAL as not through and a link fault as no answer", () => {
    expect(sealFaultOfFailure(internal)).toEqual({ kind: "notThrough", line: NOT_THROUGH_LINE });
    expect(sealFaultOfFailure(new Error("offline"))).toEqual({ kind: "offline" });
  });

  it("reads a batch: a refusal first, then an answered failed leg, else no answer", () => {
    expect(sealFaultOfResults([{ kind: "failed", id: "a", cause: internal }], refs)).toEqual({
      kind: "notThrough",
      line: NOT_THROUGH_LINE,
    });
    expect(
      sealFaultOfResults(
        [
          { kind: "failed", id: "a", cause: internal },
          { kind: "refused", id: "b", errors: [{ code: "WRITE_RULE_FAILED", message: "", field: null }] },
        ],
        refs,
      ),
    ).toEqual({ kind: "writeRule" });
    expect(sealFaultOfResults([{ kind: "failed", id: "a", cause: new Error("x") }, { kind: "awaitingSeal", id: "b" }], refs)).toEqual({
      kind: "offline",
    });
  });
});

// Seam 355: a refusal the device's own signer made is an answer — not through.
describe("sealFaultOfResults — the device's own refusal", () => {
  it("reads rejectedByDevice as not through, never the no-answer line", () => {
    expect(sealFaultOfResults([{ kind: "rejectedByDevice", id: "a", reason: "bad seal" }], refs)).toEqual({
      kind: "notThrough",
      line: NOT_THROUGH_LINE,
    });
  });
});

// NetworkError.md:81; SealFaultBug.md:61, :73; ReplySeal.md:53: which acts of
// a press landed, read from the batch's results in relay order (the post or
// the reply first, then its tags, then its citations).
describe("partLandedOf", () => {
  const done = (id: string): WriteResult => ({ kind: "done", id, state: "LANDED" });
  const refused = (id: string): WriteResult => ({
    kind: "refused",
    id,
    errors: [{ code: "BAD_INPUT", message: "", field: null }],
  });

  it("names the landed tags and citations by their place, once the thing itself landed", () => {
    expect(partLandedOf([done("a"), done("b"), refused("c"), refused("d"), done("e")], 2, 2)).toEqual({
      tags: [true, false],
      references: [false, true],
    });
  });

  it("counts only the rest", () => {
    expect(restOf({ tags: [true, false], references: [false, true] })).toBe(2);
    expect(restOf({ tags: [], references: [false] })).toBe(1);
  });

  it("SealFaultBug.md:73 a tag taken without its post is no landed part", () => {
    expect(partLandedOf([refused("a"), done("b")], 1, 0)).toBeNull();
    expect(partLandedOf([{ kind: "failed", id: "a", cause: new Error("no answer") }, done("b")], 1, 0)).toBeNull();
  });

  it("answers nothing where nothing landed, where all did, or where the batch is not the one staged here", () => {
    expect(partLandedOf([refused("a"), refused("b")], 1, 0)).toBeNull();
    expect(partLandedOf([done("a"), done("b")], 1, 0)).toBeNull();
    expect(partLandedOf([done("a"), refused("b")], 0, 0)).toBeNull();
    expect(partLandedOf([], 0, 0)).toBeNull();
  });

  it("what landed stays landed when a later press reads no answer for it", () => {
    const lost = (id: string): WriteResult => ({ kind: "failed", id, cause: new Error("no answer") });
    const before = { tags: [true], references: [false] };
    expect(partLandedOf([lost("a"), lost("b"), lost("c")], 1, 1, before)).toEqual(before);
  });

  it("a definite later answer always wins over what was remembered", () => {
    const lost = (id: string): WriteResult => ({ kind: "failed", id, cause: new Error("no answer") });
    const expired = (id: string): WriteResult => ({
      kind: "refused",
      id,
      errors: [{ code: "STAGED_WRITE_EXPIRED", message: "", field: null }],
    });
    const before = { tags: [true], references: [false] };
    expect(partLandedOf([lost("a"), refused("b"), refused("c")], 1, 1, before)).toEqual({ tags: [false], references: [false] });
    expect(partLandedOf([lost("a"), { kind: "rejectedByDevice", id: "b", reason: "no" }, lost("c")], 1, 1, before)).toEqual({
      tags: [false],
      references: [false],
    });
    // The post itself is over: nothing of it reads Landed.
    expect(partLandedOf([expired("a"), lost("b"), lost("c")], 1, 1, before)).toBeNull();
  });
});

// DidntSign.md:61: `may or may not have gone through` is an approval's that left
// and was not heard, never a read's that failed.
describe("restUnheard", () => {
  const done = (id: string): WriteResult => ({ kind: "done", id, state: "RELAYING" });
  const lost = (id: string): WriteResult => ({ kind: "failed", id, cause: new TypeError("Failed to fetch") });
  const unsent = (id: string): WriteResult => ({ ...lost(id), approvalNeverLeft: true }) as WriteResult;
  const landed = { tags: [false], references: [] };

  it("counts an approval of the rest that got no answer", () => {
    expect(restUnheard([done("p"), lost("t")])).toBe(true);
    expect(restUnheard([done("p"), lost("t")], { landed, unheard: false })).toBe(true);
    expect(restUnheard([done("p"), unsent("t")])).toBe(false);
  });

  it("counts no failed read of an act that landed before: the batch was not read whole, and nothing was sent", () => {
    expect(restUnheard([lost("p"), unsent("t")], { landed, unheard: false })).toBe(false);
    expect(restUnheard([lost("p"), lost("t")], { landed, unheard: false })).toBe(false);
  });

  it("counts an approval whose outcome the server does not know, as the row's Retry does", () => {
    const unknown: WriteResult = { kind: "refused", id: "t", errors: [{ code: "APPROVAL_OUTCOME_UNKNOWN", message: "", field: null }] };
    expect(restUnheard([done("p"), unknown])).toBe(true);
    expect(restUnheard([done("p"), unknown], { landed, unheard: false })).toBe(true);
  });

  it("keeps what an earlier press was read to have left unheard where nothing was sent since", () => {
    expect(restUnheard([lost("p"), unsent("t")], { landed, unheard: true })).toBe(true);
  });
});

// NetworkError.md:91: the limit is said by its own line, on every leg.
describe("the attempt limit", () => {
  const limited = (id: string): WriteResult => ({ kind: "refused", id, errors: [{ code: "RATE_LIMITED", message: "", field: null }] });
  const refused = (id: string): WriteResult => ({ kind: "refused", id, errors: [{ code: "INTERNAL", message: "", field: null }] });
  const lost = (id: string): WriteResult => ({ kind: "failed", id, cause: new TypeError("Failed to fetch") });
  const done = (id: string): WriteResult => ({ kind: "done", id, state: "RELAYING" });

  it("is the seal's line for an approval, unless another act was answered for itself", () => {
    for (const read of [sealFaultOfPost, sealFaultOfReply]) {
      expect(read([done("p"), limited("t")], refs)).toEqual({ kind: "limited" });
      expect(read([limited("p"), lost("t")], refs)).toEqual({ kind: "limited" });
      expect(read([done("p"), limited("t"), refused("c")], refs)).toEqual({ kind: "notThrough", line: NOT_THROUGH_LINE });
    }
  });

  it("is the seal's line for a read before the prepare", () => {
    expect(sealFaultOfOutcome({ kind: "refused", errors: [{ code: "RATE_LIMITED", message: "", field: null }] })).toEqual({ kind: "limited" });
    expect(sealFaultOfOutcome({ kind: "failed", cause: new TypeError("Failed to fetch") })).toEqual({ kind: "offline" });
  });

  it("hides no approval that got no word back", () => {
    expect(restUnheard([done("p"), limited("t"), lost("c")])).toBe(true);
    expect(restUnheard([done("p"), limited("t")])).toBe(false);
  });
});

// NetworkError.md:89, only on the server's own answer that each act left expired.
describe("the post's seal over a rest that expired", () => {
  const done = (id: string): WriteResult => ({ kind: "done", id, state: "LANDED" });
  const over = (id: string): WriteResult => ({
    kind: "refused",
    id,
    errors: [{ code: "STAGED_WRITE_EXPIRED", message: "", field: null }],
  });
  const lost = (id: string): WriteResult => ({ kind: "failed", id, cause: new TypeError("Failed to fetch") });

  it("reads not through where everything left expired, and the no-answer fault beside an act still open", () => {
    expect(sealFaultOfPost([done("p"), over("t"), over("c")], refs)).toEqual({ kind: "notThrough", line: NOT_THROUGH_LINE });
    expect(sealFaultOfPost([done("p"), done("t"), over("c")], refs)).toEqual({ kind: "notThrough", line: NOT_THROUGH_LINE });
    expect(sealFaultOfPost([done("p"), over("t"), lost("c")], refs)).toEqual({ kind: "offline" });
    expect(sealFaultOfPost([lost("p"), over("t"), over("c")], refs)).toEqual({ kind: "offline" });
  });

  // An act expired beside one still open: the line at once, whatever the open
  // one was answered, unless that says more than that nothing went through.
  it("one act expired beside one still open reads not through at the open seal too", () => {
    const NOT_THROUGH = { kind: "notThrough", line: NOT_THROUGH_LINE };
    const neverLeft = (id: string) => ({ ...lost(id), approvalNeverLeft: true }) as WriteResult;
    const mixed = [done("p"), over("t"), neverLeft("c")];
    expect(sealFaultOverExpiry(mixed, sealFaultOfPost(mixed, refs))).toEqual(NOT_THROUGH);
    for (const said of [
      { kind: "offline", noWordBack: true },
      { kind: "notThrough", line: UNVERIFIED_LINE },
      { kind: "limited" },
      { kind: "bug", partOut: true },
      { kind: "row", targetId: "p-1" },
    ] as const) {
      expect(sealFaultOverExpiry(mixed, said)).toBe(said);
    }
    const offline = { kind: "offline" } as const;
    expect(sealFaultOverExpiry([done("p"), done("t"), neverLeft("c")], offline)).toBe(offline);
    expect(sealFaultOverExpiry([lost("p"), over("t"), over("c")], offline)).toBe(offline);
  });
});
