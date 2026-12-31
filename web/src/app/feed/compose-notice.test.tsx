import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { emptyWizard } from "@/lib/compose/wizard";
import type { ComposeDraftStore } from "@/lib/compose/draft-store";
import { settleReaderState } from "@/lib/session/reader-state";
import { CarriedSnackbar } from "@/lib/ui/carried-snackbar";
import { byNode } from "@/test/data-node";
import { expectWrapsLongWords } from "@/test/written";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ActNotLandedNotice, ComposeNotice, composeNoticeAt, notLandedWords, ProfileChangeNotice } from "./compose-notice";

const drafts = {
  load: () => Promise.resolve({ ...emptyWizard(), title: "Salt maps of the coast road" }),
} as unknown as ComposeDraftStore;

describe("ComposeNotice", () => {
  // ComposeExpired: a `TaskCard` — the task ring, the title, the mark — on the
  // feed card's ground, in copy-voice's words (straight quotes around the name).
  it("is a task card naming the post that did not land", async () => {
    render(<ComposeNotice onDismiss={vi.fn()} drafts={drafts} />);
    const card = screen.getByTestId(byNode("feed.didntLand"));
    expect(card.className).toContain("cg-task-ring");
    expect(screen.getByRole("heading", { name: "Your post didn't land" })).toBeInTheDocument();
    expect(
      await screen.findByText(
        '"Salt maps of the coast road" couldn\'t finish settling. Nothing was signed — your draft is saved.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByTestId(byNode("feed.didntLand.openDraft"))).toHaveAttribute("href", "/compose");
  });

  it("is named from the draft of the account it stands for", async () => {
    const load = vi.fn(async (account?: string | null) => ({ ...emptyWizard(), title: `the post of ${account}` }));
    const own = { load } as unknown as ComposeDraftStore;
    const { rerender } = render(<ComposeNotice onDismiss={vi.fn()} account="acct-a" drafts={own} />);
    await screen.findByText(/the post of acct-a/);
    rerender(<ComposeNotice onDismiss={vi.fn()} account="acct-b" drafts={own} />);
    await screen.findByText(/the post of acct-b/);
  });

  // The draft's door is a door into the composer: an applicant's answers as
  // the bar's New post does (ApplicantFeed.md:49) — undrawn here, the drawn
  // doors' answer.
  it("an_applicants_open_the_draft_says_post_once_in_and_does_not_navigate", async () => {
    settleReaderState("APPLICANT");
    render(
      <>
        <ComposeNotice onDismiss={vi.fn()} drafts={drafts} />
        <CarriedSnackbar />
      </>,
    );
    const tap = new MouseEvent("click", { bubbles: true, cancelable: true });
    fireEvent(screen.getByTestId(byNode("feed.didntLand.openDraft")), tap);
    expect(tap.defaultPrevented).toBe(true);
    expect(screen.getByTestId("carried-snackbar")).toHaveTextContent("You can post once you're in.");
    await screen.findByText(/couldn't finish settling/);
  });

  it("a_members_open_the_draft_is_the_plain_way_to_the_composer", async () => {
    settleReaderState("MEMBER");
    render(
      <>
        <ComposeNotice onDismiss={vi.fn()} drafts={drafts} />
        <CarriedSnackbar />
      </>,
    );
    expect(screen.getByTestId(byNode("feed.didntLand.openDraft"))).toHaveAttribute("href", "/compose");
    expect(screen.queryByTestId("carried-snackbar")).toBeNull();
    await screen.findByText(/couldn't finish settling/);
  });
});

// ComposeExpired.md:13, :15; ProfileEdit.md:109: the profile family keeps the
// post's shape, names itself, and carries Dismiss alone.
describe("ProfileChangeNotice", () => {
  it("is the same task card in the profile family's words, Dismiss alone", () => {
    const onDismiss = vi.fn();
    render(<ProfileChangeNotice onDismiss={onDismiss} />);
    const card = screen.getByTestId("compose-expired-profile");
    expect(screen.getByTestId(byNode("feed.didntLand")).className).toContain("cg-task-ring");
    expect(screen.getByRole("heading", { name: "Your profile change didn't land" })).toBeInTheDocument();
    expect(card).toHaveTextContent("Your profile change couldn't finish settling. Nothing was signed.");
    expect(card).not.toHaveTextContent("draft");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(screen.getByTestId(byNode("feed.didntLand.dismiss")));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

// ComposeExpired.md:19 (jakob 2026-12-04, question 13): newest first.
describe("the did-not-land cards' order", () => {
  it("reads an earlier build's arrival off the URL, and nothing that is not a time", () => {
    expect(composeNoticeAt("1733650000000")).toBe(1733650000000);
    expect(composeNoticeAt(null)).toBeNull();
    expect(composeNoticeAt("soon")).toBeNull();
    expect(composeNoticeAt("-5")).toBeNull();
    expect(composeNoticeAt("99999999999999999999")).toBeNull();
  });
});

// ComposeExpired.md:13, :15, :17 (round 88 lane D; ComposeExpired.jsx's `kind`
// chip): every other family's card, titled for its family, naming what the act
// was about, Dismiss alone.
describe("ActNotLandedNotice", () => {
  it.each([
    ["comment", "The long way home", "Your comment didn't land", 'Your comment on "The long way home" couldn\'t finish settling. Nothing was signed.'],
    ["edit", "Salt maps of the coast road", "Your edit didn't land", 'Your edit of "Salt maps of the coast road" couldn\'t finish settling. Nothing was signed.'],
    ["opinion", "@ada", "Your opinion didn't land", "Your opinion of @ada couldn't finish settling. Nothing was signed."],
    ["vouch", "@rafa", "Your vouch didn't land", "Your vouch for @rafa couldn't finish settling. Nothing was signed."],
    ["keptBatch", "4 kept picks", "Your picks didn't land", "Your 4 kept picks couldn't finish settling. Nothing was signed."],
    // One pick reads the ruled singular (copy-voice; round 88 lane E, jakob 2026-12-16, point 19).
    ["keptBatch", "1 kept pick", "Your picks didn't land", "Your kept pick couldn't finish settling. Nothing was signed."],
    ["walkBack", "The long way home", "Your walk-back didn't land", 'Your walk-back on "The long way home" couldn\'t finish settling. Nothing was signed.'],
  ] as const)("compose_expired_md_13_the_%s_card_reads_its_familys_words_with_dismiss_alone", (kind, name, title, body) => {
    const onDismiss = vi.fn();
    render(<ActNotLandedNotice card={{ id: "c1", kind, name, at: 1 }} onDismiss={onDismiss} />);
    const card = screen.getByTestId(`compose-expired-${kind}`);
    expect(screen.getByTestId(byNode("feed.didntLand")).className).toContain("cg-task-ring");
    expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    expect(card).toHaveTextContent(body);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(screen.getByTestId(byNode("feed.didntLand.dismiss")));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  // ComposeExpired.jsx:44-52: the two bodies that name a person keep the handle
  // one unit; a quoted title holding an at-sign is never split.
  it.each([
    ["opinion", "@ada", ["@ada"]],
    ["vouch", "@rafa", ["@rafa"]],
    ["comment", "A letter to @ada", []],
    ["walkBack", "A letter to @ada", []],
  ] as const)("the_%s_card_draws_the_handle_as_one_unit_only_where_it_names_a_person", (kind, name, units) => {
    render(<ActNotLandedNotice card={{ id: "c1", kind, name, at: 1 }} onDismiss={() => {}} />);
    const body = screen.getByTestId(byNode("feed.didntLand.body"));
    expect([...body.querySelectorAll("[data-name-unit]")].map((unit) => unit.textContent)).toEqual(units);
  });

  // `_shared.jsx` `TaskCard` (`overflowWrap: anywhere`): the quoted title is a
  // person's own words, so an unbroken one breaks inside the card.
  it("breaks an unbroken word in the title it quotes", () => {
    render(<ActNotLandedNotice card={{ id: "c1", kind: "edit", name: "W".repeat(80), at: 1 }} onDismiss={() => {}} />);
    expectWrapsLongWords(screen.getByTestId(byNode("feed.didntLand.body")));
  });

  it("the words are the board's own (ComposeExpired.jsx kind chip)", () => {
    const board = readFileSync(
      join(process.cwd(), "..", "design", "designs", "canonical", "screens", "ComposeExpired.jsx"),
      "utf8",
    );
    for (const [kind, name] of [
      ["comment", "The long way home"],
      ["edit", "Salt maps of the coast road"],
      ["opinion", "@ada"],
      ["vouch", "@rafa"],
      ["walkBack", "The long way home"],
      ["keptBatch", "4 kept picks"],
    ] as const) {
      const words = notLandedWords(kind, name)!;
      expect(board).toContain(words.title);
      expect(board).toContain(words.body.replace(/"/g, '\\\\"'));
    }
  });

  // ComposeExpired.md:13 titles them; the board's chip draws neither.
  it("a tag's and a citation's words are the voice guide's own", () => {
    const voice = readFileSync(join(process.cwd(), "..", "design", "guidelines", "copy-voice.md"), "utf8").replace(/\s+/g, " ");
    for (const [kind, name] of [
      ["tag", '#saltmaps on "The long way home"'],
      ["citation", "The long way home"],
    ] as const) {
      const { title, body } = notLandedWords(kind, name);
      expect(voice).toContain(`\`${title}\` over \`${body}\``);
    }
  });
});

// nodes.json `ComposeExpired` registers `feed.didntLand`, `.title`, `.body`,
// `.dismiss`, `.openDraft` KEYED BY THE CARD'S PLACE among the cards at the
// feed's head, newest first, from 1 (`KEY_RULES.didntLand`; round 88 lane H, H4).
describe("the did-not-land card's registered paths", () => {
  const nodes = () =>
    (
      JSON.parse(readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8")) as {
        screens: Record<string, { nodes: Record<string, string[]> }>;
      }
    ).screens.ComposeExpired!.nodes;
  const registered = () => Object.keys(nodes()).filter((path) => path.startsWith("feed.didntLand"));

  it("compose_expired_the_board_keys_every_path_of_the_card_by_its_place", () => {
    for (const path of registered()) expect(nodes()[path], path).toEqual(["1"]);
  });

  it("the post's card wears every path ComposeExpired registers, keyed by its place", async () => {
    render(<ComposeNotice onDismiss={() => {}} drafts={drafts} />);
    await screen.findByText(/Salt maps/);
    for (const path of registered()) {
      expect(screen.getByTestId(byNode(path, "1"))).toHaveAttribute("data-testid-key", "1");
    }
  });

  it("every other family's card wears the same paths, less openDraft, at the place it is given", () => {
    render(<ActNotLandedNotice place={3} card={{ id: "c1", kind: "vouch", name: "@rafa", at: 1 }} onDismiss={() => {}} />);
    for (const path of registered().filter((path) => path !== "feed.didntLand.openDraft")) {
      expect(screen.getByTestId(byNode(path, "3"))).toBeInTheDocument();
    }
    expect(screen.queryByTestId(byNode("feed.didntLand.openDraft"))).toBeNull();
  });
});
