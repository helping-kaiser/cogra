// THE COMMENT CARD'S ⋮ OFF THE THREAD (round 41): History, Saved and the
// profile's Comments tab each raise the comment's menu over themselves,
// unstacked, wearing their own `menuSheet` paths. The sidecars' lines, per
// host: HistoryCommentMenu(Own).md, SavedCommentMenu.md,
// ProfileCommentsMenu(Own).md, with CommentMenu(Own).md, ReportConfirm.md and
// GuestGate.md for what every host shares.

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { COMMENT_SETTLING, CommentEditDoor, type CommentEditRequest } from "@/lib/compose/comment-edit-door";
import { createTokenStore } from "@/lib/session/token-store";
import { byNode } from "@/test/data-node";
import { hiddenHandlers, hiddenLog } from "@/test/hidden";
import { citingRecord, citingRecords } from "@/test/inbound";
import { gqlLink, startMswServer } from "@/test/msw";
import { answersComment, profileComment } from "@/test/profile-comment";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { stanceHandlers } from "@/test/stance";
import { CommentFeedCard, type CommentFeedView } from "./comment-feed-card";

const routerPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPush, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/history",
}));

// The real editor reads the author's own mark as it opens (`CommentSelfMark`).
const server = startMswServer(
  ...stanceHandlers(),
  gqlLink.query("CommentSelfMark", ({ variables }) =>
    HttpResponse.json({
      data: { comment: { __typename: "Comment", id: variables.id, sensitiveSelfMark: false, sensitiveReason: null } },
    }),
  ),
);

const moderated = (value: string) => ({ __typename: "ModeratedText", value, status: "NORMAL" });

/** The reader, signed in; `u-ada` is the comment's author. */
function signedIn(account: string) {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: account });
  return store;
}

type Host = "history" | "saved" | "profile";

const CARD: Record<Host, string> = {
  history: "history.commentCard",
  saved: "saved.commentCard",
  profile: "profile.comments.commentCard",
};

function mount({
  host = "history",
  reader = "u-reader",
  over = {},
  notify = () => {},
  editor,
  accountState,
}: {
  host?: Host;
  /** The reader's account; null is a guest. */
  reader?: string | null;
  /** What the session's account read answered (`reader-state.ts`). */
  accountState?: "APPLICANT" | "MEMBER";
  over?: Record<string, unknown>;
  notify?: (message: string) => void;
  /** A stand-in for the shell's editor, to drive its two exits. */
  editor?: (request: CommentEditRequest) => ReactNode;
}) {
  const comment = profileComment("c1", over) as unknown as CommentFeedView;
  const card = (
    <CommentFeedCard
      comment={comment}
      from={host}
      testId="card"
      node={{ path: CARD[host], key: "c1" }}
      shape={host === "profile" ? "line" : "thread"}
      onNotify={notify}
      onLinkCopied={() => {}}
    />
  );
  return renderWithProviders(
    editor === undefined ? card : <CommentEditDoor editor={editor} openPost={(postId, from) => routerPush(from ? `/posts/${postId}?from=${from}` : `/posts/${postId}`)}>
        {card}
      </CommentEditDoor>,
    {
      store: reader === null ? createTokenStore() : signedIn(reader),
      writeSigner: fakeWriteSigner(),
      reader: accountState,
    },
  );
}

async function openMenu(host: Host = "history"): Promise<HTMLElement> {
  fireEvent.click(await screen.findByTestId(byNode(`${CARD[host]}.menu`, "c1")));
  return screen.getByTestId(`${host}.menuSheet`);
}

const rowIds = (sheet: HTMLElement) =>
  within(sheet)
    .getAllByRole("button")
    .map((row) => row.getAttribute("data-testid"));

function reportHandler(answer: "sent" | "refused") {
  const targets: string[] = [];
  return {
    targets,
    handler: gqlLink.mutation("SendReport", ({ variables }) => {
      targets.push(variables.target as string);
      return HttpResponse.json({
        data: {
          sendReport: {
            __typename: "SendReportPayload",
            reportedAt: answer === "sent" ? "2026-11-12T12:00:00Z" : null,
            userErrors:
              answer === "sent"
                ? []
                : [{ __typename: "UserError", code: "NOT_FOUND", message: "gone", field: ["target"] }],
          },
        },
      });
    }),
  };
}

beforeEach(() => {
  routerPush.mockClear();
  window.localStorage.clear();
});

describe("the comment card's menu reads its host's rows", () => {
  // HistoryCommentMenu.md:5, SavedCommentMenu.md:5, ProfileCommentsMenu.md:5 —
  // Save or Unsave, Cite, Hide @ada, Cited by, Opinions on this, License
  // terms, Report (round 51; ProfileCommentsMenu.md:7 keeps Hide on the
  // author's own profile).
  it.each<Host>(["history", "saved", "profile"])(
    "someone_elses_comment_on_%s_reads_save_cite_hide_citedBy_opinions_license_report_as_its_menuSheet_rows",
    async (host) => {
      mount({ host });
      const sheet = await openMenu(host);
      expect(rowIds(sheet)).toEqual([
        `${host}.menuSheet.save`,
        `${host}.menuSheet.cite`,
        `${host}.menuSheet.hide`,
        `${host}.menuSheet.citedBy`,
        `${host}.menuSheet.opinions`,
        `${host}.menuSheet.license`,
        `${host}.menuSheet.report`,
      ]);
      expect(within(sheet).getAllByRole("button").map((row) => row.textContent)).toEqual([
        "Save",
        "Cite in a new post",
        "Hide @ada",
        "Cited by",
        "Opinions on this",
        "License terms",
        "Report",
      ]);
      expect(sheet).toHaveAccessibleName("Comment actions");
    },
  );

  // CommentMenu.md:13 — the hide, no confirm, its snackbar on the host.
  it.each<Host>(["history", "saved", "profile"])(
    "hide_on_%s_hides_the_author_with_no_confirm_and_the_hosts_snackbar_names_them",
    async (host) => {
      const log = hiddenLog();
      server.use(...hiddenHandlers(log));
      const notify = vi.fn();
      mount({ host, notify });
      const sheet = await openMenu(host);
      fireEvent.click(within(sheet).getByTestId(`${host}.menuSheet.hide`));
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(notify).toHaveBeenCalledWith("@ada is hidden.", expect.objectContaining({ label: "Undo" }), expect.anything());
      await waitFor(() => expect(log.hides).toEqual([{ actor: "u-ada", at: null }]));
    },
  );

  // CommentMenu.md:15 — a hide that does not go through reverts and the
  // card's own row says so with Retry.
  it("a_failed_hide_leaves_the_line_on_the_cards_row_with_retry", async () => {
    const log = hiddenLog();
    server.use(...hiddenHandlers(log, { failHide: true }));
    mount({});
    const sheet = await openMenu();
    fireEvent.click(within(sheet).getByTestId("history.menuSheet.hide"));
    expect(await screen.findByTestId("card-row-line")).toHaveTextContent("That didn't go through.");
    // In the comment card's row-line slot, under its action row (jakob
    // 2026-12-07, point 5 (a)), never inside the row.
    expect(screen.getByTestId("card-row-slot-host")).toContainElement(screen.getByTestId("card-row-line"));
    expect(screen.getByTestId(byNode(`${CARD.history}.actionRow`, "c1"))).not.toContainElement(
      screen.getByTestId("card-row-line"),
    );
    fireEvent.click(screen.getByTestId("card-row-line-retry"));
    await waitFor(() => expect(log.hides).toHaveLength(2));
  });

  // CommentMenu.md:47 — a guest's Hide raises the join gate; nothing is sent.
  it("a_guests_hide_raises_the_join_gate_and_sends_nothing", async () => {
    const log = hiddenLog();
    server.use(...hiddenHandlers(log));
    mount({ reader: null });
    const sheet = await openMenu();
    fireEvent.click(within(sheet).getByTestId("history.menuSheet.hide"));
    expect(await screen.findByTestId("join-prompt")).toBeInTheDocument();
    expect(log.hides).toEqual([]);
  });

  // CommentMenu.md:9 — someone else's REMOVED comment keeps Hide.
  it("someone_elses_removed_comment_keeps_hide", async () => {
    mount({
      over: {
        content: { __typename: "ModeratedText", value: null, status: "REDACTED" },
        removal: { __typename: "Removal", at: "2026-11-18T10:00:00Z", by: "AUTHOR" },
      },
    });
    const sheet = await openMenu();
    expect(within(sheet).getByTestId("history.menuSheet.hide")).toHaveTextContent("Hide @ada");
  });

  // HistoryCommentMenuOwn.md:5, ProfileCommentsMenuOwn.md:5 — Edit, then
  // Remove, after Cite; no Report row.
  it.each<Host>(["history", "profile"])(
    "your_own_comment_on_%s_reads_save_cite_edit_remove_citedBy_opinions_license_and_no_report",
    async (host) => {
      mount({ host, reader: "u-ada" });
      const sheet = await openMenu(host);
      expect(rowIds(sheet)).toEqual([
        `${host}.menuSheet.save`,
        `${host}.menuSheet.cite`,
        `${host}.menuSheet.edit`,
        `${host}.menuSheet.remove`,
        `${host}.menuSheet.citedBy`,
        `${host}.menuSheet.opinions`,
        `${host}.menuSheet.license`,
      ]);
      expect(within(sheet).queryByText("Report")).toBeNull();
      // CommentMenu.md:9 — never Hide on the reader's own.
      expect(within(sheet).queryByTestId(`${host}.menuSheet.hide`)).toBeNull();
    },
  );

  // SavedCommentMenu.md:5 — the comment kept, its first row reads Unsave.
  it("a_kept_comment_on_saved_leads_with_unsave", async () => {
    mount({ host: "saved", over: { viewerBookmarkedAt: "2026-11-01T00:00:00Z" } });
    const sheet = await openMenu("saved");
    expect(within(sheet).getByTestId("saved.menuSheet.save")).toHaveTextContent("Unsave");
  });

  // Every card mounts its own sheet, and one registered node names one open
  // sheet: the nodes are worn only while the sheet is up.
  it("the_closed_sheet_wears_no_registered_node", async () => {
    mount({});
    await screen.findByTestId(byNode("history.commentCard.menu", "c1"));
    expect(screen.queryByTestId("history.menuSheet")).toBeNull();
    expect(screen.getByTestId("card-menu-sheet")).toBeInTheDocument();
  });

  // CommentMenuOwn.md:11 — no comment's card carries an Edit button.
  it("no_comment_card_carries_an_edit_button", async () => {
    mount({ reader: "u-ada" });
    await screen.findByTestId(byNode("history.commentCard.menu", "c1"));
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
  });
});

describe("Report on a comment off the thread", () => {
  // HistoryCommentMenu.md:17, SavedCommentMenu.md:17, ProfileCommentsMenu.md:17
  // — the menu closes, the confirm rises over the host titled Report this
  // comment?, and NEVER anything is sent yet.
  it.each<Host>(["history", "saved", "profile"])(
    "report_on_%s_closes_the_menu_and_raises_the_confirm_sending_nothing",
    async (host) => {
      const report = reportHandler("sent");
      server.use(report.handler);
      mount({ host });
      const sheet = await openMenu(host);
      fireEvent.click(within(sheet).getByTestId(`${host}.menuSheet.report`));
      const confirm = await screen.findByTestId("card-report-sheet");
      expect(confirm).toHaveAccessibleName("Report this comment?");
      expect((confirm as HTMLDialogElement).open).toBe(true);
      expect(screen.queryAllByTestId(`${host}.menuSheet`).some((d) => (d as HTMLDialogElement).open)).toBe(false);
      expect(screen.queryByTestId("card-report-sheet-text")).toBeNull();
      expect(report.targets).toEqual([]);
    },
  );

  // ReportConfirm.md:11 — the sheet closes, the report goes out, Reported.
  it("the_confirms_report_sends_once_and_the_hosts_snackbar_reads_reported", async () => {
    const report = reportHandler("sent");
    server.use(report.handler);
    const notify = vi.fn();
    mount({ notify });
    fireEvent.click(within(await openMenu()).getByTestId("history.menuSheet.report"));
    fireEvent.click(await screen.findByTestId("card-report-sheet-report"));
    await waitFor(() => expect(notify).toHaveBeenCalledWith("Reported."));
    expect(report.targets).toEqual(["c1"]);
    await waitFor(() => expect((screen.getByTestId("card-report-sheet") as HTMLDialogElement).open).toBe(false));
  });

  // ReportConfirm.md:13 — refused: the sheet stays with its line and Retry,
  // NEVER the snackbar.
  it("a_refused_report_keeps_the_sheet_with_its_line_and_never_notifies", async () => {
    server.use(reportHandler("refused").handler);
    const notify = vi.fn();
    mount({ notify });
    fireEvent.click(within(await openMenu()).getByTestId("history.menuSheet.report"));
    fireEvent.click(await screen.findByTestId("card-report-sheet-report"));
    expect(await screen.findByTestId("card-report-sheet-line")).toHaveTextContent(
      /^That didn't go through\. Try again\.$/,
    );
    expect(screen.getByTestId("card-report-sheet-report")).toHaveTextContent(/^Retry$/);
    expect(notify).not.toHaveBeenCalled();
    expect((screen.getByTestId("card-report-sheet") as HTMLDialogElement).open).toBe(true);
  });

  // ReportConfirm.md:19 — Cancel: the sheet closes, NEVER anything sent.
  it("cancel_closes_the_confirm_and_sends_nothing", async () => {
    const report = reportHandler("sent");
    server.use(report.handler);
    mount({});
    fireEvent.click(within(await openMenu()).getByTestId("history.menuSheet.report"));
    fireEvent.click(await screen.findByTestId("card-report-sheet-cancel"));
    await waitFor(() => expect((screen.getByTestId("card-report-sheet") as HTMLDialogElement).open).toBe(false));
    expect(report.targets).toEqual([]);
  });
});

describe("Edit on your own comment off the thread", () => {
  // HistoryCommentMenuOwn.md:7, ProfileCommentsMenuOwn.md:7, CommentMenuOwn.md:13
  // — the menu closes and the comment's edit opens over the host.
  it.each<Host>(["history", "profile"])("edit_on_%s_opens_the_comments_edit_over_the_host", async (host) => {
    mount({ host, reader: "u-ada", over: { content: moderated("old words") } });
    fireEvent.click(within(await openMenu(host)).getByTestId(`${host}.menuSheet.edit`));
    const edit = await screen.findByTestId("comment-edit");
    expect(edit).toHaveAccessibleName("Edit comment");
    expect(screen.getByTestId("commentEdit.words.input")).toHaveValue("old words");
    expect(screen.queryAllByTestId(`${host}.menuSheet`).some((d) => (d as HTMLDialogElement).open)).toBe(false);
    // The host stands beneath: the card is still there.
    expect(screen.getByTestId(byNode(CARD[host], "c1"))).toBeInTheDocument();
  });

  // The editor needs what the comment answers and its thread: a reply names
  // its parent comment, a top-level comment the post.
  it("the_edit_is_handed_the_comment_its_parent_and_its_thread", async () => {
    const asked: CommentEditRequest[] = [];
    mount({
      reader: "u-ada",
      over: { target: answersComment("c0", "mira") },
      editor: (request) => {
        asked.push(request);
        return <div data-testid="stub-editor" />;
      },
    });
    fireEvent.click(within(await openMenu()).getByTestId("history.menuSheet.edit"));
    await screen.findByTestId("stub-editor");
    expect(asked[0]).toMatchObject({ parentId: "c0", postId: "p1", targetLabel: "@mira's comment" });
    expect(asked[0]!.comment.id).toBe("c1");
  });

  // Leaving the edit returns to the host as it was, nothing kept.
  it("leaving_the_edit_returns_to_the_host_and_says_nothing", async () => {
    const notify = vi.fn();
    mount({
      reader: "u-ada",
      notify,
      editor: ({ onLeave }) => (
        <button type="button" data-testid="stub-leave" onClick={onLeave}>
          leave
        </button>
      ),
    });
    fireEvent.click(within(await openMenu()).getByTestId("history.menuSheet.edit"));
    fireEvent.click(await screen.findByTestId("stub-leave"));
    expect(screen.queryByTestId("stub-leave")).toBeNull();
    expect(notify).not.toHaveBeenCalled();
    expect(routerPush).not.toHaveBeenCalled();
  });

  // A part of the edit landed: the card reads its comment again and says
  // nothing, so the next Edit opens on the comment as it landed.
  it("leaving_an_edit_of_which_a_part_landed_reads_the_comment_again", async () => {
    server.use(
      gqlLink.query("CommentCard", () =>
        HttpResponse.json({ data: { comment: profileComment("c1", { content: moderated("better words") }) } }),
      ),
    );
    const notify = vi.fn();
    mount({
      reader: "u-ada",
      notify,
      over: { content: moderated("old words") },
      editor: ({ onLeave, onLeftPart = onLeave }: CommentEditRequest & { readonly onLeftPart?: () => void }) => (
        <button type="button" data-testid="stub-leave" onClick={onLeftPart}>
          leave
        </button>
      ),
    });
    fireEvent.click(within(await openMenu()).getByTestId("history.menuSheet.edit"));
    fireEvent.click(await screen.findByTestId("stub-leave"));
    expect(screen.queryByTestId("stub-leave")).toBeNull();
    const card = screen.getByTestId(byNode("history.commentCard", "c1"));
    await waitFor(() => expect(card).toHaveTextContent("better words"));
    expect(notify).not.toHaveBeenCalled();
  });

  // CommentEdit.md:171 — the comment removed while the edit stood open: off the
  // thread, the edit leaves and the post's page opens, its read carrying the mark.
  it("an_edit_of_a_comment_removed_meanwhile_closes_onto_the_posts_page", async () => {
    const notify = vi.fn();
    mount({
      reader: "u-ada",
      notify,
      editor: ({ onRemoved }) => (
        <button
          type="button"
          data-testid="stub-removed"
          onClick={() => onRemoved({ __typename: "Removal", at: "2026-12-01T10:00:00Z", by: "AUTHOR" })}
        >
          removed
        </button>
      ),
    });
    fireEvent.click(within(await openMenu()).getByTestId("history.menuSheet.edit"));
    fireEvent.click(await screen.findByTestId("stub-removed"));
    expect(screen.queryByTestId("stub-removed")).toBeNull();
    // It names the list the edit began on (PostDetail.md:75).
    expect(routerPush).toHaveBeenCalledWith("/posts/p1?from=history");
    expect(notify).not.toHaveBeenCalled();
  });

  // PostDetail.md:75: a restore begun at the edit's seal returns to the post's
  // page, which names the list the edit began on (`commentEditReturn`).
  it("the_edit_is_asked_for_with_the_list_it_began_on", async () => {
    const asked: (string | null | undefined)[] = [];
    mount({
      reader: "u-ada",
      editor: ({ threadFrom }) => {
        asked.push(threadFrom);
        return <p data-testid="stub-editor">editing</p>;
      },
    });
    fireEvent.click(within(await openMenu()).getByTestId("history.menuSheet.edit"));
    await screen.findByTestId("stub-editor");
    expect(asked[0]).toBe("history");
  });

  // PostDetail.md:75: a comment card on a list takes its list's own label.
  it("a_post_opened_through_the_cards_cited_by_names_the_list", async () => {
    server.use(citingRecords([citingRecord("bob", { kind: "post", id: "p9", title: "A reply post" }, 0.5, 0.5)]));
    mount({});
    fireEvent.click(within(await openMenu()).getByTestId("history.menuSheet.citedBy"));
    const row = await screen.findByTestId("card-cited-by-sheet-row-1");
    expect(row.closest("a") ?? row).toHaveAttribute("href", "/posts/p9?from=history");
  });

  // Seam 316 item 7, design's lean (a) at jakob as question 21: the edit
  // returns to the host it was opened from, the card settling in place with
  // the thread's settling snackbar — NEVER a trip into the thread.
  it("a_signed_edit_settles_the_card_in_place_with_the_settling_snackbar", async () => {
    server.use(
      gqlLink.query("CommentCard", () =>
        HttpResponse.json({
          data: {
            comment: profileComment("c1", {
              content: moderated("better words"),
              landing: { __typename: "Landing", state: "PENDING" },
            }),
          },
        }),
      ),
    );
    const notify = vi.fn();
    mount({
      reader: "u-ada",
      notify,
      over: { content: moderated("old words") },
      editor: ({ onSigned }) => (
        <button type="button" data-testid="stub-sign" onClick={onSigned}>
          sign
        </button>
      ),
    });
    fireEvent.click(within(await openMenu()).getByTestId("history.menuSheet.edit"));
    fireEvent.click(await screen.findByTestId("stub-sign"));
    expect(notify).toHaveBeenCalledWith(COMMENT_SETTLING);
    const card = screen.getByTestId(byNode("history.commentCard", "c1"));
    await waitFor(() => expect(card).toHaveTextContent("better words"));
    expect(card).not.toHaveTextContent("old words");
    expect(screen.getByTestId("card-pending")).toBeInTheDocument();
    expect(routerPush).not.toHaveBeenCalled();
  });

  // EVERY HOST HANDS THE CARD THE COMMENT WHOLE (the tag page through its own
  // `TaggedComments` read): the editor starts from the card's comment, its
  // topics and citations, with no read first.
  it("an_edit_starts_from_the_cards_comment_whole_with_no_read_first", async () => {
    let reads = 0;
    server.use(
      gqlLink.query("CommentCard", () => {
        reads += 1;
        return HttpResponse.json({ data: { comment: profileComment("c1") } });
      }),
    );
    const asked: CommentEditRequest[] = [];
    mount({
      reader: "u-ada",
      editor: (request) => {
        asked.push(request);
        return <div data-testid="stub-editor" />;
      },
    });
    fireEvent.click(within(await openMenu()).getByTestId("history.menuSheet.edit"));
    await screen.findByTestId("stub-editor");
    expect(reads).toBe(0);
    expect(asked[0]!.comment.topics).toEqual([]);
    expect(asked[0]!.comment.referenceCount).toBe(0);
  });
});

// TopicsLine.jsx: a card with no topics and no citations draws no line.
describe("a comment card with no topics and no citations", () => {
  it("draws_no_tags_line", async () => {
    mount({ host: "profile" });
    await screen.findByTestId(byNode("profile.comments.commentCard", "c1"));
    expect(screen.queryByTestId(byNode("profile.comments.commentCard.tagsLine", "c1"))).toBeNull();
  });
});

describe("an applicant at the comment card's menu", () => {
  // ApplicantFeed.md:49's NEVER the wizard opens, at a comment's Cite, with
  // ProfileMenu.md:19's answer on the host's snackbar.
  it.each(["history", "saved", "profile"] as const)(
    "an_applicants_cite_on_%s_says_post_once_in_and_opens_no_wizard",
    async (host) => {
      const notify = vi.fn();
      mount({ host, accountState: "APPLICANT", notify });
      fireEvent.click(within(await openMenu(host)).getByTestId(`${host}.menuSheet.cite`));
      expect(notify).toHaveBeenCalledWith("You can post once you're in.");
      expect(routerPush).not.toHaveBeenCalled();
      expect(screen.queryByTestId("join-prompt")).toBeNull();
    },
  );

  // A member's Cite is unchanged: the wizard, the comment staged.
  it("a_members_cite_opens_the_wizard_with_the_comment_staged", async () => {
    const notify = vi.fn();
    mount({ host: "history", accountState: "MEMBER", notify });
    fireEvent.click(within(await openMenu()).getByTestId("history.menuSheet.cite"));
    expect(routerPush).toHaveBeenCalledWith("/compose?reference=c1");
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("a guest at the comment card's menu", () => {
  // GuestGate.md:5 — Save, Cite in a new post (and Report, ReportConfirm.md:21)
  // close the menu and raise the ask; NEVER the act happens.
  it.each(["save", "cite", "report"])("a_guests_%s_raises_the_join_ask", async (row) => {
    const report = reportHandler("sent");
    server.use(report.handler);
    mount({ host: "profile", reader: null });
    fireEvent.click(within(await openMenu("profile")).getByTestId(`profile.menuSheet.${row}`));
    expect(await screen.findByTestId("join-prompt")).toHaveTextContent("Join the conversation");
    expect(screen.queryByTestId("card-report-sheet")).toBeNull();
    expect(routerPush).not.toHaveBeenCalled();
    expect(report.targets).toEqual([]);
  });

  // GuestGate.md:7 — License terms opens without the ask; seam 316 item 8,
  // design's lean (b) at jakob as question 22 — the two read-only rows too.
  it.each(["citedBy", "opinions", "license"])("a_guests_%s_opens_without_the_ask", async (row) => {
    mount({ host: "profile", reader: null });
    fireEvent.click(within(await openMenu("profile")).getByTestId(`profile.menuSheet.${row}`));
    expect(screen.queryByTestId("join-prompt")).toBeNull();
  });
});
