// The feed-hosted post menu (FeedPostMenu.md; ruling 84) and the report it
// carries at its tail (ReportConfirm.md; ruling 75, FC-G15): one sheet the
// feed hosts for every card, over the feed, and a report that is sent only by
// the confirm's commit — whose snackbar never claims a report that did not go
// out.

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NOT_A_RETRY_LIMIT_LINE } from "@/lib/ui2/task-page";

import { createTokenStore } from "@/lib/session/token-store";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { stanceHandlers } from "@/test/stance";
import { citingRecord, citingRecords, nodeOpinions, opinionRecord } from "@/test/inbound";
import { byNode } from "@/test/data-node";
import { CarriedSnackbar } from "@/lib/ui/carried-snackbar";
import { FeedView } from "./feed-view";
import { forgetFeed } from "./feed-memory";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push }),
  useSearchParams: () => new URLSearchParams(),
}));

function moderated(value: string | null) {
  return { __typename: "ModeratedText", value, status: "NORMAL" };
}

function post(id: string, authorId = "u1") {
  return {
    __typename: "Post",
    id,
    comments: { __typename: "CommentConnection", totalCount: 0 },
    title: moderated(`Post ${id}`),
    description: moderated(null),
    content: moderated(`body of ${id}`),
    attachments: [] as unknown[],
    attachmentsStatus: "NORMAL",
    sensitiveSelfMark: false,
    sensitiveReason: null,
    author: {
      __typename: "User",
      id: authorId,
      handle: "alice",
      displayName: { __typename: "ModeratedText", value: "Alice" },
      avatar: null,
    },
    createdAt: "2026-08-12T10:00:00Z",
    updatedAt: "2026-08-12T10:00:00Z",
    landing: { __typename: "Landing", state: "LANDED" },
    moderationStatus: "NORMAL",
    // No removal: the node stands (api-spec.md `Post.removal`).
    removal: null,
    genesisRecordId: "rec-genesis",
    license: { __typename: "License", attribution: 0, provenance: 0 },
    topics: [],
    referenceCount: 0,
  };
}

/** The ranked feed's two reads over `nodes`, ranked in the order given. */
function rankedFeed(nodes: ReturnType<typeof post>[]) {
  return [
    gqlLink.query("FeedRanking", () =>
      HttpResponse.json({
        data: {
          feedRanking: {
            __typename: "FeedRanking",
            asOfEpoch: 4,
            entries: nodes.map((node, index) => ({
              __typename: "FeedEntry",
              targetId: node.id,
              kind: "POST",
              score: 1 - index / 100,
              mark: null,
              newestIndex: index,
            })),
            settling: [],
          },
        },
      }),
    ),
    gqlLink.query("Feed", ({ variables }) => {
      const ids = variables.orderedIds as string[];
      return HttpResponse.json({
        data: {
          feed: {
            __typename: "FeedConnection",
            edges: nodes
              .filter((node) => ids.includes(node.id))
              .map((node) => ({ __typename: "FeedEdge", node })),
          },
        },
      });
    }),
  ];
}

const meHandler = gqlLink.query("Me", () =>
  HttpResponse.json({
    data: {
      me: {
        __typename: "User",
        id: "acct-1",
        handle: "ada",
        displayName: { __typename: "ModeratedText", value: null },
        accountState: "MEMBER",
        hasReciprocated: true,
        vouchBackDismissed: false,
        invitedBy: null,
      },
    },
  }),
);

const borrowedViewHandler = gqlLink.query("BorrowedView", () =>
  HttpResponse.json({ data: { borrowedView: null } }),
);

const server = startMswServer(...stanceHandlers(), borrowedViewHandler, meHandler);

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return store;
}

/** How the server answers a report. */
type ReportAnswer = "sent" | "rate-limited" | "not-found" | "no-answer";

/** The report mutation, counting what it was asked; `answer` picks its reply. */
function reportHandler(answer: ReportAnswer) {
  const targets: string[] = [];
  return {
    targets,
    handler: gqlLink.mutation("SendReport", ({ variables }) => {
      targets.push(variables.target as string);
      if (answer === "no-answer") return HttpResponse.error();
      if (answer === "rate-limited") {
        // A spent rate limit rides the transport tier (api-spec `sendReport`).
        return HttpResponse.json({
          data: null,
          errors: [{ message: "rate limited; retry later", extensions: { code: "RATE_LIMITED" } }],
        });
      }
      return HttpResponse.json({
        data: {
          sendReport: {
            __typename: "SendReportPayload",
            reportedAt: answer === "sent" ? "2026-10-13T12:00:00Z" : null,
            userErrors:
              answer === "sent"
                ? []
                : [
                    {
                      __typename: "UserError",
                      code: "NOT_FOUND",
                      message: "no post, comment or profile has this id",
                      field: ["target"],
                    },
                  ],
          },
        },
      });
    }),
  };
}

const sent: ReportAnswer = "sent";

async function openMenu() {
  fireEvent.click(await screen.findByTestId(byNode("feed.card.menu", "p1")));
  return screen.getByTestId("feed.menuSheet") as HTMLDialogElement;
}

async function openReport() {
  await openMenu();
  fireEvent.click(screen.getByTestId("feed.menuSheet.report"));
  return screen.getByTestId("feed.reportSheet") as HTMLDialogElement;
}

function snackbar() {
  return screen.queryByTestId("feed.snackbar");
}

describe("the feed's post menu", () => {
  beforeEach(() => {
    window.localStorage.clear();
    push.mockClear();
    forgetFeed();
  });

  // FeedPostMenu.md:3
  it("a_cards_menu_rises_over_the_feed_which_stands_unchanged_beneath", async () => {
    server.use(...rankedFeed([post("p1"), post("p2")]));
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const sheet = await openMenu();
    expect(sheet.open).toBe(true);
    expect(screen.getByTestId(byNode("feed.card.menu", "p1"))).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    // One sheet for every card: the feed hosts it, and the cards stand.
    expect(screen.getAllByTestId("feed.menuSheet")).toHaveLength(1);
    expect(screen.getByTestId(byNode("feed.card", "p2"))).toBeInTheDocument();
  });

  // FeedPostMenu.md:5
  it("the_feed_menu_reads_save_cite_hide_cited_by_opinions_license_then_report_at_the_tail", async () => {
    server.use(...rankedFeed([post("p1")]));
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await openMenu();
    const order = Array.from(
      screen.getByTestId("feed-menu-sheet-body").querySelectorAll("[data-testid]"),
      (node) => node.getAttribute("data-testid"),
    );
    expect(order).toEqual([
      "feed.menuSheet.save",
      "feed.menuSheet.cite",
      "feed.menuSheet.hide",
      "feed.menuSheet.citedBy",
      "feed.menuSheet.opinions",
      "feed.menuSheet.license",
      "feed.menuSheet.report",
    ]);
    expect(screen.getByTestId("feed.menuSheet.citedBy")).toHaveTextContent("Cited by");
    expect(screen.getByTestId("feed.menuSheet.opinions")).toHaveTextContent("Opinions on this");
    // :7 — the post is not kept, so the row reads Save.
    expect(screen.getByTestId("feed.menuSheet.save")).toHaveTextContent("Save");
    expect(screen.getByTestId("feed.menuSheet.hide")).toHaveTextContent("Hide @alice");
    expect(screen.getByTestId("feed.menuSheet.report")).toHaveTextContent("Report");
  });

  // An author's own rows on the feed wear FeedPostMenuOwn's paths — and carry
  // no Report.
  it("the_authors_own_menu_on_the_feed_carries_no_report", async () => {
    server.use(...rankedFeed([post("p1", "acct-1")]));
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await openMenu();
    expect(screen.getByTestId("feed.menuSheet.edit")).toHaveTextContent("Edit");
    expect(screen.queryByTestId("feed.menuSheet.report")).not.toBeInTheDocument();
    expect(screen.queryByTestId("feed.menuSheet.hide")).not.toBeInTheDocument();
  });

  // FeedPostMenuOwn.md:5
  it("the_authors_own_feed_menu_reads_save_cite_edit_sensitive_remove_cited_by_opinions_license", async () => {
    server.use(...rankedFeed([post("p1", "acct-1")]));
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await openMenu();
    const order = Array.from(
      screen.getByTestId("feed-menu-sheet-body").querySelectorAll("[data-testid]"),
      (node) => node.getAttribute("data-testid"),
    );
    expect(order).toEqual([
      "feed.menuSheet.save",
      "feed.menuSheet.cite",
      "feed.menuSheet.edit",
      "feed.menuSheet.markSensitive",
      "feed.menuSheet.remove",
      "feed.menuSheet.citedBy",
      "feed.menuSheet.opinions",
      "feed.menuSheet.license",
    ]);
  });

  // ReaderPostMenu.md:31, CitedBy.md:5 — what cites the post comes up over
  // the feed, the list still open beneath it.
  it("cited_by_closes_the_menu_and_raises_what_cites_the_post_over_the_feed", async () => {
    const reads: string[] = [];
    server.use(
      ...rankedFeed([post("p1"), post("p2")]),
      citingRecords([citingRecord("bob", { kind: "post", id: "p9", title: "A reply post" }, 0.5, 0.5)], (id) =>
        reads.push(id),
      ),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const menu = await openMenu();
    fireEvent.click(screen.getByTestId("feed.menuSheet.citedBy"));
    await waitFor(() => expect(menu.open).toBe(false));
    const sheet = screen.getByTestId("postDetail.citedBySheet") as HTMLDialogElement;
    expect(sheet.open).toBe(true);
    expect(await screen.findByTestId(byNode("postDetail.citedBySheet.citation", "1"))).toHaveTextContent(
      "A reply post",
    );
    expect(reads).toEqual(["p1"]);
    // Over the feed: the cards stand beneath it.
    expect(screen.getByTestId(byNode("feed.card", "p2"))).toBeInTheDocument();
  });

  // ReaderPostMenu.md:33, PostOpinions.md:5
  it("opinions_closes_the_menu_and_raises_the_posts_opinions_over_the_feed", async () => {
    const reads: string[] = [];
    server.use(
      ...rankedFeed([post("p1")]),
      nodeOpinions([opinionRecord("bob", 0.4, 0.6)], (id) => reads.push(id)),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const menu = await openMenu();
    fireEvent.click(screen.getByTestId("feed.menuSheet.opinions"));
    await waitFor(() => expect(menu.open).toBe(false));
    const sheet = screen.getByTestId("postDetail.opinionsSheet") as HTMLDialogElement;
    expect(sheet.open).toBe(true);
    expect(sheet).toHaveTextContent("Opinions on this post");
    expect(await screen.findByTestId(byNode("postDetail.opinionsSheet.opinion", "u-bob"))).toBeInTheDocument();
    expect(reads).toEqual(["p1"]);
  });

  // ReaderPostMenu.md:35, CitedBy.md:19, PostOpinions.md:25 — the rows stand
  // at zero, and the sheet then says so alone.
  it("at_zero_cited_by_stands_and_its_sheet_reads_nothing_cites_this_yet", async () => {
    server.use(...rankedFeed([post("p1")]));
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await openMenu();
    fireEvent.click(screen.getByTestId("feed.menuSheet.citedBy"));
    expect(await screen.findByTestId("postDetail.citedBySheet.empty")).toHaveTextContent(
      "Nothing cites this yet",
    );
  });

  it("at_zero_opinions_stands_and_its_sheet_reads_no_opinions_yet", async () => {
    server.use(...rankedFeed([post("p1")]));
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await openMenu();
    fireEvent.click(screen.getByTestId("feed.menuSheet.opinions"));
    expect(await screen.findByTestId("postDetail.opinionsSheet.empty")).toHaveTextContent("No opinions yet");
  });

  // FeedPostMenu.md:25 — a reading is open to a guest: no join ask.
  it("a_guests_cited_by_and_opinions_open_their_sheets_and_never_the_join_ask", async () => {
    server.use(
      ...rankedFeed([post("p1")]),
      // A guest's feed reads through the borrowed vantage.
      gqlLink.query("BorrowedView", () =>
        HttpResponse.json({
          data: {
            borrowedView: {
              __typename: "User",
              id: "genesis-id",
              handle: "genesis_mod",
              displayName: { __typename: "ModeratedText", value: "Genesis Moderator" },
              avatar: null,
            },
          },
        }),
      ),
    );
    renderWithProviders(<FeedView />, { reader: null });
    await openMenu();
    fireEvent.click(screen.getByTestId("feed.menuSheet.opinions"));
    expect(await screen.findByTestId("postDetail.opinionsSheet")).toBeInTheDocument();
    expect(screen.queryByTestId("join-prompt")).not.toBeInTheDocument();
  });

  // FeedPostMenu.md:17
  it("cite_opens_the_wizard_fresh_with_the_post_riding_along", async () => {
    server.use(...rankedFeed([post("p1")]));
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await openMenu();
    fireEvent.click(screen.getByTestId("feed.menuSheet.cite"));
    expect(push).toHaveBeenCalledWith("/compose?reference=p1");
  });

  // ApplicantFeed.md:49 (NEVER the wizard opens) and ProfileMenu.md:19's
  // answer, at the post's own door: an applicant's Cite tells on the feed's
  // snackbar.
  it("an_applicants_cite_says_post_once_in_and_opens_no_wizard", async () => {
    server.use(...rankedFeed([post("p1")]));
    renderWithProviders(<FeedView />, { store: signedInStore(), reader: "APPLICANT" });
    const menu = await openMenu();
    fireEvent.click(screen.getByTestId("feed.menuSheet.cite"));
    expect(await screen.findByTestId("feed.snackbar")).toHaveTextContent("You can post once you're in.");
    expect(push).not.toHaveBeenCalled();
    await waitFor(() => expect(menu.open).toBe(false));
  });

  // ApplicantFeed.md:45, :53 — every feed.card.actionRow.stance.anchor wears
  // the locked look; a tap tells AND NEVER the pad blooms.
  it("an_applicants_card_stance_anchor_is_locked_and_its_tap_says_give_your_opinion_once_in", async () => {
    server.use(...rankedFeed([post("p1")]));
    renderWithProviders(
      <>
        <FeedView />
        <CarriedSnackbar />
      </>,
      { store: signedInStore(), reader: "APPLICANT" },
    );
    const anchor = await screen.findByTestId(byNode("feed.card.actionRow.stance.anchor", "p1"));
    expect(anchor.className).toContain("opacity-[var(--state-disabled)]");
    fireEvent.click(anchor);
    expect(screen.getByTestId("carried-snackbar")).toHaveTextContent("You can give your opinion once you're in.");
    expect(document.querySelector('[data-testid$="-pad"], [data-testid$=".pad"]')).toBeNull();
  });

  // GuestGate.md:5 — a guest's Cite still asks to join.
  it("a_guests_cite_still_raises_the_join_ask", async () => {
    server.use(
      ...rankedFeed([post("p1")]),
      gqlLink.query("BorrowedView", () =>
        HttpResponse.json({
          data: {
            borrowedView: {
              __typename: "User",
              id: "genesis-id",
              handle: "genesis_mod",
              displayName: { __typename: "ModeratedText", value: "Genesis Moderator" },
              avatar: null,
            },
          },
        }),
      ),
    );
    renderWithProviders(<FeedView />, { reader: null });
    await openMenu();
    fireEvent.click(screen.getByTestId("feed.menuSheet.cite"));
    expect(await screen.findByTestId("join-prompt")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  // FeedPostMenu.md:21
  it("license_closes_the_menu_and_raises_the_terms_over_the_feed", async () => {
    server.use(...rankedFeed([post("p1")]));
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const menu = await openMenu();
    fireEvent.click(screen.getByTestId("feed.menuSheet.license"));
    expect(screen.getByTestId("feed.licenseSheet.terms")).toHaveTextContent("Public domain");
    expect((screen.getByTestId("feed.licenseSheet") as HTMLDialogElement).open).toBe(true);
    expect(screen.getByTestId("feed.licenseSheet.dragHandle")).toBeInTheDocument();
    await waitFor(() => expect(menu.open).toBe(false));
    // Over the feed, never a state of the card (PostLicense.md:9).
    expect(screen.getByTestId(byNode("feed.card", "p1"))).not.toContainElement(
      screen.getByTestId("feed.licenseSheet.terms"),
    );
  });

  // The terms' two rows are the registered keyed `axis`.
  it("license_rows_are_the_registered_axes", async () => {
    server.use(...rankedFeed([post("p1")]));
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await openMenu();
    fireEvent.click(screen.getByTestId("feed.menuSheet.license"));
    for (const [key, label, value] of [
      ["credit", "Credit", "Not required"],
      ["public-record-of-use", "Public record of use", "Not logged"],
    ]) {
      const axis = screen.getByTestId(byNode("feed.licenseSheet.terms.axis", key));
      expect(axis).toContainElement(
        screen.getByTestId(byNode("feed.licenseSheet.terms.axis.label", key)),
      );
      expect(screen.getByTestId(byNode("feed.licenseSheet.terms.axis.label", key))).toHaveTextContent(
        label,
      );
      expect(screen.getByTestId(byNode("feed.licenseSheet.terms.axis.value", key))).toHaveTextContent(
        value,
      );
    }
  });

  // FeedPostMenu.md:23
  it("report_closes_the_menu_and_raises_the_confirm_over_the_feed_sending_nothing", async () => {
    const report = reportHandler(sent);
    server.use(...rankedFeed([post("p1")]), report.handler);
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const sheet = await openReport();
    expect(sheet.open).toBe(true);
    expect(sheet).toHaveAccessibleName("Report this post?");
    expect(sheet).toHaveTextContent("Report this post?");
    // The title, then the answers (seam 314: no body line).
    expect(screen.queryByTestId("feed.reportSheet.body")).toBeNull();
    await waitFor(() =>
      expect((screen.getByTestId("feed-menu-sheet") as HTMLDialogElement).open).toBe(false),
    );
    expect(report.targets).toEqual([]);
  });

  // ReportConfirm.md:17
  it("report_cancel_sends_nothing", async () => {
    const report = reportHandler(sent);
    server.use(...rankedFeed([post("p1")]), report.handler);
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const sheet = await openReport();
    fireEvent.click(screen.getByTestId("feed.reportSheet.cancel"));
    await waitFor(() => expect(sheet.open).toBe(false));
    expect(report.targets).toEqual([]);
    expect(snackbar()).not.toBeInTheDocument();
  });

  // ReportConfirm.md:11 — the commit sends the mail (ruling 75).
  it("report_confirm_sends_the_mail_and_snackbars_reported", async () => {
    const report = reportHandler(sent);
    server.use(...rankedFeed([post("p1")]), report.handler);
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const sheet = await openReport();
    fireEvent.click(screen.getByTestId("feed.reportSheet.report"));
    expect(await screen.findByTestId("feed.snackbar.message")).toHaveTextContent("Reported.");
    expect(report.targets).toEqual(["p1"]);
    await waitFor(() => expect(sheet.open).toBe(false));
  });

  // FeedReportConfirm.md:11 — no answer: the line in the sheet above the pair,
  // the commit reading Retry, never the snackbar.
  it("a_report_with_no_answer_keeps_the_sheet_with_its_line_and_retry", async () => {
    const report = reportHandler("no-answer");
    server.use(...rankedFeed([post("p1")]), report.handler);
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const sheet = await openReport();
    fireEvent.click(screen.getByTestId("feed.reportSheet.report"));
    expect(await within(sheet).findByRole("alert")).toHaveTextContent(/^That didn't send\. Try again\.$/);
    expect(screen.getByTestId("feed.reportSheet.report")).toHaveTextContent(/^Retry$/);
    expect(sheet.open).toBe(true);
    expect(screen.queryByTestId("feed.snackbar.message")).toBeNull();
    // The line stands above the pair, inside the sheet.
    const line = within(sheet).getByRole("alert");
    expect(line.compareDocumentPosition(screen.getByTestId("feed.reportSheet.cancel")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // FeedReportConfirm.md:13 — refused or the thing gone.
  it("a_refused_report_keeps_the_sheet_with_the_not_through_line_and_retry_never_reported", async () => {
    const report = reportHandler("not-found");
    server.use(...rankedFeed([post("p1")]), report.handler);
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const sheet = await openReport();
    fireEvent.click(screen.getByTestId("feed.reportSheet.report"));
    expect(await within(sheet).findByRole("alert")).toHaveTextContent(/^That didn't go through\. Try again\.$/);
    expect(screen.getByTestId("feed.reportSheet.report")).toHaveTextContent(/^Retry$/);
    expect(sheet.open).toBe(true);
    expect(screen.queryByTestId("feed.snackbar.message")).toBeNull();
  });

  // FeedReportConfirm.md:15 — the day's reports spent: Report keeps its word.
  it("a_rate_limited_report_says_the_not_a_retry_line_and_keeps_report_never_retry", async () => {
    const report = reportHandler("rate-limited");
    server.use(...rankedFeed([post("p1")]), report.handler);
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const sheet = await openReport();
    fireEvent.click(screen.getByTestId("feed.reportSheet.report"));
    expect(await within(sheet).findByRole("alert")).toHaveTextContent(
      NOT_A_RETRY_LIMIT_LINE,
    );
    expect(screen.getByTestId("feed.reportSheet.report")).toHaveTextContent(/^Report$/);
    expect(within(sheet).queryByText("Retry")).toBeNull();
    expect(sheet.open).toBe(true);
    expect(screen.queryByTestId("feed.snackbar.message")).toBeNull();
  });

  it("retry_sends_again_and_a_report_that_goes_out_closes_onto_reported", async () => {
    let calls = 0;
    server.use(
      ...rankedFeed([post("p1")]),
      gqlLink.mutation("SendReport", () => {
        calls += 1;
        if (calls === 1) return HttpResponse.error();
        return HttpResponse.json({
          data: { sendReport: { __typename: "SendReportPayload", reportedAt: "2026-10-13T12:00:00Z", userErrors: [] } },
        });
      }),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const sheet = await openReport();
    fireEvent.click(screen.getByTestId("feed.reportSheet.report"));
    await within(sheet).findByRole("alert");
    fireEvent.click(screen.getByTestId("feed.reportSheet.report"));
    expect(await screen.findByTestId("feed.snackbar.message")).toHaveTextContent("Reported.");
    await waitFor(() => expect(sheet.open).toBe(false));
    expect(calls).toBe(2);
  });

  it("a_report_sheet_raised_again_after_a_failure_asks_afresh", async () => {
    const report = reportHandler("no-answer");
    server.use(...rankedFeed([post("p1")]), report.handler);
    renderWithProviders(<FeedView />, { store: signedInStore() });
    let sheet = await openReport();
    fireEvent.click(screen.getByTestId("feed.reportSheet.report"));
    await within(sheet).findByRole("alert");
    fireEvent.click(screen.getByTestId("feed.reportSheet.cancel"));
    await waitFor(() => expect(sheet.open).toBe(false));
    sheet = await openReport();
    expect(within(sheet).queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("feed.reportSheet.report")).toHaveTextContent(/^Report$/);
  });

  // ReportConfirm.md:21
  it("a_guest_report_asks_to_join_and_never_raises_the_confirm", async () => {
    const report = reportHandler(sent);
    server.use(
      ...rankedFeed([post("p1")]),
      report.handler,
      // A guest reads the genesis vantage's feed.
      gqlLink.query("BorrowedView", () =>
        HttpResponse.json({
          data: {
            borrowedView: {
              __typename: "User",
              id: "genesis-id",
              handle: "genesis_mod",
              displayName: { __typename: "ModeratedText", value: "Genesis Moderator" },
              avatar: null,
            },
          },
        }),
      ),
    );
    renderWithProviders(<FeedView />);
    await openMenu();
    fireEvent.click(screen.getByTestId("feed.menuSheet.report"));
    expect(await screen.findByTestId("join-prompt")).toBeInTheDocument();
    expect((screen.getByTestId("feed.reportSheet") as HTMLDialogElement).open).toBe(false);
    expect(report.targets).toEqual([]);
  });

  // FeedPostMenu.md:25
  it("the_scrim_closes_the_menu_and_nothing_changes", async () => {
    const report = reportHandler(sent);
    server.use(...rankedFeed([post("p1")]), report.handler);
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const sheet = await openMenu();
    // A press on the dialog itself is a press on its backdrop.
    fireEvent.click(sheet);
    await waitFor(() => expect(sheet.open).toBe(false));
    expect(push).not.toHaveBeenCalled();
    expect(report.targets).toEqual([]);
    expect(snackbar()).not.toBeInTheDocument();
  });

  // RM-G9's build word (the own menu off the detail is undrawn): Remove from
  // a feed card raises the same think-twice dialog over the feed, and a taken
  // removal leaves the card standing as its mark in place — RemoveConfirm.md:11,
  // "NEVER the post leaves without a mark".
  it("the_authors_remove_leaves_the_card_standing_as_its_mark_in_place", async () => {
    const at = new Date(Date.now() - 60_000).toISOString();
    const removals: string[] = [];
    server.use(
      ...rankedFeed([post("p1", "acct-1"), post("p2")]),
      gqlLink.mutation("RemoveContent", ({ variables }) => {
        removals.push(variables.record as string);
        return HttpResponse.json({
          data: {
            removeContent: { __typename: "RemoveContentPayload", records: [], userErrors: [] },
          },
        });
      }),
      gqlLink.query("PostRemoval", ({ variables }) =>
        HttpResponse.json({
          data: {
            post: { __typename: "Post", id: variables.id, removal: { __typename: "Removal", at, by: "AUTHOR" } },
          },
        }),
      ),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await openMenu();
    fireEvent.click(screen.getByTestId("feed.menuSheet.remove"));
    fireEvent.click(await screen.findByTestId("feed.dialog.remove"));
    const mark = await screen.findByTestId(byNode("feed.card.removalMark", "p1"));
    expect(mark).toHaveTextContent("Removed by its author");
    expect(screen.getByTestId(byNode("feed.card.removalMark.when", "p1"))).toHaveTextContent("1m");
    expect(removals).toEqual(["rec-genesis"]);
    // In place: the card stands where it stood, its neighbour untouched.
    const cards = screen.getAllByTestId(byNode("feed.card"));
    expect(cards[0]).toHaveAttribute("data-testid-key", "p1");
    expect(screen.getByTestId(byNode("feed.card", "p2"))).toHaveTextContent("body of p2");
    // FeedRemoved.md:9 — the removed card keeps its ⋮, your own post's menu
    // less Edit, Mark as sensitive and Remove (FeedRemovedMenuOwn.md:5).
    fireEvent.click(screen.getByTestId(byNode("feed.card.menu", "p1")));
    const sheet = screen.getAllByTestId("feed.menuSheet").find((d) => (d as HTMLDialogElement).open);
    expect(
      within(sheet!)
        .getAllByRole("button")
        .map((row) => row.textContent),
    ).toEqual(["Save", "Cite in a new post", "Cited by", "Opinions on this", "License terms"]);
  });

  // FeedRemoveConfirm.md:13 — WHEN the removal does not go through ->
  // feed.dialog stays up with its pair AND the line That didn't send. Try
  // again. stands above it AND feed.dialog.remove reads Retry AND the post is
  // not removed. Offline is the same state: no answer reached the device.
  it("a_removal_with_no_answer_keeps_the_feed_dialog_with_the_line_and_retry", async () => {
    let calls = 0;
    server.use(
      ...rankedFeed([post("p1", "acct-1"), post("p2")]),
      gqlLink.mutation("RemoveContent", () => {
        calls += 1;
        return HttpResponse.error();
      }),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await openMenu();
    fireEvent.click(screen.getByTestId("feed.menuSheet.remove"));
    const dialog = (await screen.findByTestId("feed.dialog")) as HTMLDialogElement;
    fireEvent.click(screen.getByTestId("feed.dialog.remove"));
    const line = await screen.findByTestId("feed.dialog.line");
    expect(line).toHaveTextContent("That didn't send. Try again.");
    expect(
      line.compareDocumentPosition(screen.getByTestId("feed.dialog.remove")) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByTestId("feed.dialog.remove")).toHaveTextContent("Retry");
    expect(screen.getByTestId("feed.dialog.keep")).toHaveTextContent("Keep it");
    expect(dialog.open).toBe(true);
    expect(screen.queryByTestId(byNode("feed.card.removalMark", "p1"))).not.toBeInTheDocument();
    expect(screen.getByTestId(byNode("feed.card", "p1"))).toHaveTextContent("body of p1");
    // Retry asks the same removal again.
    fireEvent.click(screen.getByTestId("feed.dialog.remove"));
    await waitFor(() => expect(calls).toBe(2));
  });

  // THE CLOSED ROAD, FeedRemoveConfirm.md:21-29 (round 37; round 74's
  // `closedFailed`). The removal answers only when the test lets it.
  describe("the removal closed on", () => {
    let release: (answer: "lost" | "taken") => void = () => {};
    let calls = 0;
    const at = () => new Date(Date.now() - 60_000).toISOString();

    function gatedRemoval() {
      return [
        gqlLink.mutation("RemoveContent", async () => {
          calls += 1;
          const answer = await new Promise<"lost" | "taken">((resolve) => {
            release = resolve;
          });
          return answer === "lost"
            ? HttpResponse.error()
            : HttpResponse.json({
                data: { removeContent: { __typename: "RemoveContentPayload", records: [], userErrors: [] } },
              });
        }),
        gqlLink.query("PostRemoval", ({ variables }) =>
          HttpResponse.json({
            data: {
              post: { __typename: "Post", id: variables.id, removal: { __typename: "Removal", at: at(), by: "AUTHOR" } },
            },
          }),
        ),
      ];
    }

    beforeEach(() => {
      calls = 0;
    });

    async function openAndAsk() {
      server.use(...rankedFeed([post("p1", "acct-1"), post("p2")]), ...gatedRemoval());
      renderWithProviders(<FeedView />, { store: signedInStore() });
      await openMenu();
      fireEvent.click(screen.getByTestId("feed.menuSheet.remove"));
      return (await screen.findByTestId("feed.dialog")) as HTMLDialogElement;
    }

    async function pressRemove() {
      const dialog = await openAndAsk();
      fireEvent.click(screen.getByTestId("feed.dialog.remove"));
      await waitFor(() => expect(calls).toBe(1));
      return dialog;
    }

    const line = () => screen.queryByTestId("feed-post-p1-removal-line");

    // :21 WHEN press Remove -> Keep it reads Close in its place from the
    // press itself, filled and live AND NEVER Close dims
    it("reads_close_in_keep_its_place_from_the_press_filled_and_live", async () => {
      await openAndAsk();
      const atRest = screen.getByTestId("feed.dialog.keep").className;
      fireEvent.click(screen.getByTestId("feed.dialog.remove"));
      const close = screen.getByTestId("feed.dialog.keep");
      try {
        expect(close).toHaveTextContent("Close");
        expect(close.className).toContain("bg-primary");
        // Live and never dimmed: it wears exactly what Keep it wore.
        expect(close.className).toBe(atRest);
        expect(close).not.toHaveAttribute("aria-disabled");
        expect(close).not.toBeDisabled();
      } finally {
        await waitFor(() => expect(calls).toBe(1));
        release("taken");
      }
    });

    // :23 WHEN tap Close GIVEN Remove was pressed and has not answered ->
    // the dialog closes AND the removal goes on AND the card's row, under its
    // words, reads Removing… AND NEVER the removal is cancelled; :25 taken ->
    // the line goes AND the card stands as its mark.
    it("closing_mid_removal_leaves_removing_under_the_card_then_its_mark", async () => {
      await pressRemove();
      fireEvent.click(screen.getByTestId("feed.dialog.keep"));
      await waitFor(() => expect(screen.queryByTestId("feed.dialog")).not.toBeInTheDocument());
      expect(line()).toHaveTextContent("Removing…");
      expect(line()).toHaveAttribute("role", "status");
      expect(line()!.className).toContain("text-on-surface-variant");
      // :29 in the card's row-line slot, inside the card under its action
      // row, never inside the row.
      const card = screen.getByTestId(byNode("feed.card", "p1"));
      const row = screen.getByTestId(byNode("feed.card.actionRow", "p1"));
      expect(card).toContainElement(line());
      expect(row).not.toContainElement(line());
      expect(row.compareDocumentPosition(line()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      release("taken");
      expect(await screen.findByTestId(byNode("feed.card.removalMark", "p1"))).toHaveTextContent(
        "Removed by its author",
      );
      await waitFor(() => expect(line()).not.toBeInTheDocument());
      expect(calls).toBe(1);
    });

    // :27 WHEN the removal does not go through GIVEN the dialog was closed ->
    // the card stands as it was AND the line reads That didn't go through.
    // followed by Retry AND NEVER the snackbar carries it AND NEVER a
    // DidntSign row; :29 Retry asks the same removal again, Removing… once
    // 200ms pass.
    it("a_removal_failing_after_close_reads_didnt_go_through_with_retry_under_the_card", async () => {
      await pressRemove();
      // Escape is a way out too (the dialog's `cancel`).
      fireEvent(screen.getByTestId("feed.dialog"), new Event("cancel", { cancelable: true }));
      await waitFor(() => expect(screen.queryByTestId("feed.dialog")).not.toBeInTheDocument());
      release("lost");
      await waitFor(() => expect(line()).toHaveTextContent("That didn't go through."));
      expect(line()).toHaveAttribute("role", "alert");
      expect(line()).not.toHaveTextContent("Try again");
      expect(within(line()!).getByText("That didn't go through.").className).toContain("text-error");
      expect(screen.getByTestId(byNode("feed.card", "p1"))).toHaveTextContent("body of p1");
      expect(screen.queryByTestId(byNode("feed.card.removalMark", "p1"))).not.toBeInTheDocument();
      expect(screen.queryByTestId("feed.dialog")).not.toBeInTheDocument();
      expect(snackbar()).not.toBeInTheDocument();
      expect(screen.queryByText("That didn't sign.")).not.toBeInTheDocument();

      fireEvent.click(screen.getByTestId("feed-post-p1-removal-line-retry"));
      await waitFor(() => expect(calls).toBe(2));
      // Not before 200ms…
      expect(line()).not.toBeInTheDocument();
      // …then Removing…, on the card's row.
      await waitFor(() => expect(line()).toHaveTextContent("Removing…"), { timeout: 600 });
      release("taken");
      expect(await screen.findByTestId(byNode("feed.card.removalMark", "p1"))).toBeInTheDocument();
      await waitFor(() => expect(line()).not.toBeInTheDocument());
    });

    // :23 the scrim is a way out while the removal is out, as Close is.
    it("the_scrim_closes_the_dialog_while_the_removal_goes_on", async () => {
      const dialog = await pressRemove();
      fireEvent.click(dialog);
      await waitFor(() => expect(screen.queryByTestId("feed.dialog")).not.toBeInTheDocument());
      expect(line()).toHaveTextContent("Removing…");
      release("taken");
      expect(await screen.findByTestId(byNode("feed.card.removalMark", "p1"))).toBeInTheDocument();
    });
  });
});
