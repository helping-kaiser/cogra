// The reference section (D15, D20). Named apart
// from the 2.3 tag-entry suite on purpose: the two sections are
// siblings, and a failure should say which one broke.

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { referenceDrafts } from "@/lib/references/claims";
import { newReferenceDraft, referenceChanges, type ReferenceDraft } from "@/lib/references/draft";
import { ReferenceEntryField } from "./reference-entry-field";

function mention(id: string, handle: string): ReferenceDraft {
  return newReferenceDraft(id, {
    kind: "User",
    label: `@${handle}`,
    href: `/u/${handle}`,
  });
}

describe("ReferenceEntryField", () => {
  function renderSection(
    references: readonly ReferenceDraft[],
    onChange = vi.fn(),
    cap: number | null = 10,
    onOpenPicker = vi.fn(),
  ) {
    render(
      <ReferenceEntryField
        references={references}
        onChange={onChange}
        cap={cap}
        testIdPrefix="compose"
        onOpenPicker={onOpenPicker}
      />,
    );
    return onChange;
  }

  it("opens the host's picker from the add door, even at the batch cap", () => {
    const onOpenPicker = vi.fn();
    const full = Array.from({ length: 10 }, (_, i) => mention(`u-${i}`, `u${i}`));
    renderSection(full, vi.fn(), 10, onOpenPicker);
    const door = screen.getByTestId("compose-reference-add");
    expect(door).not.toBeDisabled();
    fireEvent.click(door);
    expect(onOpenPicker).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("compose-reference-cap")).not.toBeInTheDocument();
  });

  it("removes a drafted reference from its chip", () => {
    const onChange = renderSection([mention("u-ada", "ada"), mention("u-bob", "bob")]);
    fireEvent.click(screen.getByTestId("compose-reference-0-remove"));
    const [remaining] = onChange.mock.calls[0] as [readonly ReferenceDraft[]];
    expect(remaining.map((reference) => reference.targetId)).toEqual(["u-bob"]);
  });

  it("opens a chip's own sliders and reports the state on the label", () => {
    renderSection([mention("u-ada", "ada")]);
    const label = screen.getByTestId("compose-reference-0-select");
    expect(label).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(label);
    expect(label).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("compose-reference-0-relevance")).toBeInTheDocument();
    expect(screen.getByTestId("compose-reference-0-support")).toBeInTheDocument();
  });

  it("tunes one chip's parameters without touching the others", () => {
    const onChange = renderSection([mention("u-ada", "ada"), mention("u-bob", "bob")]);
    fireEvent.click(screen.getByTestId("compose-reference-1-select"));
    fireEvent.change(screen.getByTestId("compose-reference-1-support"), {
      target: { value: "-0.5" },
    });
    const [next] = onChange.mock.calls[0] as [readonly ReferenceDraft[]];
    expect(next[0].support).toBe(0.1);
    expect(next[1].support).toBe(-0.5);
  });

  it("routes a field-level refusal onto the offending chip", () => {
    render(
      <ReferenceEntryField
        references={[mention("u-ada", "ada"), mention("u-bob", "bob")]}
        onChange={vi.fn()}
        fieldErrors={{ 1: "That target can't be referenced." }}
        testIdPrefix="compose"
        onOpenPicker={vi.fn()}
      />,
    );
    expect(screen.getByTestId("compose-reference-error-1")).toHaveTextContent(
      "That target can't be referenced.",
    );
    expect(screen.queryByTestId("compose-reference-error-0")).not.toBeInTheDocument();
  });

  // THE COMPOSER'S HOST (ComposeDetails.md): a staged citation's pair is set
  // in `RefPair`, committed on Done and dropped on every other way out.
  describe("on the composer — the pair in its sheet", () => {
    function SheetHost({ initial }: { initial: readonly ReferenceDraft[] }) {
      const [references, setReferences] = useState(initial);
      return (
        <>
          <ReferenceEntryField
            references={references}
            onChange={setReferences}
            cap={10}
            testIdPrefix="compose"
            onOpenPicker={vi.fn()}
            pairs="sheet"
          />
          <output data-testid="state">
            {JSON.stringify(
              references.map(({ targetId, relevance, support }) => ({ targetId, relevance, support })),
            )}
          </output>
        </>
      );
    }
    const staged = () =>
      JSON.parse(screen.getByTestId("state").textContent ?? "[]") as {
        targetId: string;
        relevance: number;
        support: number;
      }[];
    const pairSheet = () => screen.getByTestId("compose-reference-pair") as HTMLDialogElement;

    it("opens the citation's pair in a sheet titled by it, and Done carries the pair", () => {
      render(<SheetHost initial={[mention("u-ada", "ada"), mention("u-bob", "bob")]} />);
      fireEvent.click(screen.getByTestId("compose-reference-1-select"));
      expect(pairSheet().open).toBe(true);
      expect(pairSheet()).toHaveAttribute("aria-label", "@bob");
      // No sliders stand under the chip — the pair is the sheet's.
      expect(screen.queryByTestId("compose-reference-1-relevance")).not.toBeInTheDocument();
      expect(screen.getByTestId("compose-reference-pair-exact")).toHaveTextContent("+0.10 / +0.10");

      fireEvent.click(screen.getByTestId("compose-reference-pair-exact-route"));
      fireEvent.change(screen.getByTestId("compose-reference-pair-tracks-interest"), {
        target: { value: "-0.5" },
      });
      // Nothing reaches the staged citation while the sheet is up.
      expect(staged()[1]!.support).toBe(0.1);
      fireEvent.click(screen.getByTestId("compose-reference-pair-done"));
      expect(staged()).toEqual([
        { targetId: "u-ada", relevance: 0.1, support: 0.1 },
        { targetId: "u-bob", relevance: 0.1, support: -0.5 },
      ]);
    });

    it("drops what the sheet staged on a scrim tap or a close request", () => {
      render(<SheetHost initial={[mention("u-ada", "ada")]} />);
      fireEvent.click(screen.getByTestId("compose-reference-0-select"));
      fireEvent.click(screen.getByTestId("compose-reference-pair-exact-route"));
      fireEvent.change(screen.getByTestId("compose-reference-pair-tracks-directed"), {
        target: { value: "0.9" },
      });
      fireEvent.click(pairSheet());
      expect(staged()[0]).toEqual({ targetId: "u-ada", relevance: 0.1, support: 0.1 });

      fireEvent.click(screen.getByTestId("compose-reference-0-select"));
      fireEvent.click(screen.getByTestId("compose-reference-pair-exact-route"));
      fireEvent.change(screen.getByTestId("compose-reference-pair-tracks-directed"), {
        target: { value: "0.9" },
      });
      act(() => pairSheet().close());
      expect(staged()[0]).toEqual({ targetId: "u-ada", relevance: 0.1, support: 0.1 });
    });

    it("takes a citation out on the spot from its ×, with no dialog", () => {
      render(<SheetHost initial={[mention("u-ada", "ada")]} />);
      fireEvent.click(screen.getByTestId("compose-reference-0-remove"));
      expect(staged()).toEqual([]);
      expect(screen.queryByTestId("compose-reference-pair")).not.toBeInTheDocument();
    });

    // EditCompose.md:55-57 and CommentEdit.md:69-71: a standing citation whose
    // target was removed keeps its row, wearing the removed-mark face, with
    // Removed by its author where the name stood, and keeps its pair, its
    // sheet and its ×; RefPairEdit.md:17-21 titles the sheet by the mark and
    // never says the removed post's name.
    it("draws a standing citation whose target was removed by its mark, everywhere it is named", () => {
      const [removed] = referenceDrafts([
        {
          targetId: "l1-tide",
          relevance: 0.4,
          support: 0.2,
          withdrawalCost: 1,
          rawRelevance: 0.4,
          rawSupport: 0.2,
          pending: false,
          target: {
            __typename: "Post",
            id: "p-tide",
            title: { value: "Sunday at the tide market" },
            author: { handle: "mira" },
            removal: { by: "AUTHOR" },
          },
        },
      ]);
      render(<SheetHost initial={[removed!]} />);
      expect(screen.getByTestId("compose-reference-0-name")).toHaveTextContent("Removed by its author");
      expect(screen.getByTestId("compose-reference-0")).not.toHaveTextContent("Sunday at the tide market");
      expect(screen.getByTestId("compose-reference-0-remove")).toHaveAccessibleName(
        "Remove this citation: Post, Removed by its author",
      );
      const select = screen.getByTestId("compose-reference-0-select");
      expect(select).toHaveAccessibleName("Post, Removed by its author — set how it relates");
      fireEvent.click(select);
      expect(pairSheet().open).toBe(true);
      expect(pairSheet()).toHaveAttribute("aria-label", "Post, Removed by its author");
      expect(screen.getByTestId("compose-reference-pair-exact-route")).toHaveTextContent(
        "Set exact values for Post, Removed by its author",
      );
      expect(pairSheet()).not.toHaveTextContent("Sunday at the tide market");
      // The pair stands as it does for a live target.
      expect(screen.getByTestId("compose-reference-pair-exact")).toHaveTextContent("+0.40 / +0.20");
    });

    // EditCompose.md:57, CommentEdit.md:71: the platform's line, wrapping and
    // never cut, and every control named by it. RefPairEdit.md:21: never the name.
    it("reads a target CoGra removed by the platform's line, whole, in the row and its sheet", () => {
      const [removed] = referenceDrafts([
        {
          targetId: "l1-tide",
          relevance: 0.4,
          support: 0.2,
          withdrawalCost: 1,
          rawRelevance: 0.4,
          rawSupport: 0.2,
          pending: false,
          target: {
            __typename: "Post",
            id: "p-tide",
            title: { value: "Sunday at the tide market" },
            author: { handle: "mira" },
            removal: { by: "PLATFORM" },
          },
        },
      ]);
      render(<SheetHost initial={[removed!]} />);
      const name = screen.getByTestId("compose-reference-0-name");
      expect(name).toHaveTextContent(/^Removed under the platform's rules$/);
      expect(name).not.toHaveClass("truncate");
      expect(screen.getByTestId("compose-reference-0-remove")).toHaveAccessibleName(
        "Remove this citation: Post, Removed under the platform's rules",
      );
      fireEvent.click(screen.getByTestId("compose-reference-0-select"));
      expect(pairSheet()).toHaveAttribute("aria-label", "Post, Removed under the platform's rules");
      expect(document.body).not.toHaveTextContent("Removed by its author");
      expect(document.body).not.toHaveTextContent("Sunday at the tide market");
    });

    // EditCompose.md:57, CommentEdit.md:71 name the row for a passed proposal's
    // removal, and the row's controls are named by its mark. The sheet's title
    // and its non-drag route have RefPairEdit.md:17, :19 alone, which give the
    // author's words for every removed target.
    it.each(["Post", "Comment"])("reads a %s a passed proposal removed by the platform's line in the row, whole", (typename) => {
      const [removed] = referenceDrafts([
        {
          targetId: "l1-tide",
          relevance: 0.4,
          support: 0.2,
          withdrawalCost: 1,
          rawRelevance: 0.4,
          rawSupport: 0.2,
          pending: false,
          target: {
            __typename: typename,
            id: "p-tide",
            title: { value: "Sunday at the tide market" },
            content: { value: "What the tide left" },
            author: { handle: "mira" },
            removal: { by: "MODERATION" },
          },
        },
      ]);
      render(<SheetHost initial={[removed!]} />);
      const name = screen.getByTestId("compose-reference-0-name");
      expect(name).toHaveTextContent(/^Removed under the platform's rules$/);
      expect(name).not.toHaveClass("truncate");
      expect(screen.getByTestId("compose-reference-0")).not.toHaveTextContent("Removed by its author");
      expect(screen.getByTestId("compose-reference-0-remove")).toHaveAccessibleName(
        `Remove this citation: ${typename}, Removed under the platform's rules`,
      );
      const select = screen.getByTestId("compose-reference-0-select");
      expect(select).toHaveAccessibleName(`${typename}, Removed under the platform's rules — set how it relates`);
      fireEvent.click(select);
      expect(pairSheet()).toHaveAttribute("aria-label", `${typename}, Removed by its author`);
      expect(screen.getByTestId("compose-reference-pair-exact-route")).toHaveTextContent(
        `Set exact values for ${typename}, Removed by its author`,
      );
      expect(document.body).not.toHaveTextContent("Sunday at the tide market");
      expect(document.body).not.toHaveTextContent("What the tide left");
    });
  });

  // RefPairEdit.md:5-7 names the edit the sheet was opened from, at the raised
  // class its board draws; RefPair.jsx asks no height class.
  it.each([
    [undefined, 10, "Signed with the post, as its own action.", /^min\(62dvh,/],
    ["post", null, "Signed with the post, as its own action.", /^min\(88dvh,/],
    ["comment", null, "Signed with the comment, as its own action.", /^min\(88dvh,/],
  ] as const)("reads its foot's line and takes its height by what opened it (edit: %s)", (edit, cap, line, height) => {
    render(
      <ReferenceEntryField
        references={[mention("u-ada", "ada")]}
        onChange={vi.fn()}
        cap={cap}
        testIdPrefix="compose"
        onOpenPicker={vi.fn()}
        pairs="sheet"
        edit={edit}
      />,
    );
    fireEvent.click(screen.getByTestId("compose-reference-0-select"));
    expect(screen.getByTestId("compose-reference-pair-note").textContent).toBe(line);
    expect(screen.getByTestId("compose-reference-pair").style.maxHeight).toMatch(height);
  });
});

// A CITATION THE POST OR COMMENT ALREADY CARRIES (RefPairEdit.md): its records
// net, so the sheet's pick is one record added to what stands.
describe("ReferenceEntryField on an edit, over a standing citation", () => {
  const PAIR = "post-edit-reference-pair";
  type Standing = { raw?: readonly [number, number]; cost?: number };

  /** A citation as the edit's read serves it: the pair is the raw sum, clipped. */
  function standing(id: string, handle: string, { raw = [0.1, 0.1], cost = 1 }: Standing = {}): ReferenceDraft {
    const clip = (value: number) => Math.min(1, Math.max(-1, value));
    return {
      ...mention(id, handle),
      relevance: clip(raw[0]),
      support: clip(raw[1]),
      rawRelevance: raw[0],
      rawSupport: raw[1],
      withdrawalCost: cost,
    };
  }

  function EditHost({
    loaded,
    initial = loaded,
    edit = "post",
  }: {
    loaded: readonly ReferenceDraft[];
    initial?: readonly ReferenceDraft[];
    edit?: "post" | "comment";
  }) {
    const [references, setReferences] = useState(initial);
    return (
      <>
        <ReferenceEntryField
          references={references}
          loaded={loaded}
          onChange={setReferences}
          cap={null}
          testIdPrefix="post-edit"
          onOpenPicker={vi.fn()}
          pairs="sheet"
          edit={edit}
        />
        <output data-testid="changes">
          {JSON.stringify(
            referenceChanges(loaded, references).map(({ kind, reference }) => [
              kind,
              reference.targetId,
              reference.relevance,
              reference.support,
            ]),
          )}
        </output>
      </>
    );
  }

  const changes = () => JSON.parse(screen.getByTestId("changes").textContent ?? "[]") as unknown[];
  const sheet = () => screen.getByTestId(PAIR) as HTMLDialogElement;
  const open = (index = 0) => fireEvent.click(screen.getByTestId(`post-edit-reference-${index}-select`));
  const text = (part: string) => screen.getByTestId(`${PAIR}-${part}`).textContent;
  const done = () => fireEvent.click(screen.getByTestId(`${PAIR}-done`));
  /** Moves the pick by the sheet's own non-drag route. */
  function pick(directed: number, interest: number) {
    if (screen.queryByTestId(`${PAIR}-tracks`) === null) {
      fireEvent.click(screen.getByTestId(`${PAIR}-exact-route`));
    }
    fireEvent.change(screen.getByTestId(`${PAIR}-tracks-directed`), { target: { value: String(directed) } });
    fireEvent.change(screen.getByTestId(`${PAIR}-tracks-interest`), { target: { value: String(interest) } });
  }

  it("RefPairEdit.md:3 opens the pick at the origin, under what stands and over what it comes to", () => {
    render(<EditHost loaded={[standing("u-ada", "ada", { raw: [0.4, -0.2] })]} />);
    open();
    expect(sheet().open).toBe(true);
    expect(sheet()).toHaveAttribute("aria-label", "@ada");
    expect(text("current-label")).toBe("Current");
    expect(text("current-exact")).toBe("+0.40 / −0.20");
    expect(text("pick-label")).toBe("Your pick");
    expect(text("exact")).toBe("+0.00 / +0.00");
    expect(text("landing-label")).toBe("Resulting");
    expect(text("landing-exact")).toBe("+0.40 / −0.20");
  });

  it("speaks each readout by its two questions, never by an opinion's word", () => {
    render(<EditHost loaded={[standing("u-ada", "ada", { raw: [0.4, -0.2] })]} />);
    open();
    expect(text("current-spoken")).toBe("Current: How much it leans on this +0.40, For or against −0.20");
    expect(text("spoken")).toBe("Your pick: How much it leans on this +0.00, For or against +0.00");
    expect(text("landing-spoken")).toBe("Resulting: How much it leans on this +0.40, For or against −0.20");
  });

  it("RefPairEdit.md:25 stages the pick as one record added, and the row reads what it comes to", async () => {
    render(<EditHost loaded={[standing("u-ada", "ada")]} />);
    open();
    pick(0.2, 0);
    // 0.10 + 0.20 = 0.30; 0.10 + 0 = 0.10.
    expect(text("current-exact")).toBe("+0.10 / +0.10");
    expect(text("landing-exact")).toBe("+0.30 / +0.10");
    expect(changes()).toEqual([]);
    done();
    await waitFor(() => expect(sheet().open).toBe(false));
    expect(changes()).toEqual([["reference", "u-ada", 0.2, 0]]);
    expect(screen.getByTestId("post-edit-reference-0")).toHaveTextContent("+0.30 / +0.10");
  });

  it("reads a result past the range clipped, and still stages the pick", () => {
    render(<EditHost loaded={[standing("u-ada", "ada", { raw: [0.9, 0.1] })]} />);
    open();
    pick(0.5, 0);
    // 0.90 + 0.50 = 1.40, read as +1.00.
    expect(text("landing-exact")).toBe("+1.00 / +0.10");
    done();
    expect(changes()).toEqual([["reference", "u-ada", 0.5, 0]]);
  });

  it("adds to the raw sum of a citation that already reads the whole range", () => {
    render(<EditHost loaded={[standing("u-ada", "ada", { raw: [1.4, 0.1], cost: 2 })]} />);
    open();
    expect(text("current-exact")).toBe("+1.00 / +0.10");
    pick(-0.5, 0);
    // 1.40 - 0.50 = 0.90, not 1.00 - 0.50.
    expect(text("landing-exact")).toBe("+0.90 / +0.10");
  });

  it("RefPairEdit.md:27 stages nothing on Done over a pick at the origin", async () => {
    render(<EditHost loaded={[standing("u-ada", "ada")]} />);
    open();
    done();
    await waitFor(() => expect(sheet().open).toBe(false));
    expect(changes()).toEqual([]);
    open();
    pick(0.2, 0.2);
    pick(0, 0);
    done();
    expect(changes()).toEqual([]);
    expect(screen.getByTestId("post-edit-reference-0")).toHaveTextContent("+0.10 / +0.10");
  });

  it("RefPairEdit.md:29-31 stages nothing on the scrim or a close request", async () => {
    render(<EditHost loaded={[standing("u-ada", "ada")]} />);
    open();
    pick(0.2, 0.2);
    fireEvent.click(sheet());
    await waitFor(() => expect(sheet().open).toBe(false));
    open();
    expect(text("exact")).toBe("+0.00 / +0.00");
    pick(0.2, 0.2);
    act(() => sheet().close());
    expect(changes()).toEqual([]);
  });

  it("opens again at the origin over what stands, and a second pick takes the first one's place", () => {
    render(<EditHost loaded={[standing("u-ada", "ada")]} />);
    open();
    pick(0.2, 0);
    done();
    open();
    expect(text("current-exact")).toBe("+0.10 / +0.10");
    expect(text("exact")).toBe("+0.00 / +0.00");
    pick(0.4, 0.1);
    expect(text("landing-exact")).toBe("+0.50 / +0.20");
    done();
    expect(changes()).toEqual([["reference", "u-ada", 0.4, 0.1]]);
  });

  it("RefPairEdit.md:13-15 swaps the field for two tracks from the origin, the readouts and Done staying", () => {
    render(<EditHost loaded={[standing("u-ada", "ada")]} />);
    open();
    const route = screen.getByTestId(`${PAIR}-exact-route`);
    expect(route).toHaveTextContent("Set exact values for @ada");
    expect(screen.getByTestId(`${PAIR}-field`)).toBeInTheDocument();
    fireEvent.click(route);
    expect(screen.queryByTestId(`${PAIR}-field`)).not.toBeInTheDocument();
    expect(screen.getByTestId(`${PAIR}-tracks-directed`)).toHaveValue("0");
    expect(screen.getByTestId(`${PAIR}-tracks-swap`)).toHaveTextContent("Type exact values");
    for (const part of ["current", "pick", "landing", "done"]) {
      expect(screen.getByTestId(`${PAIR}-${part}`)).toBeInTheDocument();
    }
  });

  it.each([
    ["post", 1, "Signed with the post, as its own action. Removing it signs 1 thing."],
    ["comment", 3, "Signed with the comment, as its own action. Removing it signs 3 things."],
  ] as const)("RefPairEdit.md:5-7 names the %s and what removing signs over the foot", (edit, cost, line) => {
    render(<EditHost loaded={[standing("u-ada", "ada", { cost })]} edit={edit} />);
    open();
    expect(text("note")).toBe(line);
    const remove = screen.getByRole("button", { name: "Remove citation" });
    expect(remove).toHaveAccessibleDescription(line.slice(line.indexOf("Removing")));
    expect(sheet().style.maxHeight).toMatch(/^min\(88dvh,/);
  });

  it("Remove citation stages exactly what the row's × stages, and closes the sheet", async () => {
    const loaded = [standing("u-ada", "ada", { raw: [1.4, 0.1], cost: 2 }), standing("u-bob", "bob")];
    const { unmount } = render(<EditHost loaded={loaded} />);
    fireEvent.click(screen.getByTestId("post-edit-reference-0-remove"));
    const byCross = changes();
    unmount();

    render(<EditHost loaded={loaded} />);
    open();
    pick(0.2, 0.2);
    fireEvent.click(screen.getByTestId(`${PAIR}-remove`));
    await waitFor(() => expect(sheet().open).toBe(false));
    // The title holds through the sheet's exit: never the next row's name.
    expect(sheet()).toHaveAttribute("aria-label", "@ada");
    expect(changes()).toEqual(byCross);
    expect(byCross).toEqual([["withdraw", "u-ada", 1, 0.1]]);
  });

  it("reads a pick that takes the citation to nothing, or to one zero, in words", () => {
    render(<EditHost loaded={[standing("u-ada", "ada")]} />);
    open();
    pick(-0.1, -0.1);
    expect(screen.getByTestId(`${PAIR}-landing`)).toHaveTextContent("This takes you back to zero.");
    pick(-0.1, 0);
    expect(screen.getByTestId(`${PAIR}-landing`)).toHaveTextContent("this won't shape anyone's feed.");
  });

  it("RefPairEdit.md:17-23 calls a removed target by its mark, everything else standing", () => {
    const [removed] = referenceDrafts([
      {
        targetId: "l1-tide",
        relevance: 0.4,
        support: 0.2,
        withdrawalCost: 1,
        rawRelevance: 0.4,
        rawSupport: 0.2,
        pending: false,
        target: {
          __typename: "Post",
          id: "p-tide",
          title: { value: "Sunday at the tide market" },
          author: { handle: "mira" },
          removal: { by: "AUTHOR" },
        },
      },
    ]);
    render(<EditHost loaded={[removed!]} />);
    open();
    expect(sheet()).toHaveAttribute("aria-label", "Post, Removed by its author");
    expect(text("exact-route")).toBe("Set exact values for Post, Removed by its author");
    expect(sheet()).not.toHaveTextContent("Sunday at the tide market");
    expect(text("current-exact")).toBe("+0.40 / +0.20");
    pick(0.1, 0);
    expect(screen.getByTestId(`${PAIR}-remove`)).toBeInTheDocument();
    done();
    expect(changes()).toEqual([["reference", "p-tide", 0.1, 0]]);
  });

  // A citation added in this same edit stands nowhere yet: its pair is the
  // whole of its one record (RefPair.md:11), so its sheet stays the composer's.
  it("keeps the composer's sheet for a citation added in this edit", () => {
    render(<EditHost loaded={[]} initial={[mention("u-ada", "ada")]} />);
    open();
    expect(text("exact")).toBe("+0.10 / +0.10");
    expect(screen.queryByTestId(`${PAIR}-landing`)).not.toBeInTheDocument();
    expect(screen.queryByTestId(`${PAIR}-remove`)).not.toBeInTheDocument();
    pick(0.3, 0.1);
    done();
    expect(changes()).toEqual([["reference", "u-ada", 0.3, 0.1]]);
  });

  it("ReferencePicker.md:21 draws a withdrawn citation picked again as it stands", () => {
    render(
      <EditHost loaded={[standing("u-ada", "ada", { raw: [0.4, 0.3] })]} initial={[mention("u-ada", "ada")]} />,
    );
    expect(screen.getByTestId("post-edit-reference-0")).toHaveTextContent("+0.40 / +0.30");
    expect(changes()).toEqual([]);
  });
});
