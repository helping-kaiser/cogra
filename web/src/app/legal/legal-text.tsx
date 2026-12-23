// A LEGAL TEXT'S MARKDOWN AS REACT ELEMENTS (web.md "The legal pages").
// `react-markdown` parses it and builds the elements; nothing here writes
// HTML into the page. What each part becomes is `legal-shape.ts`'s.
//
// NOTHING THE AUTHOR WROTE IS DROPPED IN SILENCE. This is a text people are
// held to, so a construct outside the set below keeps its words and loses only
// its look: raw HTML and a footnote's marks stand as the characters typed, a
// picture as its description, a code block as plain words. That is also why
// tables come from the table packages alone and not from `remark-gfm`: its
// footnotes, strikethrough and checkboxes would each need taking out again,
// words included.

import { gfmTableFromMarkdown } from "mdast-util-gfm-table";
import { gfmTable } from "micromark-extension-gfm-table";
import Link from "next/link";
import { createContext, useContext, useMemo, type ComponentProps, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";

import { legalHref, legalTargetOf, type LegalPage } from "@/lib/legal/pages";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { FoldRow } from "@/lib/ui2/fold-row";

import { legalHalves, legalShape, type Half } from "./legal-shape";

/** The two lists `remark-parse` reads its grammar extensions from. */
type Grammar = { micromarkExtensions?: unknown[]; fromMarkdownExtensions?: unknown[] };

/** Tables, registered the way `remark-gfm` registers the whole of GitHub's Markdown. */
function remarkTables(this: { data(): object }): void {
  const data: Grammar = this.data();
  (data.micromarkExtensions ??= []).push(gfmTable());
  (data.fromMarkdownExtensions ??= []).push(gfmTableFromMarkdown());
}

/** The Contents row as the page holds it, so it stands as the reader left it. */
export type ContentsRow = {
  /** `Contents`, in the text's language. */
  readonly title: string;
  readonly open: boolean;
  readonly onToggle: () => void;
};

type Reading = {
  readonly page: LegalPage;
  readonly node: DataNode;
  /** Null where the text lists no contents. */
  readonly contents: ContentsRow | null;
  /** The page's own query, which a page opened from the text returns to. */
  readonly search: string;
  /** Moves to the section whose heading has this id. */
  readonly onJump: (id: string) => void;
};

/** What the text's own elements ask the page for: a component given to the parser takes no other props. */
const ReadingContext = createContext<Reading | null>(null);

function useReading(): Reading {
  const reading = useContext(ReadingContext);
  if (reading === null) throw new Error("a legal text's element stands in no LegalText");
  return reading;
}

function Contents({ children }: { children?: ReactNode }) {
  const { node, contents } = useReading();
  const row = part(node, "contents");
  if (contents === null) return null;
  return (
    <FoldRow title={contents.title} open={contents.open} onToggle={contents.onToggle} node={row}>
      <div className="flex flex-col pb-4" {...testAttributes(part(row, "list"))}>
        {children}
      </div>
    </FoldRow>
  );
}

/**
 * A link into the text moves the page and leaves the address alone, so the
 * system's Back leaves the page (Terms.md, M5). The other legal page opens over
 * this one. An address opens the reader's mail, which needs no tab. Every other
 * page opens outside, as `See it on GitHub` does, so this one stays where it
 * is. A target the library refused (`javascript:`) or that the text does not
 * hold is no link.
 */
function LegalLink({ href = "", className = "cg-focus text-primary underline", children, ...names }: ComponentProps<"a">) {
  const { page, search, onJump } = useReading();
  if (href === "") return children;
  const worn = { className, ...testIds(names) };
  if (href.startsWith("#")) {
    return (
      <a
        href={href}
        {...worn}
        onClick={(event) => {
          // A click that asks for another tab or window is the browser's.
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          onJump(decodeURIComponent(href.slice(1)));
        }}
      >
        {children}
      </a>
    );
  }
  const legal = legalTargetOf(href);
  if (legal !== null) {
    return (
      <Link href={legalHref(legal.page, page, search)} {...worn}>
        {children}
      </Link>
    );
  }
  const outside = /^mailto:/i.test(href) ? {} : { target: "_blank", rel: "noopener noreferrer" };
  return (
    <a href={href} {...outside} {...worn}>
      {children}
    </a>
  );
}

/** The registered name an element was given, out of what the parser hands its component. */
function testIds(props: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(props).filter(([name]) => name.startsWith("data-testid")));
}

const COMPONENTS: Components = {
  a: LegalLink,
  img: ({ alt }) => alt,
  nav: Contents,
};

/** Every element the text may become; any other is taken off around its words. */
const ELEMENTS = [
  ...Object.keys(COMPONENTS),
  ...["div", "section", "h2", "h3", "p", "ul", "ol", "li", "blockquote", "dl", "dt", "dd", "strong", "em", "br"],
];

export function LegalText({
  body,
  page,
  node,
  contents,
  search,
  onJump,
}: { body: string } & Reading) {
  // A press on the row or a jump reads no Markdown again.
  const text = useMemo(
    () => (
      <Markdown
        remarkPlugins={[remarkTables, [legalShape, { page, node: { path: node.path } }]]}
        allowedElements={ELEMENTS}
        unwrapDisallowed
        components={COMPONENTS}
      >
        {body}
      </Markdown>
    ),
    [body, page, node.path],
  );
  return <ReadingContext value={{ page, node, contents, search, onJump }}>{text}</ReadingContext>;
}

/** A text that stands in every language at once, one half under the other (Imprint.md). */
export function LegalHalves({
  halves,
  page,
  node,
  search,
  onJump,
}: { halves: readonly Half[] } & Omit<Reading, "contents">) {
  const text = useMemo(
    () => (
      <Markdown
        remarkPlugins={[remarkTables, [legalHalves, { page, node: { path: node.path }, halves }]]}
        allowedElements={ELEMENTS}
        unwrapDisallowed
        components={COMPONENTS}
      />
    ),
    [halves, page, node.path],
  );
  return <ReadingContext value={{ page, node, contents: null, search, onJump }}>{text}</ReadingContext>;
}
