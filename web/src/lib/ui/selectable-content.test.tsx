// ONLY CONTENT IS SELECTABLE (design → impl seam 631, jakob 2026-12-09).
//
// The root of the app takes selection (and so a caret) from everything, and
// content opts back in through the one utility `cg-selectable`. jsdom has no
// selection layout, so these tests pin the two halves that decide it — the
// root rule in globals.css and the utility on each kind of content — and the
// lane's engine proof (headless Chromium) checks what a browser makes of them.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PostView } from "@/lib/api/content-api";
import { renderWithProviders } from "@/test/providers";
import { AboutView } from "@/app/about/about-view";
import { AddressCard } from "@/lib/ui2/address-card";
import { ContentRow } from "@/lib/ui2/content-row";
import { HelpDialog } from "@/lib/ui2/help-dialog";
import { QuotedRow } from "@/lib/ui2/quoted-row";
import { BodyVeil } from "@/lib/ui2/media/body-veil";
import { PageHeader } from "./page-header";
import { PostCard } from "./post-card";
import { ProfileHeader } from "./profile-header";
import { RecoveryCode } from "./recovery-code";
import { LicenseTerms } from "./license-fields";
import { PressAndHoldLine } from "./stance-pad-help";
import { LicenseSheet } from "@/lib/ui2/license-sheet";
import { PUBLIC_DOMAIN } from "@/lib/license";
import type { TraceRecord } from "@/lib/score/trace-model";
import { RecordRow } from "@/app/trace/[id]/trace-parts";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const SELECTABLE = "cg-selectable";

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

/** One rule's body, whitespace folded, by its selector as written. */
function ruleBody(selector: string): string {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no rule for ${selector}`);
  const open = css.indexOf("{", at);
  return css.slice(open + 1, css.indexOf("}", open)).replace(/\s+/g, " ").trim();
}

describe("the root default", () => {
  it("takes selection from the whole app at the root and every dialog, in the base layer", () => {
    const base = css.slice(css.indexOf("@layer base {"), css.indexOf("@utility cg-selectable"));
    // The dialog is named because Chromium's top layer computes `text` on a
    // modal dialog instead of inheriting the root's `none` (lane w-select's
    // engine proof).
    expect(base).toMatch(/\n {2}html,\s*dialog \{\s*user-select: none;\s*\}/);
  });

  it("gives every text field and editable region its selection back", () => {
    const fields = css.slice(css.indexOf("@layer base {"), css.indexOf("@utility cg-selectable"));
    expect(fields).toMatch(/input:not\([^)]*\[type="checkbox"\][^)]*\),\s*textarea,\s*\[contenteditable\]:not\(\[contenteditable="false"\]\) \{\s*user-select: text;/);
  });

  it("names the one utility content opts in with", () => {
    expect(ruleBody("@utility cg-selectable")).toBe("user-select: text;");
  });
});

function post(over: Record<string, unknown> = {}): PostView {
  return {
    __typename: "Post",
    id: "p1",
    title: { __typename: "ModeratedText", value: "The title", status: "NORMAL" },
    description: { __typename: "ModeratedText", value: "The description", status: "NORMAL" },
    content: { __typename: "ModeratedText", value: "The body", status: "NORMAL" },
    attachments: [],
    attachmentsStatus: "NORMAL",
    sensitiveSelfMark: false,
    sensitiveReason: null,
    author: {
      __typename: "User",
      id: "u1",
      handle: "alice",
      displayName: { __typename: "ModeratedText", value: "Alice" },
      avatar: null,
    },
    createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    updatedAt: "2026-08-12T10:00:00Z",
    landing: { __typename: "Landing", state: "LANDED" },
    moderationStatus: "NORMAL",
    removal: null,
    genesisRecordId: "rec-genesis",
    license: { __typename: "License", attribution: 0, provenance: 0 },
    topics: [],
    referenceCount: 0,
    comments: { __typename: "CommentConnection", totalCount: 0 },
    ...over,
  } as unknown as PostView;
}

function mountCard(variant: "summary" | "detail") {
  return renderWithProviders(
    <PostCard
      post={post()}
      variant={variant}
      href="/posts/p1"
      testId="card"
      authorTestId="card-author"
      stanceTestId="card-stance"
      comments={0}
      onLinkCopied={() => {}}
    />,
  );
}

describe("a post", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("is content on its own page: the title and the body", () => {
    mountCard("detail");
    expect(screen.getByTestId("card-title").className).toContain(SELECTABLE);
    expect(screen.getByTestId("card-body").className).toContain(SELECTABLE);
  });

  it("is chrome on a card: nothing inside the door opts in", () => {
    const { container } = mountCard("summary");
    expect(screen.getByTestId("card-title").className).not.toContain(SELECTABLE);
    expect(screen.getByTestId("card-body").className).not.toContain(SELECTABLE);
    expect(container.querySelector(`.${SELECTABLE}`)).toBeNull();
  });

  // design/readme.md:611 (round 87, jakob 2026-12-11, b2): the words under a
  // picture post's pictures are content on its own page, chrome on a card.
  it("makes the description content on its own page, and leaves it chrome on a card", () => {
    const { unmount } = mountCard("detail");
    expect(screen.getByTestId("card-description").className).toContain(SELECTABLE);
    unmount();
    mountCard("summary");
    expect(screen.getByTestId("card-description").className).not.toContain(SELECTABLE);
  });
});

describe("a veil keeps hidden words out of reach", () => {
  it("takes selection from everything under a text veil, content included", () => {
    render(
      <BodyVeil face="text" testId="veil">
        <p className={SELECTABLE}>Hidden words</p>
      </BodyVeil>,
    );
    const words = screen.getByText("Hidden words");
    // The veil's wrapper reaches every descendant (Tailwind `**:`), so the
    // content's own opt-in cannot lift a blurred body into a selection.
    expect(words.parentElement?.className).toContain("**:select-none");
  });
});

describe("a profile", () => {
  const mount = (redacted = false) =>
    render(
      <ProfileHeader handle="mira" displayName="Mira Voss" bio="Her own words" redacted={redacted}>
        <span />
      </ProfileHeader>,
    );

  it("offers its name, handle and bio as content", () => {
    mount();
    expect(screen.getByTestId("profile-display-name").className).toContain(SELECTABLE);
    expect(screen.getByTestId("profile-handle").className).toContain(SELECTABLE);
    expect(screen.getByTestId("profile-bio").className).toContain(SELECTABLE);
  });

  it("keeps a deleted account's placeholder name chrome", () => {
    mount(true);
    expect(screen.getByTestId("profile-display-name").className).not.toContain(SELECTABLE);
  });
});

describe("a page header", () => {
  it("is chrome by default, content where the title is a name", () => {
    const { rerender } = render(<PageHeader title="Settings" node={{ path: "h" }} />);
    expect(screen.getByTestId("h.title").className).not.toContain(SELECTABLE);
    rerender(<PageHeader title="#photography" node={{ path: "h" }} titleSelectable />);
    expect(screen.getByTestId("h.title").className).toContain(SELECTABLE);
  });
});

describe("a trace's quoted words", () => {
  it("are content; the face is not", () => {
    render(<QuotedRow title="The long way home — @mira" snippet="It rained" name="Mira" node={{ path: "q" }} />);
    expect(screen.getByTestId("q.title").className).toContain(SELECTABLE);
    expect(screen.getByTestId("q.snippet").className).toContain(SELECTABLE);
    expect(screen.getByTestId("q.disc").className).not.toContain(SELECTABLE);
  });
});

// design/readme.md:611 (round 87, jakob 2026-12-11, b2): the License terms
// sheet and a record's identity key are content.
describe("round 87's content", () => {
  it("is the License terms sheet's terms, and the same terms on a form stay chrome", () => {
    render(<LicenseSheet open onClose={() => {}} license={PUBLIC_DOMAIN} testId="ls" />);
    expect(screen.getByTestId("ls-terms").className).toContain(SELECTABLE);
    render(<LicenseTerms license={PUBLIC_DOMAIN} testId="form-terms" />);
    expect(screen.getByTestId("form-terms").className).not.toContain(SELECTABLE);
  });

  it("is a record's identity key on the score's records, the row's words chrome", () => {
    const record: TraceRecord = {
      id: "act:u-ada:1:opinion",
      family: "OPINION",
      act: "ORDINARY",
      author: null,
      landedAt: "2026-10-20T10:00:00Z",
      legs: [],
    };
    render(
      <RecordRow record={record} what="Opinion of @ada" when="8d" pair={{ pDirected: 0.1, pInterest: 0.1 }} node={{ path: "r" }} />,
    );
    expect(screen.getByTestId("r.key").className).toContain(SELECTABLE);
    expect(screen.getByTestId("r.what").className).not.toContain(SELECTABLE);
  });

  it("is the pad's press-and-hold help line", () => {
    const { container } = render(<PressAndHoldLine />);
    expect(container.querySelector("p")!.className).toContain(SELECTABLE);
  });
});

describe("a value a person copies by hand", () => {
  it("is content in an address card (invite link, ask link), its label chrome", () => {
    render(<AddressCard address="https://cogra.test/join/abc" label="Your invite link" copyLabel="Copy" node={{ path: "a" }} />);
    expect(screen.getByTestId("a.address").className).toContain(SELECTABLE);
    expect(screen.getByTestId("a.label").className).not.toContain(SELECTABLE);
  });

  it("is content as the recovery code", () => {
    render(<RecoveryCode code="TEST-ONLY-NOT-A-CODE" explainer="Keep it." testId="rc" onConfirmed={async () => null} />);
    expect(screen.getByTestId("rc").className).toContain(SELECTABLE);
  });
});

describe("help texts", () => {
  it("are content on About CoGra's answers; the rows that open them are not", () => {
    renderWithProviders(<AboutView />);
    const row = screen.getAllByTestId("about.topic.row")[0]!;
    fireEvent.click(row);
    expect(screen.getByTestId("about.topic.answer").className).toContain(SELECTABLE);
    expect(row.className).not.toContain(SELECTABLE);
  });

  it("are content in the dialog a ? opens; its Close is not", () => {
    render(<HelpDialog open onClose={() => {}} topic={{ title: "What is this?", paragraphs: ["One line."] }} />);
    expect(screen.getByRole("heading", { name: "What is this?" }).className).toContain(SELECTABLE);
    expect(screen.getByText("One line.").className).toContain(SELECTABLE);
    expect(screen.getByRole("button", { name: "Close" }).className).not.toContain(SELECTABLE);
  });
});

describe("a name on an inert row", () => {
  it("is content where the row says so, never on a door or a deleted account", () => {
    const { rerender } = render(
      <ContentRow title="Mira Voss" titleAside="@mira" disc={{ kind: "monogram", name: "Mira" }} testId="r" nameSelectable />,
    );
    expect(screen.getByTestId("r-title").className).toContain(SELECTABLE);
    expect(screen.getByTestId("r-aside").className).toContain(SELECTABLE);
    rerender(<ContentRow title="Mira Voss" titleAside="@mira" disc={{ kind: "monogram", name: "Mira" }} testId="r" href="/u/mira" />);
    expect(screen.getByTestId("r-title").className).not.toContain(SELECTABLE);
    rerender(<ContentRow title="" disc={{ kind: "redacted" }} testId="r" nameSelectable />);
    expect(screen.getByTestId("r-title").className).not.toContain(SELECTABLE);
  });
});
