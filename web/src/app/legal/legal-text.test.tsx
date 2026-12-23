import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { LegalPage } from "@/lib/legal/pages";
import { followed } from "@/test/mock-link";
import { LegalText } from "./legal-text";

vi.mock("next/link", () => import("@/test/mock-link"));

const onJump = vi.fn();

function Page({ body, page, search }: { body: string; page: LegalPage; search: string }) {
  const [open, setOpen] = useState(false);
  return (
    <LegalText
      body={body}
      page={page}
      node={{ path: `${page}.text` }}
      contents={{ title: "Contents", open, onToggle: () => setOpen(!open) }}
      search={search}
      onJump={onJump}
    />
  );
}

const show = (body: string, page: LegalPage = "privacy", search = "") =>
  render(<Page body={body} page={page} search={search} />).container;
/** The tags the text became, in document order, the shape's own frames left out. */
const tags = (root: HTMLElement) =>
  [...root.querySelectorAll("*")]
    .filter((element) => element.closest('[data-testid$=".contents"]') === null)
    .map((element) => element.tagName.toLowerCase())
    .filter((tag) => tag !== "div" && tag !== "section");
/** The named elements of one kind, with the place each is keyed by. */
const named = (kind: string) => screen.getAllByTestId(kind).map((e) => [e.dataset.testidKey, e.textContent]);

beforeEach(() => {
  onJump.mockClear();
  followed.length = 0;
});


describe("what a legal text's Markdown becomes", () => {
  it("headings of the second and third level, in the board's section role", () => {
    const root = show("## 1. Scope\n\nText.\n\n### 1.1 Who\n\nText.");
    expect(tags(root)).toEqual(["h2", "p", "h3", "p"]);
    const section = screen.getByRole("heading", { level: 2, name: "1. Scope" });
    expect(section).toHaveClass("text-title-medium", "text-on-surface");
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent("1.1 Who");
  });

  // The page's title is its one first-level heading.
  it("no first-level heading, and nothing below the third", () => {
    expect(tags(show("# One\n\n#### Four\n\n###### Six"))).toEqual(["h2", "h3", "h3"]);
  });

  it("paragraphs, bold, italic and a hard line break", () => {
    const root = show("First **bold** and *italic*.\n\nSecond  \nline.");
    expect(tags(root)).toEqual(["p", "strong", "em", "p", "br"]);
    expect(root.querySelector("strong")).toHaveTextContent("bold");
    expect(root.querySelector("em")).toHaveTextContent("italic");
  });

  it("bulleted and numbered lists, one inside the other", () => {
    const root = show("- one\n  - inner\n- two\n\nThen:\n\n1. first\n   1. inner first\n2. second");
    expect(tags(root)).toEqual(["ul", "li", "ul", "li", "li", "p", "ol", "li", "ol", "li", "li"]);
    expect(within(root.querySelector("ul > li")!).getByRole("list")).toHaveTextContent("inner");
  });

  it("a numbered list from its own first number", () => {
    expect(show("3. third\n4. fourth").querySelector("ol")).toHaveAttribute("start", "3");
  });

  // Privacy.md: stacked at every width (jakob 2026-12-23, M3).
  it("tables, each row a block: its first cell a bold line, every other under its column's name", () => {
    const root = show("| Data | Why | Kept |\n| :--- | --- | ---: |\n| Handle | to know you | **30 days** |\n| Mail | to write | a year |");
    expect(root.querySelector("table")).toBeNull();
    const table = screen.getByTestId("privacy.text.table");
    expect([...table.children].map((row) => row.textContent)).toEqual([
      "HandleWhyto know youKept30 days",
      "MailWhyto writeKepta year",
    ]);
    const [row] = table.children;
    expect(row!.querySelector("p > strong")).toHaveTextContent("Handle");
    expect(within(row as HTMLElement).getAllByRole("term").map((e) => e.textContent)).toEqual(["Why", "Kept"]);
    expect(row!.querySelectorAll("dd")[1]!.querySelector("strong")).toHaveTextContent("30 days");
    expect(table.innerHTML).not.toMatch(/overflow-x|grid|flex-row/);
  });

  it("a table of one line keeps that line's words", () => {
    show("| Handle | 30 days |\n| --- | --- |");
    expect(screen.getByTestId("privacy.text.table").textContent).toBe("Handle30 days");
  });

  it("a set-apart block for a quote, its own title and list inside it, no icon", () => {
    const root = show("> **What matters**\n>\n> - one\n> - two\n>\n> More.");
    const quote = screen.getByTestId("privacy.text.quote");
    expect(quote.tagName).toBe("BLOCKQUOTE");
    expect(quote).toHaveClass("bg-surface-container-highest", "rounded-medium");
    expect(tags(root)).toEqual(["blockquote", "p", "strong", "ul", "li", "li", "p"]);
    expect(quote.querySelector("svg")).toBeNull();
    // What stands inside it is not named.
    expect(quote.querySelector("[data-testid]")).toBeNull();
  });

  it("links that open outside, as the app's others do", () => {
    show("See [the authority](https://example.org/a) or <https://example.org/b>.");
    for (const link of screen.getAllByRole("link")) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
    expect(screen.getByRole("link", { name: "the authority" })).toHaveAttribute("href", "https://example.org/a");
  });

  it("a mail address that opens the reader's mail, in no new tab", () => {
    show("Write to <mail@example.org>.");
    const link = screen.getByRole("link", { name: "mail@example.org" });
    expect(link).toHaveAttribute("href", "mailto:mail@example.org");
    expect(link).not.toHaveAttribute("target");
  });
});

// Terms.md:53, Privacy.md:53, Imprint.md:43 — the reader's mail opens from an
// address in the text, marked as a link or not.
describe("a mail address written bare", () => {
  const links = () =>
    screen.queryAllByRole("link").map((link) => [link.textContent, link.getAttribute("href"), link.getAttribute("target")]);
  const mail = (address: string) => [address, `mailto:${address}`, null];

  it.each([
    ["in a sentence, its full stop left out", "Write to mail@example.org.", "mail@example.org"],
    ["in brackets", "Us (mail@example.org), always.", "mail@example.org"],
    ["alone, with a tag, dots and a hyphen", "first.last+law@mail.my-host.example", "first.last+law@mail.my-host.example"],
    ["in bold", "**mail@example.org**", "mail@example.org"],
    ["in a heading", "## Write to mail@example.org", "mail@example.org"],
    ["in a list", "- mail@example.org", "mail@example.org"],
    ["in a quote", "> mail@example.org", "mail@example.org"],
    ["behind an escaped sign", "mail\\@example.org", "mail@example.org"],
  ])("%s", (_where, body, address) => {
    const words = show(body).textContent;
    expect(links()).toEqual([mail(address)]);
    // Not a word of the text moves.
    expect(words).toContain(address);
  });

  it("keeps the words around it, and takes every address of a line", () => {
    const root = show("Ask a@example.org or b@example.org, not c.");
    expect(root).toHaveTextContent(/^Ask a@example\.org or b@example\.org, not c\.$/);
    expect(links()).toEqual([mail("a@example.org"), mail("b@example.org")]);
  });

  it("in a table, in every row and under every column's name", () => {
    show("| Who | Mail for a@example.org |\n| --- | --- |\n| b@example.org | c@example.org |\n| You | d@example.org |");
    expect(links().map(([words]) => words)).toEqual([
      "b@example.org",
      "a@example.org",
      "c@example.org",
      "a@example.org",
      "d@example.org",
    ]);
  });

  it("stays as it is in a code span and inside a link", () => {
    const root = show(
      "`code@example.org` [write to a@example.org](https://example.org/form) [**b@example.org**](mailto:c@example.org)",
    );
    expect(links()).toEqual([
      ["write to a@example.org", "https://example.org/form", "_blank"],
      ["b@example.org", "mailto:c@example.org", null],
    ]);
    expect(root).toHaveTextContent("code@example.org");
  });

  it("makes no link of a web address, a number, a handle or half an address", () => {
    show(
      "https://example.org/a www.example.org example.org +49 30 1234567 @ada mail@localhost https://example.org/u/mail@example.org grüße@example.org",
    );
    expect(links()).toEqual([]);
  });

  it("leaves the jump to a heading that holds one a jump", () => {
    show("## Write to mail@example.org");
    fireEvent.click(screen.getByTestId("privacy.text.contents.row"));
    const jump = screen.getByTestId("privacy.text.contents.list.jump");
    expect(jump).toHaveTextContent("Write to mail@example.org");
    fireEvent.click(jump);
    expect(onJump).toHaveBeenCalledTimes(1);
  });
});

describe("what never renders, its words kept", () => {
  it("raw HTML stands as the characters typed", () => {
    const root = show(
      'Before <b onclick="x()">inline</b> after.\n\n<div><script>alert(1)</script></div>\n\n<img src="https://example.org/x.png">',
    );
    expect(tags(root)).toEqual(["p"]);
    expect(root).toHaveTextContent('Before <b onclick="x()">inline</b> after.');
    expect(root).toHaveTextContent("<script>alert(1)</script>");
  });

  it("a picture stands as its description and loads nothing", () => {
    const root = show("A ![map of the offices](https://example.org/map.png) here.");
    expect(tags(root)).toEqual(["p"]);
    expect(root).toHaveTextContent("A map of the offices here.");
    expect(root.innerHTML).not.toContain("map.png");
  });

  it("a footnote stands as the characters typed, its note in place", () => {
    const root = show("A claim.[^1]\n\n[^1]: The note itself.");
    expect(tags(root)).toEqual(["p", "p"]);
    expect(root).toHaveTextContent("A claim.[^1]");
    expect(root).toHaveTextContent("[^1]: The note itself.");
  });

  it("struck text, checkboxes, code and rules keep every word", () => {
    const root = show("~~struck~~ ~30 days\n\n- [ ] box\n\n`code`\n\n***\n\n    indented clause");
    expect(tags(root)).toEqual(["p", "ul", "li", "p"]);
    for (const words of ["~~struck~~ ~30 days", "[ ] box", "code", "indented clause"]) {
      expect(root).toHaveTextContent(words);
    }
  });

  it("a script target is words, no link", () => {
    const root = show("[press](javascript:alert(1)) [data](data:text/html,x)");
    expect(tags(root)).toEqual(["p"]);
    expect(root).toHaveTextContent("press data");
  });

  it("a target the text does not hold is words, no link", () => {
    const root = show("As [section 4](#4) says, and [the top](#).");
    expect(tags(root)).toEqual(["p"]);
    expect(root).toHaveTextContent("As section 4 says, and the top.");
  });
});

// The registry's names, each keyed by the element's place among its own kind.
describe("the names the text's own elements wear", () => {
  it("count each kind through the whole text, what stands inside another element left out", () => {
    show("Version.\n\n> Box.\n>\n> 1. in the box\n\n## One\n\nText.\n\n### Sub\n\n- a\n\n  loose\n- b\n\n## Two\n\n1. c", "terms");
    expect(named("terms.text.paragraph")).toEqual([
      ["1", "Version."],
      ["2", "Text."],
    ]);
    expect(named("terms.text.heading")).toEqual([
      ["1", "One"],
      ["2", "Two"],
    ]);
    expect(named("terms.text.subheading")).toEqual([["1", "Sub"]]);
    expect(screen.getAllByTestId("terms.text.list").map((e) => [e.dataset.testidKey, e.tagName])).toEqual([
      ["1", "UL"],
      ["2", "OL"],
    ]);
    expect(screen.getAllByTestId("terms.text.quote")).toHaveLength(1);
  });
});

describe("the Contents row", () => {
  const TEXT =
    "**Version 1.0** · [Earlier](#2-keeping--and-deleting)\n\n> **Short**\n\n## Contents\n\n1. [Who we are](#1-who-we-are)\n2. [Keeping — and deleting](#2-keeping--and-deleting)\n\n---\n\n## 1. Who we are\n\nWe.\n\n### A part\n\nPart.\n\n## 2. Keeping — and *deleting*\n\nSee [section 1](#1-who-we-are).";
  const row = () => screen.getByTestId("privacy.text.contents.row");

  it("stands under the summary, folded, in the place of the text's own list, which is drawn nowhere", () => {
    const root = show(TEXT);
    const contents = screen.getByTestId("privacy.text.contents");
    expect(contents.previousElementSibling).toBe(screen.getByTestId("privacy.text.quote"));
    expect(row()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("privacy.text.contents.list")).toBeNull();
    expect(root.querySelector("ol")).toBeNull();
    expect(screen.getAllByText("Contents")).toHaveLength(1);
    expect(named("privacy.text.heading").map(([, words]) => words)).toEqual([
      "1. Who we are",
      "2. Keeping — and deleting",
    ]);
  });

  it("opens one jump for each section, in the heading's own words, and folds again", () => {
    show(TEXT);
    fireEvent.click(row());
    expect(row()).toHaveAttribute("aria-expanded", "true");
    expect(named("privacy.text.contents.list.jump")).toEqual([
      ["1", "1. Who we are"],
      ["2", "2. Keeping — and deleting"],
    ]);
    fireEvent.click(row());
    expect(screen.queryByTestId("privacy.text.contents.list")).toBeNull();
  });

  it("jumps to its section and stays open", () => {
    show(TEXT);
    fireEvent.click(row());
    fireEvent.click(screen.getAllByTestId("privacy.text.contents.list.jump")[1]!);
    expect(onJump.mock.calls).toEqual([["2-keeping--and-deleting"]]);
    expect(row()).toHaveAttribute("aria-expanded", "true");
  });

  it("stands before the first section of a text with no list of its own", () => {
    show("Version.\n\n## One\n\n- [a page](https://example.org/)\n\n## Two");
    expect(screen.getByTestId("privacy.text.contents").previousElementSibling).toBe(
      screen.getByTestId("privacy.text.paragraph"),
    );
    // A list that is not one of links into the text is the author's, and stays.
    expect(screen.getByTestId("privacy.text.list")).toHaveTextContent("a page");
  });

  it("lists nothing, so does not stand, over a text without sections", () => {
    show("One paragraph.");
    expect(screen.queryByTestId("privacy.text.contents")).toBeNull();
  });
});

describe("a link inside the text", () => {
  // GitHub's anchor of a heading: lower case, punctuation dropped, a hyphen
  // for each space, a second heading of the same words counted.
  it.each([
    ["1. Who we are", "1-who-we-are"],
    ["4. What removing does — and what it does not", "4-what-removing-does--and-what-it-does-not"],
    ["9. The Android app's permissions", "9-the-android-apps-permissions"],
    ["3. Löschen für Größere", "3-löschen-für-größere"],
  ])("finds the section headed %s as #%s", (heading, anchor) => {
    show(`See [there](#${anchor}).\n\n## ${heading}`);
    expect(screen.getByTestId("privacy.text.heading")).toHaveAttribute("id", anchor);
    fireEvent.click(screen.getByRole("link", { name: "there" }));
    expect(onJump.mock.calls).toEqual([[anchor]]);
  });

  it("finds a subsection, a second heading of the same words, and its own page by address", () => {
    show("[a](#part) [b](#part-1) [c](/privacy#one) [d](/privacy)\n\n## One\n\n### Part\n\n## Two\n\n### Part");
    for (const link of within(screen.getByTestId("privacy.text.paragraph")).getAllByRole("link")) fireEvent.click(link);
    expect(onJump.mock.calls).toEqual([["part"], ["part-1"], ["one"]]);
  });

  it("leaves a click that asks for another tab to the browser", () => {
    show("[a](#one)\n\n## One");
    fireEvent.click(screen.getByRole("link", { name: "a" }), { ctrlKey: true });
    expect(onJump).not.toHaveBeenCalled();
  });

  it.each(["/terms", "https://cogra.me/terms", "http://localhost:3000/terms/"])(
    "to the other legal page (%s) opens it inside the app, naming this one",
    (href) => {
      show(`[the Terms](${href})`, "privacy", "from=settings");
      const link = screen.getByRole("link", { name: "the Terms" });
      expect(link).not.toHaveAttribute("target");
      fireEvent.click(link);
      expect(followed.map((to) => to.replace("http://localhost:3000", ""))).toEqual([
        "/terms?from=privacy&opener=from%3Dsettings",
      ]);
    },
  );
});
