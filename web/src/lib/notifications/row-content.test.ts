// What a notification row says and where it lands (Notifications.md:5-71;
// packet notifications-list §6.2-§6.3, §12.2).

import { describe, expect, it } from "vitest";

import type { Notification } from "@/lib/api/notifications-api";
import { backFor } from "@/lib/ui/back-origin";
import { bellRootOf, notificationRow, ROOTS } from "./row-content";

const moderated = (value: string | null, status: "NORMAL" | "REDACTED" | "SENSITIVE" = "NORMAL") => ({
  value,
  status,
});

function post(id: string, title: string | null, content = "Some words", attachments: { mimeType: string }[] = []) {
  return {
    __typename: "Post" as const,
    id,
    title: moderated(title),
    description: moderated(null),
    content: moderated(content),
    attachments,
    moderationStatus: "NORMAL" as const,
    sensitiveReason: null,
    author: { id: "u1", handle: "ada", displayName: { status: "NORMAL" } },
  };
}

function comment(id: string, words: string, onPost = post("p1", "Salt maps of the coast road")) {
  return {
    __typename: "Comment" as const,
    id,
    content: moderated(words),
    attachments: [],
    moderationStatus: "NORMAL" as const,
    sensitiveReason: null,
    removal: null as { at: string; by: "AUTHOR" | "ACCOUNT" | "PLATFORM" | "MODERATION" } | null,
    author: { id: "u2", handle: "tobias", displayName: { value: "Tobias Lindqvist", status: "NORMAL" } },
    post: onPost,
  };
}

function row(kind: Notification["kind"], extra: Partial<Notification> = {}): Notification {
  return {
    id: "n1",
    kind,
    createdAt: "2026-10-14T10:00:00Z",
    readAt: null,
    actor: { id: "a1", handle: "ada", displayName: moderated("Ada Okonkwo"), avatar: null },
    subject: null,
    context: null,
    record: null,
    application: null,
    ...extra,
  } as Notification;
}

describe("notificationRow", () => {
  it("each_kind_reads_its_drawn_sentence", () => {
    const sentences: [Notification["kind"], string][] = [
      ["COMMENT", "@ada commented on your post"],
      ["REPLY", "@ada replied to your comment"],
      ["PROFILE_OPINION", "@ada gave an opinion on you"],
      ["MENTION", "@ada mentioned you"],
      ["CITATION", "@ada cited your post"],
      ["APPLICATION_APPROVABLE", "@ada is ready for your approval"],
      ["INVITE_LANDED", "@ada landed through your vouch"],
      ["APPLICATION_APPROVED", "@ada approved your application"],
      ["APPLICATION_REJECTED", "@ada closed your application"],
      ["PROFILE_OPINION_WITHDRAWN", "@ada walked back their opinion on you"],
    ];
    for (const [kind, sentence] of sentences) {
      expect(notificationRow(row(kind)).title, kind).toBe(sentence);
    }
  });

  // NT-G3(b), the packet's recommendation: the reply sentence's pattern.
  it("a_citation_of_a_comment_reads_cited_your_comment", () => {
    const cited = row("CITATION", { context: { __typename: "Comment", id: "c9" } } as Partial<Notification>);
    expect(notificationRow(cited).title).toBe("@ada cited your comment");
  });

  it("comment_and_reply_rows_carry_the_words_that_arrived", () => {
    const words = "The third headland light is real —\nI have a print.";
    for (const kind of ["COMMENT", "REPLY"] as const) {
      const got = notificationRow(row(kind, { subject: comment("c1", words) } as Partial<Notification>));
      expect(got.second).toBe("The third headland light is real — I have a print.");
    }
    // NT-G3(c): a wordless comment carries no second line.
    expect(notificationRow(row("COMMENT", { subject: comment("c1", "") } as Partial<Notification>)).second).toBe(
      undefined,
    );
  });

  it("mention_and_citation_rows_read_in_the_carrying_title", () => {
    const titled = row("MENTION", { subject: post("p2", "Salt maps of the coast road") } as Partial<Notification>);
    expect(notificationRow(titled).second).toBe("in Salt maps of the coast road");
    // An untitled post is named by its first line (B11).
    const untitled = row("CITATION", {
      subject: post("p3", null, "Sunday at the tide market\nmore words"),
    } as Partial<Notification>);
    expect(notificationRow(untitled).second).toBe("in Sunday at the tide market");
  });

  // Notifications.md:25 (the board's `piece` = `comment`): a standing comment
  // that carries it reads the comment's own first words, never `in` and never
  // its thread's title.
  it.each(["MENTION", "CITATION"] as const)("a %s carried by a standing comment reads its first words", (kind) => {
    const words = "The glovebox is the whole trick.\nMine lives in the door pocket.";
    const got = notificationRow(row(kind, { subject: comment("c2", words) } as Partial<Notification>));
    expect(got.second).toBe("The glovebox is the whole trick. Mine lives in the door pocket.");
    expect(got.second).not.toContain("Salt maps");
    // Notifications.md:55: the thread opens landed on that comment.
    expect(got.href).toBe("/posts/p1?comment=c2&from=notifications");
  });

  // The comment row's own reading of a comment's words (NT-G3(c), (d)).
  it("a comment carrying a mention reads a sensitive comment's reason and a wordless one nothing", () => {
    const sensitive = { ...comment("c2", "hey @me"), moderationStatus: "SENSITIVE" as const, sensitiveReason: "Spoilers" };
    expect(notificationRow(row("MENTION", { subject: sensitive } as Partial<Notification>)).second).toBe("Spoilers");
    expect(notificationRow(row("CITATION", { subject: comment("c2", "") } as Partial<Notification>)).second).toBe(
      undefined,
    );
  });

  // The board's `piece` = `cited-comment`: the sentence turns, the second
  // line stays the citing piece's.
  it("a citation of the reader's comment carried by a post reads cited your comment in its title", () => {
    const got = notificationRow(
      row("CITATION", {
        subject: post("p4", null, "Sunday at the tide market"),
        context: { __typename: "Comment", id: "c9" },
      } as Partial<Notification>),
    );
    expect(got.title).toBe("@ada cited your comment");
    expect(got.second).toBe("in Sunday at the tide market");
  });

  it("the_opinion_row_wears_the_face_with_no_digits_and_no_second_line", () => {
    const opinion = notificationRow(
      row("PROFILE_OPINION", {
        actor: {
          id: "a1",
          handle: "sol",
          displayName: moderated("Sol"),
          avatar: { url: "https://media/sol.jpg", status: "NORMAL" },
        },
        record: { id: "act:x", pDirected: 0.4, pInterest: 0.5, severed: false },
      } as Partial<Notification>),
    );
    expect(opinion.disc).toMatchObject({ kind: "face", pDirected: 0.4, pInterest: 0.5 });
    expect(opinion.second).toBe(undefined);
    expect(opinion.title).not.toMatch(/\d/);
  });

  // THE ROW SAYS WHICH (0, 0) IT DRAWS (seam 243, design.md §8.4): the
  // record's own `severed`, never the pair, picks the word.
  it("the_opinion_row_speaks_a_walked_back_record_as_walked_back_and_an_empty_sign_as_says_nothing", () => {
    const at = (severed: boolean | null) =>
      notificationRow(
        row("PROFILE_OPINION", {
          record: { id: "act:z", pDirected: 0, pInterest: 0, severed },
        } as Partial<Notification>),
      ).disc;
    expect(at(true)).toEqual({ kind: "face", pDirected: 0, pInterest: 0, severed: true });
    expect(at(false)).toEqual({ kind: "face", pDirected: 0, pInterest: 0, severed: false });
  });

  // Notifications.md:35: 🤷 where a picture would go, no digits, no second
  // line — even for an actor with a picture, and whatever pair the record says.
  it("the_withdrawal_row_wears_the_walked_back_face_with_no_digits_and_no_second_line", () => {
    const withdrawn = notificationRow(
      row("PROFILE_OPINION_WITHDRAWN", {
        actor: {
          id: "a1",
          handle: "sol",
          displayName: moderated("Sol"),
          avatar: { url: "https://media/sol.jpg", status: "NORMAL" },
        },
        record: { id: "act:y", pDirected: -0.4, pInterest: -0.5 },
      } as Partial<Notification>),
    );
    expect(withdrawn.title).toBe("@sol walked back their opinion on you");
    expect(withdrawn.disc).toEqual({ kind: "walkedBack" });
    expect(withdrawn.second).toBe(undefined);
    expect(withdrawn.title).not.toMatch(/\d/);
  });

  it("the_approvable_row_wears_the_monogram_never_a_picture", () => {
    const ready = notificationRow(
      row("APPLICATION_APPROVABLE", {
        actor: {
          id: "a1",
          handle: "rafa",
          displayName: moderated("Rafa"),
          avatar: { url: "https://media/rafa.jpg", status: "NORMAL" },
        },
      } as Partial<Notification>),
    );
    expect(ready.disc).toEqual({ kind: "monogram", name: "rafa" });
  });

  it("other_rows_wear_the_actors_picture_else_their_monogram", () => {
    const pictured = notificationRow(
      row("APPLICATION_APPROVED", {
        actor: {
          id: "a1",
          handle: "mira",
          displayName: moderated("Mira Voss"),
          avatar: { url: "https://media/mira.jpg", status: "NORMAL" },
        },
      } as Partial<Notification>),
    );
    expect(pictured.disc).toEqual({ kind: "picture", src: "https://media/mira.jpg", name: "Mira Voss" });
    expect(notificationRow(row("INVITE_LANDED")).disc).toEqual({ kind: "monogram", name: "Ada Okonkwo" });
  });

  // Design digest items 18 and 56a: the prose reads a deleted account, the
  // disc is the reserved one.
  it("a_deleted_actor_reads_a_deleted_account_with_the_reserved_disc", () => {
    const gone = notificationRow(
      row("COMMENT", {
        actor: { id: "a1", handle: "", displayName: moderated(null, "REDACTED"), avatar: null },
      } as Partial<Notification>),
    );
    expect(gone.title).toBe("A deleted account commented on your post");
    expect(gone.disc).toEqual({ kind: "redacted" });
    expect(gone.deleted).toBe(true);
  });

  // A removed post as the wire serves it: every payload field REDACTED,
  // whoever removed it (an author's `removeContent`, an account deletion's
  // sweep, a passed moderation verdict — the tombstone redacts alike); a
  // moderated one may also carry its verdict's status.
  function removedPost(moderationStatus: string, author: unknown) {
    return {
      ...post("p2", "Salt maps of the coast road"),
      title: moderated(null, "REDACTED"),
      description: moderated(null, "REDACTED"),
      content: moderated(null, "REDACTED"),
      moderationStatus,
      author,
    };
  }
  const mira = { id: "u3", handle: "mira", displayName: { status: "NORMAL" } };
  const goneAuthor = { id: "u4", handle: "mira", displayName: { status: "REDACTED" } };
  const removers = [
    ["its author", "NORMAL"],
    ["the account's deletion", "NORMAL"],
    ["moderation", "ILLEGAL"],
  ] as const;
  const cases: [Notification["kind"], string, string][] = removers.flatMap(([by, status]) =>
    (["MENTION", "CITATION"] as const).map((kind): [Notification["kind"], string, string] => [kind, by, status]),
  );

  // Notifications.md:31: `in @mira's removed post`, never the title; a
  // pointer names no remover, so every remover reads the same.
  it.each(cases)(
    "a %s carried by a post removed by %s reads in @mira's removed post",
    (kind, _by, status) => {
      const got = notificationRow(row(kind, { subject: removedPost(status, mira) } as Partial<Notification>));
      expect(got.second).toBe("in @mira's removed post");
      expect(got.second).not.toContain("Salt maps");
      expect(got.second).not.toContain("Removed by its author");
    },
  );

  // Notifications.md:15: the piece went with its deleted account.
  it.each(cases)(
    "a %s carried by a deleted account's post removed by %s reads in a deleted account's removed post",
    (kind, _by, status) => {
      const got = notificationRow(row(kind, { subject: removedPost(status, goneAuthor) } as Partial<Notification>));
      expect(got.second).toBe("in a deleted account's removed post");
      expect(got.second).not.toContain("@mira");
    },
  );

  // No law names a pointer without an author: the removal's words stand.
  it("a removed post whose author does not resolve keeps the removal's words", () => {
    const got = notificationRow(row("CITATION", { subject: removedPost("NORMAL", null) } as Partial<Notification>));
    expect(got.second).toBe("Removed by its author");
  });

  // A removed comment as the wire serves it: its words REDACTED and its mark
  // naming who removed it.
  type Agent = "AUTHOR" | "ACCOUNT" | "PLATFORM" | "MODERATION";
  function removedComment(by: Agent, author: unknown = comment("c3", "x").author) {
    return {
      ...comment("c3", "x"),
      content: moderated(null, "REDACTED"),
      removal: { at: "2026-10-14T11:00:00Z", by },
      author,
    };
  }

  // Notifications.md:21 (the board's `piece` = `answers-removed`): the
  // comment's and the reply's row read the mark's first line by who removed
  // it; an account's sweep reads as its author's (api-spec.md "Removal").
  it.each([
    ["COMMENT", "AUTHOR", "Removed by its author"],
    ["COMMENT", "ACCOUNT", "Removed by its author"],
    ["COMMENT", "PLATFORM", "Removed under the platform's rules"],
    ["COMMENT", "MODERATION", "Removed under the platform's rules"],
    ["REPLY", "AUTHOR", "Removed by its author"],
    ["REPLY", "ACCOUNT", "Removed by its author"],
    ["REPLY", "PLATFORM", "Removed under the platform's rules"],
    ["REPLY", "MODERATION", "Removed under the platform's rules"],
  ] as const)("a %s row whose comment %s removed reads %s", (kind, by, line) => {
    const got = notificationRow(row(kind, { subject: removedComment(by) } as Partial<Notification>));
    expect(got.second).toBe(line);
  });

  // Notifications.md:29 (the board's `piece` = `comment-removed`): the
  // pointer names the comment's author, never its words, whoever removed it.
  it.each(["AUTHOR", "ACCOUNT", "PLATFORM", "MODERATION"] as const)(
    "a mention or citation carried by a comment %s removed reads in @tobias's removed comment",
    (by) => {
      for (const kind of ["MENTION", "CITATION"] as const) {
        const got = notificationRow(row(kind, { subject: removedComment(by) } as Partial<Notification>));
        expect(got.second, kind).toBe("in @tobias's removed comment");
      }
    },
  );

  it("a mention carried by a deleted account's removed comment reads in a deleted account's removed comment", () => {
    const gone = { id: "u2", handle: "tobias", displayName: { value: null, status: "REDACTED" } };
    for (const kind of ["MENTION", "CITATION"] as const) {
      const got = notificationRow(row(kind, { subject: removedComment("ACCOUNT", gone) } as Partial<Notification>));
      expect(got.second, kind).toBe("in a deleted account's removed comment");
      expect(got.second).not.toContain("@tobias");
    }
  });

  // No law names a pointer without an author: the removal's words stand.
  it("a removed comment whose author does not resolve keeps the removal's words", () => {
    const got = notificationRow(row("MENTION", { subject: removedComment("AUTHOR", null) } as Partial<Notification>));
    expect(got.second).toBe("Removed by its author");
  });

  it("a_comment_row_lands_on_its_comment_in_the_thread", () => {
    const landed = notificationRow(row("REPLY", { subject: comment("c7", "words") } as Partial<Notification>));
    expect(landed.href).toBe("/posts/p1?comment=c7&from=notifications");
  });

  it("content_and_profile_rows_land_with_back_to_notifications", () => {
    const cases: [Notification, string][] = [
      [row("MENTION", { subject: post("p2", "A") } as Partial<Notification>), "/posts/p2?from=notifications"],
      [row("CITATION", { subject: post("p3", "B") } as Partial<Notification>), "/posts/p3?from=notifications"],
      [row("PROFILE_OPINION"), "/u/ada?from=notifications"],
      // Notifications.md:59: the profile of the person who walked it back.
      [row("PROFILE_OPINION_WITHDRAWN"), "/u/ada?from=notifications"],
      [row("INVITE_LANDED"), "/u/ada?from=notifications"],
      [row("APPLICATION_APPROVED"), "/u/ada?from=notifications"],
    ];
    for (const [given, href] of cases) {
      expect(notificationRow(given).href, given.kind).toBe(href);
      expect(backFor(new URL(href, "https://x").searchParams.get("from")).label).toBe("Back to Notifications");
    }
  });

  it("the_approvable_row_opens_invites_as_it_now_stands_with_no_notice", () => {
    expect(notificationRow(row("APPLICATION_APPROVABLE")).href).toBe("/invites?from=notifications");
  });

  // NT-G4, the packet's recommendation (a): the reader's own feed as it stands.
  it("the_closed_row_opens_the_applicants_own_feed", () => {
    expect(notificationRow(row("APPLICATION_REJECTED")).href).toBe("/feed");
  });

  it("back_returns_to_the_bell_s_root_with_its_label", () => {
    expect(ROOTS[bellRootOf("feed")]).toEqual({ href: "/feed", backLabel: "Back to feed" });
    expect(ROOTS[bellRootOf("explore")].backLabel).toBe("Back to Explore");
    expect(ROOTS[bellRootOf("wallet")].backLabel).toBe("Back to Wallet");
    expect(ROOTS[bellRootOf("profile")]).toEqual({ href: "/profile", backLabel: "Back to your profile" });
    expect(bellRootOf(null)).toBe("feed");
    expect(bellRootOf("elsewhere")).toBe("feed");
  });
});
