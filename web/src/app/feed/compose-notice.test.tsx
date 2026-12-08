import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { emptyWizard } from "@/lib/compose/wizard";
import type { ComposeDraftStore } from "@/lib/compose/draft-store";
import { settleReaderState } from "@/lib/session/reader-state";
import { CarriedSnackbar } from "@/lib/ui/carried-snackbar";
import { ComposeNotice, composeNoticeAt, newestFirst, ProfileChangeNotice } from "./compose-notice";

const drafts = {
  load: () => Promise.resolve({ ...emptyWizard(), title: "Salt maps of the coast road" }),
} as unknown as ComposeDraftStore;

describe("ComposeNotice", () => {
  // ComposeExpired: a `TaskCard` — the task ring, the title, the mark — on the
  // feed card's ground, in copy-voice's words (straight quotes around the name).
  it("is a task card naming the post that did not land", async () => {
    render(<ComposeNotice onDismiss={vi.fn()} drafts={drafts} />);
    const card = screen.getByTestId("compose-expired");
    expect(card.className).toContain("cg-task-ring");
    expect(screen.getByRole("heading", { name: "Your post didn't land" })).toBeInTheDocument();
    expect(
      await screen.findByText(
        '"Salt maps of the coast road" couldn\'t finish settling. Nothing was spent — your draft is saved.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByTestId("compose-expired-open")).toHaveAttribute("href", "/compose");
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
    fireEvent(screen.getByTestId("compose-expired-open"), tap);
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
    expect(screen.getByTestId("compose-expired-open")).toHaveAttribute("href", "/compose");
    expect(screen.queryByTestId("carried-snackbar")).toBeNull();
    await screen.findByText(/couldn't finish settling/);
  });
});

// ComposeExpired.md:13, :15; ProfileEdit.md:101: the profile family keeps the
// post's shape, names itself, and carries Dismiss alone.
describe("ProfileChangeNotice", () => {
  it("is the same task card in the profile family's words, Dismiss alone", () => {
    const onDismiss = vi.fn();
    render(<ProfileChangeNotice onDismiss={onDismiss} />);
    const card = screen.getByTestId("compose-expired-profile");
    expect(card.className).toContain("cg-task-ring");
    expect(screen.getByRole("heading", { name: "Your profile change didn't land" })).toBeInTheDocument();
    expect(card).toHaveTextContent("Your profile change couldn't finish settling. Nothing was spent.");
    expect(card).not.toHaveTextContent("draft");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(screen.getByTestId("compose-expired-profile-dismiss"));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

// ComposeExpired.md:17 (jakob 2026-12-04, question 13): newest first.
describe("the did-not-land cards' order", () => {
  it("reads the wizard's arrival off the URL, and nothing that is not a time", () => {
    expect(composeNoticeAt("1733650000000")).toBe(1733650000000);
    expect(composeNoticeAt(null)).toBeNull();
    expect(composeNoticeAt("soon")).toBeNull();
    expect(composeNoticeAt("-5")).toBeNull();
    expect(composeNoticeAt("99999999999999999999")).toBeNull();
  });

  it("stands newest first, a card with no known arrival as the newest", () => {
    const order = (cards: { key: string; at: number | null }[]) => newestFirst(cards).map((card) => card.key);
    expect(order([{ key: "post", at: 1 }, { key: "profile", at: 2 }])).toEqual(["profile", "post"]);
    expect(order([{ key: "post", at: 3 }, { key: "profile", at: 2 }])).toEqual(["post", "profile"]);
    expect(order([{ key: "profile", at: 2 }, { key: "post", at: null }])).toEqual(["post", "profile"]);
  });
});
