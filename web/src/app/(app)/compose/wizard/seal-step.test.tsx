import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { UNREACHABLE_BODY } from "@/lib/ui2/compose/unreachable-confirm";

import { emptyWizard, type WizardState } from "@/lib/compose/wizard";
import { newReferenceDraft } from "@/lib/references/draft";
import { DEFAULT_CONFIDENCE, DEFAULT_RELEVANCE, type TagDraft } from "@/lib/topics/draft";
import { PUBLIC_DOMAIN } from "@/lib/license";
import { DISCARD_POST_BODY, SealStep, type SealFault, type SealSheet } from "./seal-step";

function citation(id: string, label: string, relevance = 0.1, support = 0.1) {
  return {
    ...newReferenceDraft(id, { kind: "Post" as const, label, href: `/p/${id}` }),
    relevance,
    support,
  };
}

function tag(name: string): TagDraft {
  return { name, relevance: DEFAULT_RELEVANCE, confidence: DEFAULT_CONFIDENCE };
}

function baseState(overrides: Partial<WizardState> = {}): WizardState {
  return { ...emptyWizard(), title: "Salt maps of the coast road", ...overrides };
}

function renderStep(
  overrides: Partial<WizardState> = {},
  sheet: SealSheet = "none",
  keyOnDevice: boolean | null = true,
  staged = 0.1,
  confirmingUnreachable = false,
  extra: Partial<{ signing: boolean; swapped: boolean; slow: boolean; fault: SealFault | null; discarding: boolean }> = {},
) {
  const props = {
    state: baseState(overrides),
    sheet,
    signing: false,
    swapped: false,
    slow: false,
    fault: null,
    discarding: false,
    keyOnDevice,
    stagedPDirected: staged,
    confirmingUnreachable,
    onSheet: vi.fn(),
    onLicense: vi.fn(),
    onReferences: vi.fn(),
    onTags: vi.fn(),
    onStagedPDirected: vi.fn(),
    onSetStance: vi.fn(),
    onKeepAdjusting: vi.fn(),
    onSetAnyway: vi.fn(),
    onStanceHelp: vi.fn(),
    onSensitive: vi.fn(),
    onHelp: vi.fn(),
    onLicenseHelp: vi.fn(),
    onKeyHelp: vi.fn(),
    onWriteRuleHelp: vi.fn(),
    onSign: vi.fn(),
    onRetry: vi.fn(),
    onRetryUploads: vi.fn(),
    onBack: vi.fn(),
    onRestoreKey: vi.fn(),
    onKeepDraft: vi.fn(),
    onRemoveRefused: vi.fn(),
    onReport: vi.fn(),
    onDiscard: vi.fn(),
    onDiscardConfirmed: vi.fn(),
    onKeepDiscarding: vi.fn(),
    landed: null,
    onClose: vi.fn(),
    ...extra,
  };
  render(<SealStep {...props} />);
  return props;
}

describe("SealStep", () => {
  // CW-22: the label is "Tags", and each one reads back as a readout chip —
  // never a joined string.
  it("reads tags back as chips under the label 'Tags'", () => {
    renderStep({ tags: [tag("fieldnotes"), tag("coastroad")] });
    const acts = within(screen.getByTestId("wizard-seal-acts"));
    expect(acts.getByText("Tags")).toBeInTheDocument();
    expect(screen.queryByText("Topics")).not.toBeInTheDocument();
    expect(acts.getByText("#fieldnotes")).toBeInTheDocument();
    expect(acts.getByText("#coastroad")).toBeInTheDocument();
    // Never the old joined string.
    expect(screen.queryByText("#fieldnotes  #coastroad")).not.toBeInTheDocument();
  });

  // CW-21: the References row names what's cited and reads back the stance
  // that rides with it — never a bare count.
  it("names the citation and reads its stance back, not just a count", () => {
    const reference = {
      ...newReferenceDraft("u-ada", {
        kind: "User" as const,
        label: "The long way home — @ada",
        href: "/u/ada",
      }),
      relevance: 0.1,
      support: 0.1,
    };
    renderStep({ references: [reference] });
    // Scoped to the acts card: the cited sheet renders behind the seal as a
    // closed `<dialog>`, so the citation it lists is in the document too.
    const acts = within(screen.getByTestId("wizard-seal-acts"));
    expect(acts.getByText("The long way home — @ada")).toBeInTheDocument();
    expect(acts.queryByText("1 cited")).not.toBeInTheDocument();
    expect(acts.getAllByText("+0.10 / +0.10").length).toBeGreaterThan(0);
  });

  // The N-cited round (jakob's rulings 2026-09-14, design backlog item 70):
  // one citation reads back as itself, two or more read back as their count
  // and the whole row becomes the door to the sheet that lists them.
  describe("the References row's three readings", () => {
    it("draws no row at all with nothing staged", () => {
      renderStep();
      expect(screen.queryByText("References")).not.toBeInTheDocument();
      expect(screen.queryByTestId("wizard-open-cited")).not.toBeInTheDocument();
    });

    it("counts instead of naming from two, with the count bare", () => {
      renderStep({
        references: [citation("p-1", "The long way home — @ada"), citation("p-2", "Mira Voss")],
      });
      const door = screen.getByTestId("wizard-open-cited");
      expect(door).toHaveTextContent("2 cited");
      // The trailing count is the citations, BARE — the list's length and
      // nothing else, never the signature's own act total.
      expect(door.lastElementChild?.firstElementChild?.textContent).toBe("2");
      expect(door).not.toHaveTextContent("2 actions");
      // Two or more is where the name stops being the shortest true answer,
      // so no citation is named on the card any more.
      expect(
        within(screen.getByTestId("wizard-seal-acts")).queryByText("The long way home — @ada"),
      ).not.toBeInTheDocument();
    });

    it("makes the whole counting row the control, named for what it opens", () => {
      const { onSheet } = renderStep({
        references: [citation("p-1", "One"), citation("p-2", "Two"), citation("p-3", "Three")],
      });
      // The door's name folds the count in — "Manage the N citations", and at
      // one "Manage the 1 citation" (copy-voice.md:1044-1054).
      const door = screen.getByRole("button", { name: "Manage the 3 citations" });
      expect(door).toBe(screen.getByTestId("wizard-open-cited"));
      // No chevron, no trailing word: the accessible name is the only thing
      // that says the line is a door (copy-voice, `PickedRow`'s rule).
      expect(door).not.toHaveTextContent("Manage");
      door.click();
      expect(onSheet).toHaveBeenCalledWith("cited");
    });
  });

  describe("the cited sheet", () => {
    const two = [
      citation("p-1", "The long way home — @ada"),
      citation("p-2", "Tide tables and the third headland", -0.2, 0.1),
    ];

    it("titles itself by what it holds and how many", () => {
      renderStep({ references: two }, "cited");
      expect(screen.getByText("Cited · 2")).toBeInTheDocument();
      expect(screen.getByTestId("wizard-cited-sheet-row-0")).toHaveTextContent(
        "The long way home — @ada",
      );
      expect(screen.getByTestId("wizard-cited-sheet-row-1")).toHaveTextContent(
        "Tide tables and the third headland",
      );
    });

    it("names every control for its own citation", () => {
      renderStep({ references: two }, "cited");
      expect(
        screen.getByRole("button", { name: "Remove The long way home — @ada" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", {
          name: "The long way home — @ada — set how it relates",
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Remove Tide tables and the third headland" }),
      ).toBeInTheDocument();
    });

    it("adds nothing — citations are staged where they are staged", () => {
      renderStep({ references: two }, "cited");
      const sheet = screen.getByTestId("wizard-cited-sheet");
      expect(within(sheet).queryByText(/Cite something/)).not.toBeInTheDocument();
      expect(within(sheet).queryByText(/Add a reference/)).not.toBeInTheDocument();
    });

    it("removes into the staged set the details stage owns", () => {
      const { onReferences } = renderStep({ references: two }, "cited");
      screen.getByTestId("wizard-cited-sheet-0-remove").click();
      expect(onReferences).toHaveBeenCalledWith([two[1]]);
    });

    // The row opens the citation's pair in a sheet (ComposeCitations.md), and
    // Done is the one way that pair reaches the staged citation.
    it("re-pairs one citation in its pair sheet without touching the others", () => {
      const { onReferences } = renderStep({ references: two }, "cited");
      fireEvent.click(screen.getByTestId("wizard-cited-sheet-1-select"));
      fireEvent.click(screen.getByTestId("wizard-cited-sheet-pair-exact-route"));
      fireEvent.change(screen.getByTestId("wizard-cited-sheet-pair-tracks-directed"), {
        target: { value: "0.5" },
      });
      fireEvent.click(screen.getByTestId("wizard-cited-sheet-pair-done"));
      expect(onReferences).toHaveBeenCalledWith([
        two[0],
        { ...two[1], relevance: 0.5, support: 0.1 },
      ]);
    });

    it("closes on Done", () => {
      const { onSheet } = renderStep({ references: two }, "cited");
      screen.getByTestId("wizard-cited-sheet-done").click();
      expect(onSheet).toHaveBeenCalledWith("none");
    });
  });

  // The BACKING an author signs with their own post is ONE number (jakob
  // 2026-10-16, PR-101): Publish's second parameter is census-pinned, so a
  // pair would show a figure nobody chose. The row reads `Your backing`
  // (ComposeSeal.md), its face from the one-axis table.
  it("reads the author's backing as one number, not a pair, under Your backing", () => {
    renderStep({ pDirected: 0.1 });
    const readout = screen.getByTestId("wizard-stance-value");
    expect(readout.textContent).toContain("+0.10");
    expect(screen.queryByText("+0.10 / +1.00")).not.toBeInTheDocument();
    expect(within(readout).getByText("Nice, For or against +0.10")).toBeInTheDocument();
    expect(screen.getByText("Your backing")).toBeInTheDocument();
    // "opinion" is the face record's word only; the authoring row never wears it.
    expect(screen.queryByText("Where you stand on it")).not.toBeInTheDocument();
    expect(screen.queryByText(/your opinion/i)).not.toBeInTheDocument();
  });

  it("reads a backing of exactly 0.00 as 🤔, spoken No side taken", () => {
    renderStep({ pDirected: 0 });
    const readout = screen.getByTestId("wizard-stance-value");
    expect(readout.textContent).toContain("🤔");
    expect(within(readout).getByText("No side taken, For or against +0.00")).toBeInTheDocument();
  });

  it("reads the row's face off the one-axis table, both signs", () => {
    renderStep({ pDirected: -0.9 });
    const readout = screen.getByTestId("wizard-stance-value");
    expect(readout.textContent).toContain("😠");
    expect(
      within(readout).getByText("Really against this, For or against −0.90"),
    ).toBeInTheDocument();
  });

  // The references row is NOT touched by that ruling: a citation carries a
  // stance toward somebody else's thing, where both parameters are picked.
  it("keeps the citation row's pair", () => {
    const reference = {
      ...newReferenceDraft("u-ada", {
        kind: "User" as const,
        label: "The long way home — @ada",
        href: "/u/ada",
      }),
      relevance: 0.1,
      support: 0.1,
    };
    renderStep({ references: [reference], pDirected: 0.1 });
    expect(
      within(screen.getByTestId("wizard-seal-acts")).getByText("+0.10 / +0.10"),
    ).toBeInTheDocument();
  });

  // ComposePad (round 15): a parked card carrying its own "?", the `Your
  // pick` readout alone above the master `AttachmentPad` strip, and
  // Cancel · Set.
  describe("the backing pad", () => {
    it("parks as its own panel rather than riding a bottom sheet", () => {
      renderStep({ pDirected: 0.1 }, "stance");
      const pad = screen.getByTestId("wizard-stance-pad");
      expect(pad.tagName).toBe("DIALOG");
      // The drawer's own chrome — the drag handle and the title row a
      // sheet draws — is what a pad must not be wrapped in.
      expect(pad.className).toContain("mt-auto");
      expect(pad.className).not.toContain("rounded-t-extra-large");
      expect(screen.queryByTestId("wizard-stance-sheet")).not.toBeInTheDocument();
    });

    it("is named the backing pad, its dot Your backing on your post", () => {
      const { onStanceHelp } = renderStep({}, "stance");
      expect(screen.getByTestId("wizard-stance-pad")).toHaveAttribute(
        "aria-label",
        "Backing pad for your own post",
      );
      const help = screen.getByTestId("wizard-stance-help");
      expect(help).toHaveAttribute("aria-label", "Your backing on your post");
      help.click();
      expect(onStanceHelp).toHaveBeenCalledOnce();
    });

    it("reads Your pick alone — nothing stands yet, so the pick is the result", () => {
      renderStep({ pDirected: 0.1 }, "stance", true, 0.6);
      expect(screen.getByText("Your pick")).toBeInTheDocument();
      const pick = screen.getByTestId("wizard-stance-pick");
      expect(pick.textContent).toContain("😊");
      expect(pick.textContent).toContain("+0.60");
      expect(screen.queryByText("Current backing")).not.toBeInTheDocument();
      expect(screen.queryByText("Backing after")).not.toBeInTheDocument();
    });

    it("reads the pick at exactly 0.00 as 🤔", () => {
      renderStep({}, "stance", true, 0);
      expect(screen.getByTestId("wizard-stance-pick-face").textContent).toBe("🤔");
    });

    it("draws the master's one-axis strip: its ends outside, one zero line, no second axis", () => {
      renderStep({}, "stance");
      const strip = screen.getByTestId("wizard-stance-field-strip");
      expect(strip).toHaveAttribute("aria-label", "For or against");
      expect(strip).toHaveStyle({ height: "56px" });
      expect(strip).not.toHaveAttribute("type", "range");
      // The pole words stand in the gutters, never inside the value space.
      expect(strip).not.toContainElement(screen.getByText("Against"));
      expect(strip).not.toContainElement(screen.getByText("For"));
      expect(screen.getByTestId("wizard-stance-field-zero-down")).toBeInTheDocument();
      expect(screen.queryByText("Less")).not.toBeInTheDocument();
      expect(screen.queryByText("More")).not.toBeInTheDocument();
      // The retired control's caption is not drawn on the round-15 board.
      expect(screen.queryByText("Your own post always reaches you in full.")).not.toBeInTheDocument();
    });

    it("parks the knob where +0.10 puts it", () => {
      renderStep({}, "stance", true, 0.1);
      expect(screen.getByTestId("wizard-stance-field-knob")).toHaveStyle({ left: "55%" });
    });

    it("stands Start it unreachable? over the parked pad when the host asks", () => {
      const { onKeepAdjusting, onSetAnyway } = renderStep({}, "stance", true, 0, true);
      const confirm = screen.getByTestId("wizard-unreachable");
      expect(confirm).toHaveAttribute("open");
      expect(screen.getByTestId("wizard-stance-pad")).toHaveAttribute("open");
      expect(within(confirm).getByText("Start it unreachable?")).toBeInTheDocument();
      // The blessed body (jakob 2026-10-20), verbatim from the master's
      // behavior file (ComposePad.md) — read, not transcribed.
      const master = readFileSync(
        join(process.cwd(), "..", "design", "designs", "canonical", "behavior", "ComposePad.md"),
        "utf-8",
      );
      const body = master.match(/the dialog Start it unreachable\? reads (.+?) with Keep adjusting/);
      expect(body, "ComposePad.md no longer states the dialog's body").not.toBeNull();
      expect(UNREACHABLE_BODY).toBe(body![1]);
      expect(within(confirm).getByText(UNREACHABLE_BODY)).toBeInTheDocument();
      // Keep adjusting is filled; Set it anyway is quiet.
      expect(screen.getByTestId("wizard-unreachable-keep").className).not.toBe(
        screen.getByTestId("wizard-unreachable-anyway").className,
      );
      screen.getByTestId("wizard-unreachable-keep").click();
      expect(onKeepAdjusting).toHaveBeenCalledOnce();
      screen.getByTestId("wizard-unreachable-anyway").click();
      expect(onSetAnyway).toHaveBeenCalledOnce();
    });

    it("stages a drag and commits only on Set", () => {
      const { onStagedPDirected, onSetStance, onSheet } = renderStep({}, "stance");
      const field = screen.getByTestId("wizard-stance-field-strip");
      fireEvent.keyDown(field, { key: "ArrowRight" });
      // One arrow press is a twentieth of the axis, landing on a hundredth.
      expect(onStagedPDirected).toHaveBeenCalledWith(0.15);
      expect(onSetStance).not.toHaveBeenCalled();

      screen.getByTestId("wizard-stance-set").click();
      expect(onSetStance).toHaveBeenCalledOnce();

      screen.getByTestId("wizard-stance-cancel").click();
      expect(onSheet).toHaveBeenCalledWith("none");
      // Cancel stages nothing of its own: it closes, and the staged value
      // it leaves behind was never committed.
      expect(onSetStance).toHaveBeenCalledOnce();
    });
  });

  // CW-24/CW-25: the acts card's total row is its own column (the slow line
  // stacks under it when it comes). Seam 314: at several acts the card says no
  // land-together line — the seal's "?" (How signing works) says it.
  it("stands the signed-together total alone in its column at several acts", () => {
    renderStep({ tags: [tag("fieldnotes")] });
    const total = screen.getByTestId("wizard-seal-acts-total");
    expect(total).toHaveTextContent("2 things, signed together");
    const row = total.parentElement;
    expect(row?.className).toContain("flex-col");
    expect(row?.className).toContain("min-h-12");
    expect(screen.queryByTestId("wizard-seal-acts-note")).toBeNull();
    expect(screen.queryByText("They land together, or none does.")).toBeNull();
  });

  // One act: `1 thing, signed`, and no all-or-nothing line (ComposeSeal.md).
  it("says one thing, signed, and carries no all-or-nothing line at one act", () => {
    renderStep();
    expect(screen.getByTestId("wizard-seal-acts-total")).toHaveTextContent("1 thing, signed");
    expect(screen.queryByTestId("wizard-seal-acts-note")).toBeNull();
  });

  // Item 73 (jakob's ruling 2026-09-14): the digit is what the eye gets, and
  // an ear given "3" alone gets nothing — so the digit leaves the
  // accessibility tree and the count is spoken whole, in the ROW's own noun.
  it("shows the count bare and speaks it whole, in the row's own noun", () => {
    renderStep({
      tags: [tag("fieldnotes"), tag("coastroad")],
      references: [citation("p-1", "One"), citation("p-2", "Two")],
    });
    const acts = within(screen.getByTestId("wizard-seal-acts"));
    expect(acts.getByText("1 post")).toHaveClass("sr-only");
    expect(acts.getByText("2 tags")).toHaveClass("sr-only");
    // The References row counts CITATIONS — the noun is the row's, not the
    // label's, and no rule derives it from "References".
    expect(acts.getByText("2 citations")).toHaveClass("sr-only");
    const bare = screen.getByTestId("wizard-open-cited").lastElementChild
      ?.firstElementChild as HTMLElement;
    expect(bare.textContent).toBe("2");
    expect(bare).toHaveAttribute("aria-hidden", "true");
  });

  it("keeps the singular at one", () => {
    renderStep({ references: [citation("p-1", "One")] });
    expect(
      within(screen.getByTestId("wizard-seal-acts")).getByText("1 citation"),
    ).toHaveClass("sr-only");
  });

  it("reads act-card labels and counts at the same small type role", () => {
    renderStep({ tags: [tag("fieldnotes")] });
    const label = screen.getByText("Tags");
    const row = label.parentElement as HTMLElement;
    const count = row.lastElementChild as HTMLElement;
    expect(label.className).toContain("text-label-small");
    // The trailing count is the BARE NUMBER the board draws: the word
    // form spent the row's width on a noun the label column already says,
    // and what it spent came out of the value slot. What is DRAWN is the
    // digit; the reading beside it is `sr-only` (item 73).
    expect((count.firstElementChild as HTMLElement).textContent).toBe("1");
    // The count is label-small whole, weight 500 with it (`ActsCard.jsx` COUNT, round 28).
    expect(count.className.split(" ")).toContain("text-label-small");
    expect(count.className).not.toContain("text-[length:");
  });

  // CW-27/CW-28: the license sheet carries its own help dot and the
  // boarded row anatomy, not a second LicenseChooser legend and note.
  it("opens the license sheet with its own help dot and the boarded rows", () => {
    const { onLicenseHelp } = renderStep({ license: PUBLIC_DOMAIN }, "license");
    const help = screen.getByRole("button", { name: "License" });
    help.click();
    expect(onLicenseHelp).toHaveBeenCalledOnce();

    expect(screen.getByRole("radiogroup", { name: "Credit" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Public record of use" })).toBeInTheDocument();
    // LicenseChooser's own legend and note would be a second, duplicate
    // one — and the sheet carries no intro of its own (seam 314): its "?"
    // says what the terms are.
    expect(screen.queryByRole("group", { name: "License" })).not.toBeInTheDocument();
    expect(screen.queryByText(/^Terms for anyone who reuses this/)).not.toBeInTheDocument();
  });

  // CW-36: key absent reads back only the License term — the stance and
  // sensitive rows a live seal still lets a reader adjust are gone.
  it("shows only the License row when the key is absent", () => {
    renderStep({}, "none", false);
    expect(screen.getByTestId("wizard-open-license")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-open-stance")).not.toBeInTheDocument();
    expect(screen.queryByTestId("wizard-open-sensitive")).not.toBeInTheDocument();
  });

  // FC-8b (seam 106.5; round 42, LicenseChooser.jsx `licenseSummary`): the
  // seal's License row reads the author's reading of the pair — its NAME, no
  // hint joined — and never `your default`. The sheet's foot reads the same.
  it("the_seal_license_summary_reads_license_name_and_reading", () => {
    renderStep({}, "none", true);
    const row = screen.getByTestId("wizard-open-license").parentElement!;
    expect(row).toHaveTextContent("Public domain");
    expect(row).not.toHaveTextContent("nobody owes you a name");
    expect(row).not.toHaveTextContent("your default");
  });

  it("names a non-zero pair by its tier names alone", () => {
    renderStep({ license: { attribution: 1, provenance: 0 } }, "none", true);
    const row = screen.getByTestId("wizard-open-license").parentElement!;
    expect(row).toHaveTextContent("Credit always · Not logged");
    expect(row).not.toHaveTextContent("every use credits you");
  });

  it("shows all three terms on a live seal", () => {
    renderStep({}, "none", true);
    expect(screen.getByTestId("wizard-open-license")).toBeInTheDocument();
    expect(screen.getByTestId("wizard-open-stance")).toBeInTheDocument();
    expect(screen.getByTestId("wizard-open-sensitive")).toBeInTheDocument();
  });

  // CW-37/CW-38/CW-41: the key-absent panel carries its own inverse "?" and
  // an inverse restore action, title-medium, no body paragraph.
  it("draws the key-absent panel per the board: inverse help, inverse restore, title-medium, no paragraph", () => {
    const { onKeyHelp, onRestoreKey } = renderStep({}, "none", false);

    const heading = screen.getByText("Your key isn't on this browser");
    expect(heading.className).toContain("text-title-medium");
    expect(
      screen.queryByText("Nothing is spent until you sign. The draft stays on this device."),
    ).not.toBeInTheDocument();

    const help = screen.getByRole("button", { name: "Your key" });
    help.click();
    expect(onKeyHelp).toHaveBeenCalledOnce();

    const restore = screen.getByTestId("wizard-restore-key");
    expect(restore.className).toContain("bg-on-tertiary-container");
    restore.click();
    expect(onRestoreKey).toHaveBeenCalledOnce();
  });

  // CW-39/CW-40: keep-draft is a sibling below the panel, wired to leave
  // the wizard rather than to the seal's ordinary back.
  it("keeps the draft as a sibling below the panel, distinct from Back", () => {
    const { onKeepDraft, onBack } = renderStep({}, "none", false);

    const panel = screen.getByTestId("wizard-key-absent");
    const keepDraft = screen.getByTestId("wizard-keep-draft");
    expect(panel.contains(keepDraft)).toBe(false);

    keepDraft.click();
    expect(onKeepDraft).toHaveBeenCalledOnce();
    expect(onBack).not.toHaveBeenCalled();
  });

  // ComposeSealTagged: past what the row holds it counts, and the row is the
  // door to the sheet that lists them.
  it("counts the tags past what the row holds, the whole row a door", () => {
    const { onSheet } = renderStep({
      tags: [tag("fieldnotes"), tag("coastroad"), tag("saltmaps")],
    });
    const door = screen.getByRole("button", { name: "Manage the 3 tags" });
    expect(door).toHaveTextContent("3 tags");
    expect(within(screen.getByTestId("wizard-seal-acts")).queryByText("#fieldnotes")).not.toBeInTheDocument();
    fireEvent.click(door);
    expect(onSheet).toHaveBeenCalledWith("tags");
  });

  // TagPadCompose.md:7 and :9, from the seal's tags sheet as from the stage.
  it("opens a tag's pair at the raised class, with no Un-tag", () => {
    renderStep({ tags: [tag("fieldnotes"), tag("coastroad"), tag("saltmaps")] }, "tags");
    fireEvent.click(screen.getByTestId("wizard-tags-sheet-tag-1-select"));
    const pair = screen.getByTestId("wizard-tags-sheet-pair");
    expect(pair).toHaveAttribute("aria-label", "#coastroad");
    expect(pair.style.maxHeight).toMatch(/^min\(88dvh,/);
    expect(screen.queryByTestId("wizard-tags-sheet-pair-untag")).not.toBeInTheDocument();
  });

  it("reads two tags back as chips, no door", () => {
    renderStep({ tags: [tag("fieldnotes"), tag("coastroad")] });
    expect(screen.queryByRole("button", { name: /Manage the/ })).toBeNull();
  });

  // _shared.jsx:1935-1943 (round 62): a readout chip is never cut, so a tag
  // too long for the value slot folds the row to its count — `1 tag` — and
  // the row becomes the door, as past two tags. The fold is MEASURED.
  describe("the measured fold", () => {
    const LONG = `${"sweepfixture-".repeat(9)}end`;
    const widths = (slot: number, chips: number) =>
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
        const width = this.hasAttribute("data-seal-tags-slot")
          ? slot
          : this.hasAttribute("data-seal-tags-probe")
            ? chips
            : 0;
        return { width, height: 0, top: 0, left: 0, right: width, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
      });

    it("folds one tag too long for the slot to `1 tag`, the row a door", () => {
      const spy = widths(181, 963);
      const { onSheet } = renderStep({ tags: [tag(LONG)] });
      const door = screen.getByRole("button", { name: "Manage the 1 tag" });
      expect(door).toHaveTextContent("1 tag");
      expect(within(screen.getByTestId("wizard-seal-acts")).queryByText(`#${LONG}`, { ignore: "[aria-hidden] *" })).toBeNull();
      fireEvent.click(door);
      expect(onSheet).toHaveBeenCalledWith("tags");
      spy.mockRestore();
    });

    it("folds two tags whose chips together pass the slot to `2 tags`", () => {
      const spy = widths(181, 190);
      renderStep({ tags: [tag("fieldnotes"), tag("coastroadsandmore")] });
      expect(screen.getByRole("button", { name: "Manage the 2 tags" })).toHaveTextContent("2 tags");
      spy.mockRestore();
    });

    it("keeps the chips while they fit the slot whole", () => {
      const spy = widths(181, 162);
      renderStep({ tags: [tag("fieldnotes"), tag("coastroad")] });
      expect(screen.queryByRole("button", { name: /Manage the/ })).toBeNull();
      expect(within(screen.getByTestId("wizard-seal-tags")).getByText("#fieldnotes")).toBeInTheDocument();
      spy.mockRestore();
    });
  });

  // SealSigning: past 200ms the commit reads its participle, inert and never
  // dimmed; the ways out and the facts' actions refuse a press.
  describe("while it signs", () => {
    it("swaps the commit's label in place, never disabling it", () => {
      const { onSign } = renderStep({}, "none", true, 0.1, false, { signing: true, swapped: true });
      const commit = screen.getByTestId("wizard-sign");
      expect(commit).toHaveTextContent("Signing and publishing…");
      expect(commit).not.toBeDisabled();
      fireEvent.click(commit);
      expect(onSign).not.toHaveBeenCalled();
    });

    it("keeps its resting label inside the first 200ms", () => {
      renderStep({}, "none", true, 0.1, false, { signing: true });
      expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Sign and publish");
    });

    it("locks Back and the facts' actions while the label is swapped", () => {
      const { onBack, onSheet } = renderStep({}, "none", true, 0.1, false, { signing: true, swapped: true });
      fireEvent.click(screen.getByTestId("wizard-back"));
      fireEvent.click(screen.getByTestId("wizard-open-license"));
      expect(onBack).not.toHaveBeenCalled();
      expect(onSheet).not.toHaveBeenCalled();
    });

    // NetworkError.md:11: a commit still working leaves "nothing free to change".
    it("refuses the facts' actions from the press itself, before the label swaps", () => {
      const { onSheet } = renderStep({}, "none", true, 0.1, false, { signing: true });
      for (const id of ["wizard-open-license", "wizard-open-stance", "wizard-open-sensitive"]) {
        const action = screen.getByTestId(id);
        expect(action).not.toBeDisabled();
        fireEvent.click(action);
      }
      expect(onSheet).not.toHaveBeenCalled();
    });

    // SealSigningSlow: the subline under the total, in the olive, as a status.
    it("says the network is slow past 5s, in the subline's place", () => {
      renderStep({}, "none", true, 0.1, false, { signing: true, swapped: true, slow: true });
      const note = screen.getByTestId("wizard-seal-acts-note");
      expect(note).toHaveTextContent("Still signing — the network is slow right now.");
      expect(note).toHaveAttribute("role", "status");
      expect(note.className).toContain("text-tertiary");
    });
  });

  // ComposeSealUploading: the commit stays enabled through the gate.
  it("keeps the commit enabled while pictures still go up", () => {
    const crop = { x: 0, y: 0, zoom: 1, area: null, areaPercent: null };
    renderStep({
      mode: "media",
      assets: [
        { id: "a", file: new Blob(["a"]), crop, altText: "", upload: { kind: "uploading" } },
        { id: "b", file: new Blob(["b"]), crop, altText: "", upload: { kind: "uploading" } },
      ],
    });
    expect(screen.getByTestId("wizard-seal-blocked")).toHaveTextContent(
      "Uploading 0 of 2 — signing waits for the pictures.",
    );
    expect(screen.getByTestId("wizard-sign")).not.toBeDisabled();
  });

  it("disables the commit only while a failed upload stands, and says why with Retry", () => {
    const crop = { x: 0, y: 0, zoom: 1, area: null, areaPercent: null };
    const { onRetryUploads } = renderStep({
      mode: "media",
      assets: [
        {
          id: "a",
          file: new Blob(["a"]),
          crop,
          altText: "",
          upload: { kind: "failed", message: "x", retryable: true },
        },
      ],
    });
    const line = screen.getByTestId("wizard-seal-blocked");
    expect(line).toHaveTextContent("One picture didn't upload. Signing waits for it.");
    expect(screen.getByTestId("wizard-sign")).toBeDisabled();
    fireEvent.click(screen.getByTestId("wizard-seal-blocked-retry"));
    expect(onRetryUploads).toHaveBeenCalledOnce();
  });

  // ComposeSealUploading.md (round 88 lane G, jakob 2026-12-16, point 25, every
  // seal's gate): a rate-limited upload reads the short limit line, the gate
  // still saying signing waits for it, with Retry.
  it("compose_seal_uploading_md_a_rate_limited_upload_reads_the_short_limit_line_with_retry", () => {
    const crop = { x: 0, y: 0, zoom: 1, area: null, areaPercent: null };
    const { onRetryUploads } = renderStep({
      mode: "media",
      assets: [
        {
          id: "a",
          file: new Blob(["a"]),
          crop,
          altText: "",
          upload: { kind: "failed", message: "x", retryable: true, limited: true },
        },
      ],
    });
    const line = screen.getByTestId("wizard-seal-blocked");
    expect(line).toHaveTextContent(/^Limit reached for now\. Signing waits for it\. Retry$/);
    expect(screen.getByTestId("wizard-sign")).toBeDisabled();
    fireEvent.click(screen.getByTestId("wizard-seal-blocked-retry"));
    expect(onRetryUploads).toHaveBeenCalledOnce();
  });

  // ComposeSealUploading.md:17, :27 — a clip whose re-encode failed reads as a
  // file the server refused: the fact alone in the error ink, no wait, no Retry.
  it("reads The video didn't upload. alone, without Retry, for a clip whose re-encode failed", () => {
    const crop = { x: 0, y: 0, zoom: 1, area: null, areaPercent: null };
    renderStep({
      mode: "media",
      assets: [
        {
          id: "v",
          file: new Blob(["v"], { type: "video/mp4" }),
          kind: "video",
          crop,
          altText: "",
          upload: { kind: "failed", message: "That video didn't upload.", retryable: false },
        },
      ],
    });
    const line = screen.getByTestId("wizard-seal-blocked");
    expect(line).toHaveTextContent(/^The video didn't upload\.$/);
    expect(line.querySelector(".text-error")).toHaveTextContent("The video didn't upload.");
    expect(screen.queryByTestId("wizard-seal-blocked-retry")).toBeNull();
    expect(screen.getByTestId("wizard-sign")).toBeDisabled();
    expect(screen.getByTestId("wizard-back")).toBeInTheDocument();
  });

  // What became of the commit (the failure pack).
  describe("the faults", () => {
    it("puts the offline fault, an outlined Retry and Back in the commit's place", () => {
      const { onRetry } = renderStep({}, "none", true, 0.1, false, { fault: { kind: "offline" } });
      expect(screen.getByTestId("wizard-transport-error")).toHaveTextContent("That didn't send. Try again.");
      expect(screen.queryByTestId("wizard-sign")).toBeNull();
      fireEvent.click(screen.getByTestId("wizard-retry"));
      expect(onRetry).toHaveBeenCalledOnce();
      expect(screen.getByTestId("wizard-back")).toBeInTheDocument();
    });

    // NetworkError.md:13: a FORBIDDEN answer is not a lost connection.
    it("puts the not-through line, an outlined Retry and Back in the commit's place on a FORBIDDEN", () => {
      const { onRetry } = renderStep({}, "none", true, 0.1, false, {
        fault: { kind: "notThrough", line: "That didn't go through. Try again." },
      });
      const line = screen.getByTestId("wizard-transport-error");
      expect(line).toHaveTextContent("That didn't go through. Try again.");
      expect(line).not.toHaveTextContent(/didn't send|reach the server/);
      expect(screen.queryByTestId("wizard-seal-bug")).toBeNull();
      expect(screen.queryByTestId("wizard-sign")).toBeNull();
      fireEvent.click(screen.getByTestId("wizard-retry"));
      expect(onRetry).toHaveBeenCalledOnce();
      expect(screen.getByTestId("wizard-back")).toBeInTheDocument();
    });

    // NetworkError.md:19 with seam 355: EMAIL_NOT_VERIFIED carries Retry like
    // every in-place fault; Back stays.
    it("puts Verify your email first and Back in the commit's place, with Retry", () => {
      renderStep({}, "none", true, 0.1, false, {
        fault: { kind: "notThrough", line: "Verify your email first — the link is in your inbox." },
      });
      expect(screen.getByTestId("wizard-transport-error")).toHaveTextContent(
        "Verify your email first — the link is in your inbox.",
      );
      expect(screen.getByTestId("wizard-retry")).toHaveTextContent("Retry");
      expect(screen.queryByTestId("wizard-sign")).toBeNull();
      expect(screen.getByTestId("wizard-back")).toBeInTheDocument();
    });

    it("says a never-landed citation on its own row, with Remove it, and keeps the commit", () => {
      const only = citation("p-1", "The long way home — @ada");
      const { onRemoveRefused } = renderStep({ references: [only] }, "none", true, 0.1, false, {
        fault: { kind: "row", targetId: "p-1" },
      });
      const line = screen.getByTestId("wizard-seal-references-fault");
      expect(line).toHaveTextContent("This post didn't land, so it can't be cited.");
      fireEvent.click(screen.getByTestId("wizard-seal-references-fault-remove"));
      expect(onRemoveRefused).toHaveBeenCalledWith("p-1");
      expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Sign and publish");
      expect(screen.queryByTestId("wizard-retry")).toBeNull();
    });

    it("names the refused citation only in Remove it's name under a count", () => {
      renderStep(
        { references: [citation("p-1", "One"), citation("p-2", "Two")] },
        "none",
        true,
        0.1,
        false,
        { fault: { kind: "row", targetId: "p-2" } },
      );
      expect(
        within(screen.getByTestId("wizard-seal-acts")).getByRole("button", { name: "Remove Two" }),
      ).toBeInTheDocument();
    });

    it("draws the bug's notice, never the error colour, with its three ways out", () => {
      const { onRetry, onDiscard } = renderStep({}, "none", true, 0.1, false, { fault: { kind: "bug" } });
      const notice = screen.getByTestId("wizard-seal-bug");
      expect(notice).toHaveTextContent("This shouldn't have happened");
      expect(notice.className).toContain("bg-tertiary-container");
      expect(notice.innerHTML).not.toContain("error");
      fireEvent.click(screen.getByTestId("wizard-try-again"));
      expect(onRetry).toHaveBeenCalledOnce();
      expect(screen.getByTestId("wizard-report")).toHaveTextContent("Report a problem");
      fireEvent.click(screen.getByTestId("wizard-discard"));
      expect(onDiscard).toHaveBeenCalledOnce();
    });

    it("asks Discard this post? with Keep the draft filled", () => {
      const { onDiscardConfirmed, onKeepDiscarding } = renderStep({}, "none", true, 0.1, false, {
        fault: { kind: "bug" },
        discarding: true,
      });
      expect(screen.getByText("Discard this post?")).toBeInTheDocument();
      expect(screen.getByText(DISCARD_POST_BODY)).toBeInTheDocument();
      fireEvent.click(screen.getByTestId("wizard-keep-the-draft"));
      expect(onKeepDiscarding).toHaveBeenCalledOnce();
      fireEvent.click(screen.getByTestId("wizard-discard-it"));
      expect(onDiscardConfirmed).toHaveBeenCalledOnce();
    });

    it("draws the write rule's notice and keeps the draft, never Retry", () => {
      const { onKeepDraft, onWriteRuleHelp } = renderStep({}, "none", true, 0.1, false, {
        fault: { kind: "writeRule" },
      });
      expect(screen.getByTestId("wizard-write-rule")).toHaveTextContent("You've reached the signing limit");
      fireEvent.click(screen.getByRole("button", { name: "Why signing waits" }));
      expect(onWriteRuleHelp).toHaveBeenCalledOnce();
      fireEvent.click(screen.getByTestId("wizard-sign-later"));
      expect(onKeepDraft).toHaveBeenCalledOnce();
      expect(screen.queryByTestId("wizard-retry")).toBeNull();
    });
  });

  // ComposeLicense: the radios stage and Done commits.
  it("stages the license in its sheet and commits it on Done", () => {
    const { onLicense } = renderStep({ license: PUBLIC_DOMAIN }, "license");
    const sheet = within(screen.getByTestId("wizard-license-sheet"));
    fireEvent.click(sheet.getByTestId("wizard-license-attribution-1"));
    expect(onLicense).not.toHaveBeenCalled();
    fireEvent.click(sheet.getByTestId("wizard-license-done"));
    expect(onLicense).toHaveBeenCalledWith({ ...PUBLIC_DOMAIN, attribution: 1 });
  });
});


// ComposeLicense passes its summary and Done as the sheet's foot, and the axes'
// column pads its last edge to the 16 above the hairline (ComposeLicense.jsx:37-52;
// BottomSheet.jsx:126-129).
describe("the license sheet's foot", () => {
  it("bottom_sheet_master_16_above_the_hairline_on_compose_license", () => {
    renderStep({ license: PUBLIC_DOMAIN }, "license");
    const foot = screen.getByTestId("wizard-license-foot");
    expect(foot.className).toMatch(/\bborder-t\b/);
    expect(foot.className).not.toMatch(/\bm[ty]-/);
    // Pinned in the slot, outside the scrolling body.
    expect(screen.getByTestId("wizard-license-sheet-body")).not.toContainElement(foot);
    const column = screen.getByTestId("wizard-license-attribution-1").closest(".flex-col.gap-2");
    expect(column!.className).toMatch(/\bpb-4\b/);
  });
});
