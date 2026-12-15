// The trace's words and figures, read off one answer (FeedEntry.md,
// RankPath.md, RankHop.md, RankRecords.md; copy-voice, *The score
// drill-down*). Names follow the packet's test list (score-readout §9).

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  ADA,
  MIRA,
  NAMED,
  NOW,
  POST_CREATED,
  POST_ID,
  SOL,
  borrowedAnswer,
  clippedAnswer,
  ownAnswer,
} from "./trace-fixtures";
import {
  CLIPPED_RECORDS,
  foldNote,
  levelOne,
  levelOneNote,
  memberPairs,
  memberSum,
  morePathsWords,
  pathNewest,
  pathValue,
  placeNote,
  recordAge,
  recordWhat,
  recordsLineStands,
  recordsNote,
  spokenTrace,
  stepAge,
  stepNoteTitle,
  stepSecondLine,
  stepTitle,
  stepsOf,
  throughLine,
  type Named,
  type TraceAnswer,
  type TraceContext,
  type TraceHop,
  type TraceNode,
  type TracePath,
  type TracePerson,
  type TraceRecord,
} from "./trace-model";

const own: TraceContext = {
  viewer: SOL.id,
  borrowed: false,
  named: NAMED,
  targetKind: "post",
  targetCreatedAt: POST_CREATED,
  now: NOW,
};
const borrowed: TraceContext = { ...own, viewer: MIRA.id, borrowed: true };

function centsOf(value: string): number {
  return Math.round(Number(value.replace("−", "-")) * 100);
}

describe("level one (FeedEntry.md)", () => {
  it("the_strongest_four_stand_drawn_and_the_rest_ride_one_quiet_row", () => {
    const { drawn, more } = levelOne(ownAnswer(), false);
    expect(drawn.map((row) => row.value)).toEqual(["+6.80", "+4.20", "+2.60", "+1.10"]);
    expect(more).toEqual({ count: 2, value: "+0.50" });
    expect(morePathsWords(2)).toEqual({ label: "2 more paths", name: "Show 2 more paths" });
    expect(morePathsWords(1)).toEqual({ label: "1 more path", name: "Show 1 more path" });
  });

  it("the_drawn_paths_and_the_quiet_row_add_up_to_the_traces_own_score", () => {
    for (const unfolded of [false, true]) {
      const { drawn, more } = levelOne(ownAnswer(), unfolded);
      const sum = drawn.reduce((s, row) => s + centsOf(row.value), 0) + (more ? centsOf(more.value) : 0);
      expect(sum).toBe(1520);
    }
  });

  it("a_trace_whose_figure_differs_from_the_cards_sums_to_its_own_figure", () => {
    // The card wore 15.20 from the feed fetch; the live paths sum to 14.70.
    const live: TraceAnswer = {
      score: 14.7,
      paths: ownAnswer().paths.map((p, i) => (i === 0 ? { ...p, contribution: 6.3 } : p)),
    };
    const { drawn, more } = levelOne(live, false);
    const sum = drawn.reduce((s, row) => s + centsOf(row.value), 0) + centsOf(more!.value);
    expect(sum).toBe(1470);
  });

  it("the_trace_lists_the_paths_strongest_first — extraction order, never re-sorted", () => {
    const answer: TraceAnswer = {
      score: 1,
      paths: [
        { ...ownAnswer().paths[0]!, contribution: -0.5 },
        { ...ownAnswer().paths[1]!, contribution: 1.5 },
      ],
    };
    expect(levelOne(answer, false).drawn.map((row) => row.value)).toEqual(["−0.50", "+1.50"]);
  });

  it("a_tiny_path_prints_in_significant_digits_the_rest_in_cents", () => {
    const answer: TraceAnswer = {
      score: 1.5031,
      paths: [
        { ...ownAnswer().paths[0]!, contribution: 1.5 },
        { ...ownAnswer().paths[1]!, contribution: 0.0031 },
      ],
    };
    expect(levelOne(answer, true).drawn.map((row) => row.value)).toEqual(["+1.50", "+0.0031"]);
  });

  it("a_tiny_path_reads_the_same_on_its_own_level_what_it_adds", () => {
    const answer: TraceAnswer = {
      score: 0.0031,
      paths: [{ ...ownAnswer().paths[0]!, contribution: 0.0031 }],
    };
    expect(pathValue(answer, 0)).toBe("+0.0031");
  });

  it("a path reads the same value on the list and on its own level", () => {
    expect(pathValue(ownAnswer(), 0)).toBe("+6.80");
  });

  it("the note names the view the paths start from (FeedEntry.md:5-7)", () => {
    expect(levelOneNote(own, null)).toBe("Every path here starts with an opinion you gave.");
    expect(levelOneNote(borrowed, "mira")).toBe("Every path here starts with an opinion @mira gave.");
  });
});

describe("a path's trace (PathTrace, PathRow)", () => {
  const [ada, , , kelWren] = ownAnswer().paths as TracePath[];

  it("the_path_trace_speaks_you_then_the_handle_then_what_reached_you", () => {
    expect(spokenTrace(ada!, own)).toBe("You, then @ada, then what reached you");
    expect(throughLine(ada!, own)).toBe("Through @ada");
  });

  it("a_multi_hop_trace_speaks_several_steps", () => {
    expect(spokenTrace(kelWren!, own)).toBe("You, then several steps, then what reached you");
    expect(throughLine(kelWren!, own)).toBe("Through @kel and @wren");
  });

  it("a_borrowed_trace_leads_with_the_lenders_face_never_you", () => {
    const lent = borrowedAnswer().paths[0]!;
    expect(spokenTrace(lent, borrowed)).toBe("@mira, then @ada, then what reached you");
  });
});

describe("level two (RankPath.md)", () => {
  const ada = ownAnswer().paths[0]!;
  const steps = stepsOf(ada);

  it("a step is one hop when no record crosses two", () => {
    expect(steps).toHaveLength(2);
  });

  it("each_family_reads_its_drawn_step_title — opinion and publish", () => {
    expect(stepTitle(ada, steps[0]!, own)).toBe("Your opinion of @ada");
    expect(stepTitle(ada, steps[1]!, own)).toBe("Published it");
  });

  it("a_borrowed_step_reads_in_the_other_persons_form", () => {
    const lent = borrowedAnswer().paths[0]!;
    expect(stepTitle(lent, stepsOf(lent)[0]!, borrowed)).toBe("Opinion of @ada");
  });

  it("the step's second line counts the opinions behind it; the author's publish says whose rides the post", () => {
    expect(stepSecondLine(ada, steps[0]!, own)).toBe("2 opinions behind it");
    expect(stepSecondLine(ada, steps[1]!, own)).toBe("@ada's own opinion rides the post");
  });

  it("the_authors_publish_is_a_step_aged_as_the_post", () => {
    expect(stepAge(ada, steps[1]!, own)).toBe("2h");
  });

  it("the_paths_newest_age_is_its_last_steps", () => {
    expect(pathNewest(ada, own)).toBe("2h");
  });

  it("every_age_on_the_path_reads_the_ladder", () => {
    expect(stepAge(ada, steps[0]!, own)).toBe("8d");
  });
});

describe("a two-legged record reads as one step (RankPath.md:13; SR-G4)", () => {
  const review: TracePath = {
    nodes: [
      { graphId: "prof:u-sol", id: "u-sol", kind: "USER" },
      { graphId: "prof:u-ada", id: "u-ada", kind: "USER" },
      { graphId: "mint:act:u-ada:4:review", id: "c1", kind: "COMMENT" },
      { graphId: "mint:act:u-tobias:1:publish", id: "p2", kind: "POST" },
    ],
    sign: 1,
    contribution: 1,
    hops: [
      ownAnswer().paths[0]!.hops[0]!,
      ...[0, 1].map(() => ({
        pDirected: 0.4,
        pInterest: 0.2,
        records: [
          {
            id: "act:u-ada:4:review",
            family: "REVIEW" as const,
            act: "GENESIS" as const,
            author: ADA,
            landedAt: new Date(NOW - 3_600_000).toISOString(),
            legs: [
              { role: "A" as const, sourceId: "addr:u-ada", targetId: "mint:act:u-ada:4:review", pDirected: 0.4, pInterest: 0.2, censusUnknown: false },
              { role: "T" as const, sourceId: "mint:act:u-ada:4:review", targetId: "mint:act:u-tobias:1:publish", pDirected: 0.3, pInterest: 0.1, censusUnknown: false },
            ],
          },
        ],
      })),
    ],
  };

  it("a_two_legged_record_reads_as_one_step_naming_what_it_passed", () => {
    const steps = stepsOf(review);
    expect(steps).toHaveLength(2);
    expect(steps[1]!.through).toEqual([2]);
    expect(stepTitle(review, steps[1]!, own)).toBe("Replied to it");
    expect(stepNoteTitle(review, steps[1]!, own)).toBe("@ada replied to it");
  });

  it("a_t_leg_hop_shows_the_t_legs_pair_not_the_actors", () => {
    const step = stepsOf(review)[1]!;
    expect(memberPairs(review, step).map(({ pDirected, pInterest }) => [pDirected, pInterest])).toEqual([[0.3, 0.1]]);
  });
});

describe("level three (RankHop.md)", () => {
  const ada = ownAnswer().paths[0]!;
  const first = stepsOf(ada)[0]!;

  it("the note names the step by its title alone", () => {
    expect(placeNote("Your opinion of @ada")).toBe("Your opinion of @ada");
  });

  it("the fold's note reads in the reader's own word, and leaves the pad out", () => {
    expect(foldNote(ada, first, own)).toBe(
      "You have given @ada two opinions. They add up to one, and that one is what carries.",
    );
  });

  it("another_persons_fold_note_names_them_and_leaves_the_pad_out", () => {
    const lent = borrowedAnswer().paths[0]!;
    expect(foldNote(lent, stepsOf(lent)[0]!, borrowed)).toBe(
      "@mira has given @ada two opinions. They add up to one, and that one is what carries.",
    );
  });

  it("a_clipped_step_says_it_carries_the_limit", () => {
    const clipped = clippedAnswer().paths[0]!;
    const step = stepsOf(clipped)[0]!;
    expect(memberSum(clipped, step).clipped).toBe(true);
    expect(foldNote(clipped, step, own)).toMatch(
      / Added up, they go past the limit an opinion can reach, so the step carries the limit\.$/,
    );
    expect(memberSum(ada, first).clipped).toBe(false);
  });
});

describe("level four (RankRecords.md)", () => {
  const ada = ownAnswer().paths[0]!;
  const first = stepsOf(ada)[0]!;

  it("the_records_open_under_the_line_naming_their_step", () => {
    expect(recordsNote("Your opinion of @ada", 2)).toBe("The two records behind your opinion of @ada.");
    expect(recordsNote("@mira's opinion of @ada", 2)).toBe("The two records behind @mira's opinion of @ada.");
  });

  it("the_records_pairs_add_up_to_the_steps_pair", () => {
    const sum = memberSum(ada, first);
    expect(sum.pDirected).toBeCloseTo(first.hops[0]!.pDirected, 9);
    expect(sum.pInterest).toBeCloseTo(first.hops[0]!.pInterest, 9);
  });

  it("a_record_older_than_thirty_days_wears_a_date", () => {
    const [recent, old] = first.hops[0]!.records;
    expect(recordAge(recent!, NOW)).toBe("8d");
    expect(recordAge(old!, NOW)).toMatch(/^\d\d\.\d\d\.\d{4}$/);
  });

  it("the_records_line_keeps_the_givers_handle_under_a_borrowed_view (RankRecords.md:3,5)", () => {
    const lent = borrowedAnswer().paths[0]!;
    expect(recordsNote(stepNoteTitle(lent, stepsOf(lent)[0]!, borrowed), 2)).toBe(
      "The two records behind @mira's opinion of @ada.",
    );
  });

  // RankRecords.md:7, :9 — one row per record, oldest first.
  it("the_records_under_a_step_stand_oldest_first", () => {
    const pairs = memberPairs(ada, first);
    expect(pairs).toHaveLength(2);
    expect(recordAge(pairs[0]!.record, NOW)).toMatch(/^\d\d\.\d\d\.\d{4}$/);
    expect(recordAge(pairs[1]!.record, NOW)).toBe("8d");
    expect([pairs[0]!.pDirected, pairs[1]!.pDirected]).toEqual([0.1, 0.45]);
  });

  // RankRecords.md:21, :23 — two records name their acts, in the step's voice
  // and for its giver; the board's own pair (`Your first opinion of @ada`,
  // `You added to your opinion of @ada`).
  it("each_record_names_the_act_it_was_in_the_steps_voice", () => {
    const pairs = memberPairs(ada, first);
    expect(pairs.map((_, i) => recordWhat(ada, first, own, pairs, i))).toEqual([
      "Your first opinion of @ada",
      "You added to your opinion of @ada",
    ]);
    const lent = borrowedAnswer().paths[0]!;
    const lentStep = stepsOf(lent)[0]!;
    const lentPairs = memberPairs(lent, lentStep);
    expect(lentPairs.map((_, i) => recordWhat(lent, lentStep, borrowed, lentPairs, i))).toEqual([
      "First opinion of @ada",
      "Added to the opinion of @ada",
    ]);
  });

  it("a_single_record_reads_its_steps_title (RankRecords.md:21)", () => {
    const publish = stepsOf(ada)[1]!;
    const pairs = memberPairs(ada, publish);
    expect(pairs).toHaveLength(1);
    expect(recordWhat(ada, publish, own, pairs, 0)).toBe("Published it");
  });

  it("the clipped floor's line is the drawn one", () => {
    expect(CLIPPED_RECORDS).toBe(
      "Added up, these go past the limit an opinion can reach, so the step carries the limit.",
    );
  });
});

// THE STEP ROW NAMES NO GIVER; THE NOTE AND THE RECORDS' LINE KEEP IT
// (RankPath.md:21-37 against RankHop.md:7 and RankRecords.md:3-5): one
// assertion per step kind × surface × view, the law's words byte for byte.
describe("the step row's words against the note's (RankPath.md:21-37; RankHop.md:7)", () => {
  const TARGET = { graphId: "mint:act:u-ada:1:publish", id: POST_ID, kind: "POST" as const };
  const CITING = { graphId: "mint:act:u-ada:2:publish", id: "p-citing", kind: "POST" as const };
  const TOPIC = { graphId: "name:saltmaps", id: null, kind: "HASHTAG" as const };
  const at = (p: TracePerson) => ({ graphId: `prof:${p.id}`, id: p.id, kind: "USER" as const });
  const named = new Map<string, Named>([
    ...NAMED,
    ["p-citing", { kind: "post", id: "p-citing", title: "The long way home", authorHandle: "ada", createdAt: POST_CREATED }],
  ]);
  const ctx: TraceContext = { ...own, named };
  const lent: TraceContext = { ...borrowed, named };

  function hop(id: string, author: TracePerson | null, family: TraceRecord["family"]): TraceHop {
    return {
      pDirected: 0.4,
      pInterest: 0.2,
      records: [{ id, family, act: "ORDINARY", author, landedAt: POST_CREATED, legs: [] }],
    };
  }
  /** `start → giver`, then the giver's one- or two-legged record of `family` into the post. */
  function into(start: TracePerson, giver: TracePerson, family: TraceRecord["family"], through?: TraceNode): TracePath {
    const record = hop(`act:${giver.id}:7:${family}`, giver, family);
    return {
      nodes: through ? [at(start), at(giver), through, TARGET] : [at(start), at(giver), TARGET],
      sign: 1,
      contribution: 1,
      hops: [hop(`act:${start.id}:1:opinion`, start, "OPINION"), ...(through ? [record, record] : [record])],
    };
  }
  const last = (path: TracePath) => stepsOf(path)[stepsOf(path).length - 1]!;
  const row = (path: TracePath, c: TraceContext) => stepTitle(path, last(path), c);
  const note = (path: TracePath, c: TraceContext) => stepNoteTitle(path, last(path), c);

  const opinionOther = ownAnswer().paths[3]!; // sol → kel → wren → the post
  const kelOfWren = stepsOf(opinionOther)[1]!;
  it("an opinion another gave: the row names no giver, the note keeps them (RankPath.md:23; RankHop.md:7)", () => {
    expect(stepTitle(opinionOther, kelOfWren, ctx)).toBe("Opinion of @wren");
    expect(stepNoteTitle(opinionOther, kelOfWren, ctx)).toBe("@kel's opinion of @wren");
  });

  it("the reader's own opinion in their own view reads in the second person on both (RankPath.md:23,35)", () => {
    const ada = ownAnswer().paths[0]!;
    expect(stepTitle(ada, stepsOf(ada)[0]!, ctx)).toBe("Your opinion of @ada");
    expect(stepNoteTitle(ada, stepsOf(ada)[0]!, ctx)).toBe("Your opinion of @ada");
  });

  it("the lender's opinion under a borrowed view: other-person row, handle in the note (RankPath.md:37; RankHop.md:7)", () => {
    const path = borrowedAnswer().paths[0]!;
    expect(stepTitle(path, stepsOf(path)[0]!, lent)).toBe("Opinion of @ada");
    expect(stepNoteTitle(path, stepsOf(path)[0]!, lent)).toBe("@mira's opinion of @ada");
  });

  it("a borrowed view never reads in the second person, the reader's own step included (RankPath.md:37)", () => {
    const path = borrowedAnswer().paths[2]!; // mira → sol → the post, sol is the reader
    const solsStep = stepsOf(path)[1]!;
    expect(stepTitle(path, solsStep, { ...lent, viewer: SOL.id })).toBe("Opinion of it");
  });

  it("a publish reads Published it; the note keeps the author (RankPath.md:25)", () => {
    const ada = ownAnswer().paths[0]!;
    expect(stepTitle(ada, stepsOf(ada)[1]!, ctx)).toBe("Published it");
    expect(stepNoteTitle(ada, stepsOf(ada)[1]!, ctx)).toBe("@ada published it");
  });

  it("the reader's own publish reads Published it too — no person to put in the second (RankPath.md:25,35)", () => {
    const path = into(MIRA, SOL, "PUBLISH");
    expect(row(path, ctx)).toBe("Published it");
  });

  it("a comment reached through its own writing reads Wrote it (RankPath.md:25)", () => {
    const ada = ownAnswer().paths[0]!;
    const onComment: TraceContext = { ...ctx, targetKind: "comment" };
    expect(stepTitle(ada, stepsOf(ada)[1]!, onComment)).toBe("Wrote it");
    expect(stepNoteTitle(ada, stepsOf(ada)[1]!, onComment)).toBe("@ada wrote it");
  });

  it("a citation reads Cited it in, then the citing post's title (RankPath.md:29)", () => {
    const path = into(SOL, ADA, "REFERENCE", CITING);
    expect(row(path, ctx)).toBe('Cited it in "The long way home"');
    expect(note(path, ctx)).toBe('@ada cited it in "The long way home"');
  });

  it("a citation with a long title stays one string; the row's one line cuts it (RankPath.md:39)", () => {
    const long = "A very long title that runs well past the edge of any phone's row at 360 wide";
    const many = new Map(named).set("p-citing", { kind: "post", id: "p-citing", title: long, authorHandle: "ada", createdAt: POST_CREATED });
    expect(row(into(SOL, ADA, "REFERENCE", CITING), { ...ctx, named: many })).toBe(`Cited it in "${long}"`);
  });

  it("a tag reads Tagged it, then the topic (RankPath.md:31)", () => {
    const path = into(SOL, ADA, "TAG", TOPIC);
    expect(row(path, ctx)).toBe("Tagged it #saltmaps");
    expect(note(path, ctx)).toBe("@ada tagged it #saltmaps");
  });

  it("another's feeling about a topic reads How they feel about (RankPath.md:33)", () => {
    const path: TracePath = {
      nodes: [at(SOL), at(ADA), TOPIC, TARGET],
      sign: 1,
      contribution: 1,
      hops: [hop("act:u-sol:1:opinion", SOL, "OPINION"), hop("act:u-ada:3:affinity", ADA, "AFFINITY"), hop("act:u-ada:4:tag", ADA, "TAG")],
    };
    const feeling = stepsOf(path)[1]!;
    expect(stepTitle(path, feeling, ctx)).toBe("How they feel about #saltmaps");
    expect(stepNoteTitle(path, feeling, ctx)).toBe("How @ada feels about #saltmaps");
  });

  it("the reader's own feeling reads How you feel about, and How they feel about under a borrowed view (RankPath.md:33,37)", () => {
    const mine: TracePath = {
      nodes: [at(SOL), TOPIC, TARGET],
      sign: 1,
      contribution: 1,
      hops: [hop("act:u-sol:3:affinity", SOL, "AFFINITY"), hop("act:u-ada:4:tag", ADA, "TAG")],
    };
    expect(stepTitle(mine, stepsOf(mine)[0]!, ctx)).toBe("How you feel about #saltmaps");
    expect(stepTitle(mine, stepsOf(mine)[0]!, { ...lent, viewer: SOL.id })).toBe("How they feel about #saltmaps");
  });

  it("a step whose giver has no account names no giver on the row; the note keeps the deleted mark", () => {
    const path: TracePath = {
      nodes: [at(SOL), { graphId: "prof:gone", id: null, kind: "USER" }, at(ADA), TARGET],
      sign: 1,
      contribution: 1,
      hops: [hop("act:u-sol:1:opinion", SOL, "OPINION"), hop("act:gone:1:opinion", null, "OPINION"), hop("act:u-ada:1:publish", ADA, "PUBLISH")],
    };
    const gone = stepsOf(path)[1]!;
    expect(stepTitle(path, gone, ctx)).toBe("Opinion of @ada");
    expect(stepNoteTitle(path, gone, ctx)).toBe("A deleted account's opinion of @ada");
    expect(recordsNote(stepNoteTitle(path, gone, ctx), 2)).toBe("The two records behind a deleted account's opinion of @ada.");
  });

  // RankHop.md:11 ALWAYS a deleted giver stands in the note as a deleted
  // account … as A deleted account published it, How a deleted account feels
  // about #saltmaps, or A deleted account's opinion of @tobias.
  describe("a deleted giver in the one step's note (RankHop.md:11)", () => {
    const GONE: TraceNode = { graphId: "prof:gone", id: null, kind: "USER" };
    const goneHop = (family: TraceRecord["family"]) => hop(`act:gone:1:${family.toLowerCase()}`, null, family);

    it("the sidecar and copy-voice rule the words", () => {
      const read = (file: string) => readFileSync(join(process.cwd(), "..", "design", file), "utf8");
      expect(read("designs/canonical/behavior/RankHop.md")).toContain(
        "ALWAYS a deleted giver stands in the note as a deleted account, the naming a removed or deleted thing's author takes, as A deleted account published it, How a deleted account feels about #saltmaps, or A deleted account's opinion of @tobias GIVEN the giver's account is gone",
      );
      expect(read("guidelines/copy-voice.md").replace(/\s+/g, " ")).toContain(
        "gone stands there as `a deleted account` (*Naming a removed or deleted thing*), `A deleted account published it` at the head of the note.",
      );
    });

    it("a publish reads A deleted account published it", () => {
      const path: TracePath = { nodes: [at(SOL), GONE, TARGET], sign: 1, contribution: 1, hops: [hop("act:u-sol:1:opinion", SOL, "OPINION"), goneHop("PUBLISH")] };
      expect(stepNoteTitle(path, stepsOf(path)[1]!, ctx)).toBe("A deleted account published it");
    });

    it("a feeling reads How a deleted account feels about #saltmaps", () => {
      const path: TracePath = {
        nodes: [at(SOL), GONE, TOPIC, TARGET],
        sign: 1,
        contribution: 1,
        hops: [hop("act:u-sol:1:opinion", SOL, "OPINION"), goneHop("AFFINITY"), hop("act:u-ada:4:tag", ADA, "TAG")],
      };
      expect(stepNoteTitle(path, stepsOf(path)[1]!, ctx)).toBe("How a deleted account feels about #saltmaps");
    });

    it("an opinion reads A deleted account's opinion of @ada, and its fold the same subject", () => {
      const path: TracePath = {
        nodes: [at(SOL), GONE, at(ADA), TARGET],
        sign: 1,
        contribution: 1,
        hops: [hop("act:u-sol:1:opinion", SOL, "OPINION"), goneHop("OPINION"), hop("act:u-ada:1:publish", ADA, "PUBLISH")],
      };
      const gone = stepsOf(path)[1]!;
      expect(stepNoteTitle(path, gone, ctx)).toBe("A deleted account's opinion of @ada");
      expect(foldNote(path, gone, ctx)).toMatch(/^A deleted account has given @ada one opinion/);
    });
  });

  // RankHop.md:9 — the reader's own steps of the other families in the
  // reader's own voice, in the reader's own feed (jakob 2026-12-07, point 6 (a)).
  describe("the reader's own steps in the one step's note (RankHop.md:9)", () => {
    const ownStep = (family: TraceRecord["family"], through?: TraceNode): TracePath => into(MIRA, SOL, family, through);

    it("reads You published it, You wrote it, You replied to it, You cited it in, You tagged it, How you feel about", () => {
      expect(note(ownStep("PUBLISH"), ctx)).toBe("You published it");
      expect(note(ownStep("PUBLISH"), { ...ctx, targetKind: "comment" })).toBe("You wrote it");
      expect(note(ownStep("REVIEW"), ctx)).toBe("You replied to it");
      expect(note(ownStep("REFERENCE", CITING), ctx)).toBe('You cited it in "The long way home"');
      expect(note(ownStep("TAG", TOPIC), ctx)).toBe("You tagged it #saltmaps");
      const mine: TracePath = {
        nodes: [at(SOL), TOPIC, TARGET],
        sign: 1,
        contribution: 1,
        hops: [hop("act:u-sol:3:affinity", SOL, "AFFINITY"), hop("act:u-ada:4:tag", ADA, "TAG")],
      };
      expect(stepNoteTitle(mine, stepsOf(mine)[0]!, ctx)).toBe("How you feel about #saltmaps");
    });
  });

  // RankRecords.md:5 ALWAYS no line stands over the records … GIVEN the step
  // is a publish, a comment, a citation or a tag (jakob 2026-12-07, point 7
  // (a); jakob 2026-12-10, records 3).
  it("the records' line is an opinion's alone (RankRecords.md:3-5)", () => {
    const law = readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "behavior", "RankRecords.md"), "utf8");
    expect(law).toContain(
      "ALWAYS no line stands over the records, each row naming the act it was GIVEN the step is a publish, a comment, a citation or a tag",
    );
    const ada = ownAnswer().paths[0]!;
    expect(recordsLineStands(stepsOf(ada)[0]!)).toBe(true);
    expect(recordsLineStands(stepsOf(ada)[1]!)).toBe(false);
    for (const family of ["REVIEW", "REFERENCE", "TAG"] as const) {
      expect(recordsLineStands(stepsOf(into(SOL, ADA, family))[1]!)).toBe(false);
    }
  });

  // RankRecords.md:23-25, copy-voice *The records' own words*: each family's
  // records, two or more behind the step, in both voices.
  describe("the records' own words (RankRecords.md:23-25)", () => {
    const DAY = 86_400_000;
    /** `giver`'s records of `family` into the post, oldest first by `ages` in days. */
    function many(
      giver: TracePerson,
      family: TraceRecord["family"],
      acts: { act: TraceRecord["act"]; pair?: [number, number]; age: number }[],
      through?: TraceNode,
    ): { path: TracePath; words: (c: TraceContext) => string[] } {
      // Delivered newest first, so the order the rows take is the model's own.
      const records: TraceRecord[] = acts
        .map(({ act, pair = [0.2, 0.1], age }, i) => ({
          id: `act:${giver.id}:${i}:${family}`,
          family,
          act,
          author: giver,
          landedAt: new Date(NOW - age * DAY).toISOString(),
          legs: [
            {
              role: "A" as const,
              sourceId: `addr:${giver.id}`,
              targetId: through?.graphId ?? TARGET.graphId,
              pDirected: pair[0],
              pInterest: pair[1],
              censusUnknown: false,
            },
            ...(through
              ? [
                  {
                    role: "T" as const,
                    sourceId: through.graphId,
                    targetId: TARGET.graphId,
                    pDirected: pair[0],
                    pInterest: pair[1],
                    censusUnknown: false,
                  },
                ]
              : []),
          ],
        }))
        .reverse();
      const hopOf: TraceHop = { pDirected: 0.4, pInterest: 0.2, records };
      const opening = hop(`act:${SOL.id}:1:opinion`, SOL, "OPINION");
      const path: TracePath = {
        nodes: through ? [at(SOL), at(giver), through, TARGET] : [at(SOL), at(giver), TARGET],
        sign: 1,
        contribution: 1,
        hops: [opening, ...(through ? [hopOf, hopOf] : [hopOf])],
      };
      const step = last(path);
      return {
        path,
        words: (c) => {
          const pairs = memberPairs(path, step);
          return pairs.map((_, i) => recordWhat(path, step, c, pairs, i));
        },
      };
    }

    it("an opinion: the first, a later one, a walk-back and the vouch, both voices", () => {
      const { words } = many(ADA, "OPINION", [
        { act: "VOUCH", age: 9 },
        { act: "ORDINARY", age: 5 },
        { act: "ORDINARY", age: 3 },
        { act: "WALK_BACK", pair: [0, 0], age: 1 },
      ]);
      const mine = many(SOL, "OPINION", [
        { act: "ORDINARY", age: 9 },
        { act: "ORDINARY", age: 5 },
        { act: "WALK_BACK", pair: [0, 0], age: 1 },
      ]);
      expect(words(ctx)).toEqual([
        "Vouched for it",
        "Added to the opinion of it",
        "Added to the opinion of it",
        "Walked back the opinion of it",
      ]);
      expect(mine.words(ctx)).toEqual([
        "Your first opinion of it",
        "You added to your opinion of it",
        "You walked back your opinion of it",
      ]);
      expect(many(SOL, "OPINION", [{ act: "VOUCH", age: 9 }, { act: "ORDINARY", age: 2 }]).words(ctx)[0]).toBe(
        "You vouched for it",
      );
    });

    it("a feeling about a topic: how they first felt, added to, walked back", () => {
      const { words } = many(ADA, "AFFINITY", [
        { act: "ORDINARY", age: 9 },
        { act: "ORDINARY", age: 5 },
        { act: "WALK_BACK", pair: [0, 0], age: 1 },
      ]);
      expect(words(ctx)).toEqual([
        "How they first felt about it",
        "Added to how they feel about it",
        "Walked back how they feel about it",
      ]);
      expect(many(SOL, "AFFINITY", [{ act: "ORDINARY", age: 9 }, { act: "ORDINARY", age: 2 }]).words(ctx)).toEqual([
        "How you first felt about it",
        "You added to how you feel about it",
      ]);
      // Under a borrowed view even the lender's own step takes the other form.
      expect(many(SOL, "AFFINITY", [{ act: "ORDINARY", age: 9 }, { act: "ORDINARY", age: 2 }]).words(lent)[0]).toBe(
        "How they first felt about it",
      );
    });

    it("a publish and a reply: the first reads the step's title, an edit its own words", () => {
      expect(
        many(ADA, "PUBLISH", [{ act: "GENESIS", age: 9 }, { act: "ORDINARY", age: 2 }]).words(ctx),
      ).toEqual(["Published it", "Edited it"]);
      expect(
        many(ADA, "PUBLISH", [{ act: "GENESIS", age: 9 }, { act: "ORDINARY", age: 2 }]).words({
          ...ctx,
          targetKind: "comment",
        }),
      ).toEqual(["Wrote it", "Edited it"]);
      expect(many(ADA, "REVIEW", [{ act: "GENESIS", age: 9 }, { act: "ORDINARY", age: 2 }]).words(ctx)).toEqual([
        "Replied to it",
        "Edited the reply to it",
      ]);
    });

    it("a citation: the step's title, added to, withdrew", () => {
      const { words } = many(
        ADA,
        "REFERENCE",
        [
          { act: "ORDINARY", age: 9 },
          { act: "ORDINARY", age: 5 },
          { act: "WITHDRAWAL", pair: [0, 0], age: 1 },
        ],
        CITING,
      );
      expect(words(ctx)).toEqual([
        'Cited it in "The long way home"',
        'Added to the citation in "The long way home"',
        'Withdrew the citation in "The long way home"',
      ]);
    });

    // :25 — every tag record reads Tagged it #…, first and later alike; a tag
    // record at (0, 0) is the un-tag (hashtag.md §4), one parameter at zero is
    // still a claim and reads as the tag.
    it("a tag: Tagged it #saltmaps every time, and the un-tag at (0, 0)", () => {
      const { words } = many(
        ADA,
        "TAG",
        [
          { act: "ORDINARY", age: 9 },
          { act: "ORDINARY", age: 5 },
          { act: "ORDINARY", pair: [0, 0.4], age: 3 },
          { act: "ORDINARY", pair: [0, 0], age: 1 },
        ],
        TOPIC,
      );
      expect(words(ctx)).toEqual([
        "Tagged it #saltmaps",
        "Tagged it #saltmaps",
        "Tagged it #saltmaps",
        "Un-tagged it #saltmaps",
      ]);
    });
  });
});
