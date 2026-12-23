import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LegalText } from "./legal-text";

const show = (body: string) => render(<LegalText body={body} />).container;
/** The tags the text became, in document order. */
const tags = (root: HTMLElement) => [...root.querySelectorAll("*")].map((element) => element.tagName.toLowerCase());

describe("what a legal text's Markdown becomes", () => {
  it("headings of the second and third level, in the board's section role", () => {
    const root = show("## 1. Scope\n\nText.\n\n### 1.1 Who\n\nText.");
    expect(tags(root)).toEqual(["h2", "p", "h3", "p"]);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("1. Scope");
    expect(screen.getByRole("heading", { level: 2 })).toHaveClass("text-title-small", "text-on-surface");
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

  it("tables, with their columns' alignment, in a frame that scrolls by itself", () => {
    const root = show("| Data | Kept |\n| :--- | ---: |\n| Handle | **30 days** |");
    expect(tags(root)).toEqual(["div", "table", "thead", "tr", "th", "th", "tbody", "tr", "td", "td", "strong"]);
    expect(root.querySelector("div")).toHaveClass("overflow-x-auto");
    expect(screen.getByRole("columnheader", { name: "Kept" })).toHaveStyle({ textAlign: "right" });
    expect(screen.getByRole("cell", { name: "30 days" })).toHaveStyle({ textAlign: "right" });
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

  it("struck text, checkboxes, quotes, code and rules keep every word", () => {
    const root = show("~~struck~~ ~30 days\n\n- [ ] box\n\n> quoted\n\n`code`\n\n***\n\n    indented clause");
    expect(tags(root)).toEqual(["p", "ul", "li", "p", "p"]);
    for (const words of ["~~struck~~ ~30 days", "[ ] box", "quoted", "code", "indented clause"]) {
      expect(root).toHaveTextContent(words);
    }
  });

  it("a script target is words, no link", () => {
    const root = show("[press](javascript:alert(1)) [data](data:text/html,x)");
    expect(tags(root)).toEqual(["p"]);
    expect(root).toHaveTextContent("press data");
  });

  it("a target inside the page is words, no link: the text has no anchors", () => {
    const root = show("As [section 4](#4) says, and [the top](#).");
    expect(tags(root)).toEqual(["p"]);
    expect(root).toHaveTextContent("As section 4 says, and the top.");
  });
});
