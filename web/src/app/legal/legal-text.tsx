// A LEGAL TEXT'S MARKDOWN AS REACT ELEMENTS (web.md "The legal pages").
// `react-markdown` parses it and builds the elements; nothing here writes
// HTML into the page.
//
// NOTHING THE AUTHOR WROTE IS DROPPED IN SILENCE. This is a text people are
// held to, so a construct outside the set below keeps its words and loses only
// its look: raw HTML and a footnote's marks stand as the characters typed, a
// picture as its description, a quote or a code block as plain words. That is
// also why tables come from the table packages alone and not from `remark-gfm`:
// its footnotes, strikethrough and checkboxes would each need taking out again,
// words included.
//
// The look is the board's (`_shared.jsx` `LegalPageBody`): a section's heading
// in `title-small` on the surface's ink, its text in `body-medium` in the
// secondary ink, 16px between sections and 8px inside one.

import { gfmTableFromMarkdown } from "mdast-util-gfm-table";
import { gfmTable } from "micromark-extension-gfm-table";
import type { ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";

/** The two lists `remark-parse` reads its grammar extensions from. */
type Grammar = { micromarkExtensions?: unknown[]; fromMarkdownExtensions?: unknown[] };

/** Tables, registered the way `remark-gfm` registers the whole of GitHub's Markdown. */
function remarkTables(this: { data(): object }): void {
  const data: Grammar = this.data();
  (data.micromarkExtensions ??= []).push(gfmTable());
  (data.fromMarkdownExtensions ??= []).push(gfmTableFromMarkdown());
}

function SectionHeading({ children }: { children?: ReactNode }) {
  return <h2 className="m-0 mt-2 text-title-small text-on-surface first:mt-0">{children}</h2>;
}

function SubHeading({ children }: { children?: ReactNode }) {
  return <h3 className="m-0 text-title-small text-on-surface-variant">{children}</h3>;
}

const LIST = "m-0 space-y-1 pl-6";

const COMPONENTS: Components = {
  // The page's title is the one h1, so a stray first level reads as a section
  // and anything under the third level as the third.
  h1: SectionHeading,
  h2: SectionHeading,
  h3: SubHeading,
  h4: SubHeading,
  h5: SubHeading,
  h6: SubHeading,
  p: ({ children }) => <p className="m-0">{children}</p>,
  ul: ({ children }) => <ul className={`${LIST} list-disc [&_ul]:list-[circle]`}>{children}</ul>,
  // A list that starts at 3 says 3: the numbers are the text's own.
  ol: ({ start, children }) => (
    <ol start={start} className={`${LIST} list-decimal`}>
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="[&>ol]:mt-1 [&>p+p]:mt-2 [&>ul]:mt-1">{children}</li>,
  a: LegalLink,
  img: ({ alt }) => alt,
  // A table wider than the phone scrolls inside its own frame, never the page.
  table: ({ children }) => (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left">{children}</table>
    </div>
  ),
  th: ({ style, children }) => (
    <th style={style} className="border-b border-outline-variant py-2 pr-4 align-bottom text-label-large text-on-surface">
      {children}
    </th>
  ),
  td: ({ style, children }) => (
    <td style={style} className="border-b border-outline-variant py-2 pr-4 align-top">
      {children}
    </td>
  ),
};

/** Every element the text may become; any other is taken off around its words. */
const ELEMENTS = [...Object.keys(COMPONENTS), "strong", "em", "br", "thead", "tbody", "tr"];

/**
 * A link opens outside, as `See it on GitHub` does, so the page and a join form
 * waiting behind it stay where they are. An address opens the reader's mail,
 * which needs no tab. A target the library refused (`javascript:`) is no link,
 * nor is one inside the page (`#4`): the text has no anchors to lead to.
 */
function LegalLink({ href, children }: { href?: string; children?: ReactNode }) {
  if (href === undefined || href === "" || href.startsWith("#")) return children;
  const outside = /^mailto:/i.test(href) ? {} : { target: "_blank", rel: "noopener noreferrer" };
  return (
    <a href={href} {...outside} className="cg-focus text-primary underline">
      {children}
    </a>
  );
}

export function LegalText({ body }: { body: string }) {
  return (
    <Markdown remarkPlugins={[remarkTables]} allowedElements={ELEMENTS} unwrapDisallowed components={COMPONENTS}>
      {body}
    </Markdown>
  );
}
