// THE SHAPE A LEGAL TEXT TAKES (`_shared.jsx` `LegalPageBody`; Terms.md,
// Privacy.md, Imprint.md), as a remark plugin: it works on the parsed Markdown, before any
// element exists, and writes what each part becomes through `hName` and
// `hProperties`, the two fields mdast-util-to-hast reads for that.
//
// - The text before the first section is its head: the version line, the summary.
// - Each `##` opens a section, and every section and subsection carries the
//   anchor GitHub would give its heading, which is what the texts' own links
//   name (`#13-how-long-we-keep-what`).
// - The text's own list of contents, its first heading over nothing but links
//   into the text, gives way to the Contents row (a `nav`, which no Markdown
//   can produce), one jump for each section.
// - A table is stacked: a row is a block, its first cell a bold line, every
//   other cell under its column's name.
// - A mail address written bare becomes a link to the reader's mail.
// - The text's own elements wear their registered names, each keyed by its
//   place among its own kind; what stands inside another element has none.
// - The Imprint is one text in two languages: a half for each, its elements
//   counted through both, and no Contents row.

import GithubSlugger from "github-slugger";
import { toString } from "mdast-util-to-string";

import { legalTargetOf, type LegalPage } from "@/lib/legal/pages";
import { instance, testAttributes, type DataNode } from "@/lib/ui/data-node";

/** The Markdown tree as far as the shape reads it (https://github.com/syntax-tree/mdast). */
type MdNode = {
  type: string;
  children?: MdNode[];
  depth?: number;
  ordered?: boolean;
  url?: string;
  value?: string;
  data?: { hName?: string; hProperties?: Record<string, unknown> };
};

const SECTION_GAP = "flex flex-col gap-3";

const isSection = (node: MdNode) => node.type === "heading" && (node.depth ?? 0) <= 2;

/** Says what a node becomes: an element of another name, and what it wears. */
function become(node: MdNode, hName: string | null, hProperties: Record<string, unknown>): void {
  node.data = {
    ...node.data,
    ...(hName !== null && { hName }),
    hProperties: { ...node.data?.hProperties, ...hProperties },
  };
}

/** A node of the shape's own, drawn as `hName`. */
function block(hName: string, className: string, children: MdNode[]): MdNode {
  return { type: `legal-${hName}`, children, data: { hName, hProperties: { className } } };
}

/** A list whose every item is one link into the text, or that over a list of the same. */
function isContentsList(node: MdNode | undefined): boolean {
  return (
    node?.type === "list" &&
    (node.children ?? []).every(({ children = [] }) => {
      const [line, inner, ...rest] = children;
      const [link, ...words] = line?.children ?? [];
      return (
        link?.type === "link" &&
        words.length === 0 &&
        link.url?.startsWith("#") === true &&
        rest.length === 0 &&
        (inner === undefined || isContentsList(inner))
      );
    })
  );
}

function stackedTable(table: MdNode): void {
  const [head, ...rows] = table.children ?? [];
  const columns = head?.children ?? [];
  // A table of one line has no columns to name: the line stands as a row.
  const drawn = rows.length > 0 ? rows : [{ type: "tableRow", children: columns }];
  table.children = drawn.map(({ children: [lead, ...cells] = [] }) =>
    block("div", "flex flex-col gap-2 border-b border-outline-variant py-3", [
      { type: "paragraph", children: [{ type: "strong", children: lead?.children ?? [] }] },
      block(
        "dl",
        "m-0 flex flex-col gap-2",
        cells.map((cell, at) =>
          block("div", "min-w-0", [
            ...(rows.length > 0 && columns[at + 1] !== undefined
              ? [block("dt", "text-label-medium", columns[at + 1]!.children ?? [])]
              : []),
            block("dd", "m-0", cell.children ?? []),
          ]),
        ),
      ),
    ]),
  );
  table.type = "legal-table";
  become(table, "div", { className: "flex flex-col border-t border-outline-variant" });
}

/**
 * An address in running words, as GitHub's Markdown finds one in its "extended
 * email autolink" (https://github.github.com/gfm/#autolinks-extension-): its
 * pattern and its two refusals, a slash before it and a domain that ends in a
 * hyphen, an underscore or a digit. The published extension for it is not taken
 * because it links bare web addresses with it, which no rule asks for.
 */
const MAIL_ADDRESS = /(?<=^|\s|(?!\/)[\p{P}\p{S}])[-.\w+]+@[-\w]+(?:\.[-\w]+)+/gu;
const NO_DOMAIN_END = /[-_\d]$/;

/** Running words with every mail address in them a link to it. */
function withMailLinks(words: MdNode): MdNode[] {
  const value = words.value ?? "";
  const parts: MdNode[] = [];
  let from = 0;
  for (const { 0: address, index } of value.matchAll(MAIL_ADDRESS)) {
    if (NO_DOMAIN_END.test(address)) continue;
    if (index > from) parts.push({ type: "text", value: value.slice(from, index) });
    parts.push({ type: "link", url: `mailto:${address}`, children: [{ type: "text", value: address }] });
    from = index + address.length;
  }
  if (from === 0) return [words];
  if (from < value.length) parts.push({ type: "text", value: value.slice(from) });
  return parts;
}

const LISTS = { bullets: "list-disc ps-5", inner: "list-[circle] ps-5", numbers: "list-decimal ps-7" };

/** What one element wears, by its kind. */
function dress(node: MdNode, listLevel: number): void {
  switch (node.type) {
    case "heading":
      // The page's title is the one h1, so a stray first level reads as a
      // section and anything under the third level as the third. A heading
      // takes the focus of the jump that led to it.
      become(
        node,
        isSection(node) ? "h2" : "h3",
        isSection(node)
          ? { className: "m-0 text-title-medium text-on-surface outline-none" }
          : { className: "m-0 mt-2 text-title-small text-on-surface outline-none" },
      );
      return;
    case "paragraph":
      become(node, null, { className: "m-0" });
      return;
    case "strong":
      become(node, null, { className: "[font-weight:600] text-on-surface" });
      return;
    case "list": {
      const marks = node.ordered ? LISTS.numbers : listLevel > 0 ? LISTS.inner : LISTS.bullets;
      become(node, null, { className: `m-0 flex flex-col gap-2 ${marks}` });
      return;
    }
    case "listItem":
      become(node, null, { className: "[&>ol]:mt-2 [&>p+p]:mt-2 [&>ul]:mt-2" });
      return;
    case "blockquote":
      become(node, null, {
        className: "m-0 flex flex-col gap-3 rounded-medium bg-surface-container-highest p-4",
      });
      return;
    case "table":
      stackedTable(node);
  }
}

const KIND: Partial<Record<string, string>> = {
  paragraph: "paragraph",
  list: "list",
  blockquote: "quote",
  table: "table",
};

function decoded(fragment: string): string {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
}

type Shaping = { readonly page: LegalPage; readonly node: DataNode };

/** The remark plugin for one page's text; `node` is the text's registered node. */
export function legalShape(of: Shaping) {
  return (tree: unknown) => {
    const root = tree as { children: MdNode[] };
    root.children = shaped(root.children, { ...of, contents: true, slugger: new GithubSlugger(), counts: new Map() });
  };
}

/** One language's part of a text in two. */
export type Half = { readonly language: string; readonly body: string };

/**
 * The remark plugin for a text that stands in every language at once: it parses
 * each half with the page's own parser and stands them one under the other.
 */
export function legalHalves(this: { parse(body: string): unknown }, { halves, ...of }: Shaping & { halves: readonly Half[] }) {
  const parse = (body: string) => (this.parse(body) as { children: MdNode[] }).children;
  return (tree: unknown) => {
    const root = tree as { children: MdNode[] };
    const whole = { ...of, contents: false, slugger: new GithubSlugger(), counts: new Map<string, number>() };
    root.children = halves.map(({ language, body }) => {
      const half = block("div", "flex flex-col [&>section:first-child]:mt-0", shaped(parse(body), whole));
      become(half, null, { lang: language });
      return half;
    });
  };
}

/** The parts of one text, from its parsed Markdown. */
function shaped(
  children: MdNode[],
  {
    page,
    node: text,
    contents,
    slugger,
    counts,
  }: Shaping & { contents: boolean; slugger: GithubSlugger; counts: Map<string, number> },
): MdNode[] {
  const root = { children };
  const anchors = new Map<MdNode, string>();
  for (const child of root.children) {
    if (child.type === "heading") anchors.set(child, slugger.slug(toString(child)));
  }

  const first = root.children.findIndex((child) => child.type === "heading");
  if (first !== -1 && isContentsList(root.children[first + 1])) {
    const [heading] = root.children.splice(first, 2);
    anchors.delete(heading!);
  }
  const named = new Set(anchors.values());

  /** A link into this text names its anchor, or nothing where there is none. */
  const insideTarget = (url: string): string => {
    const target = url.startsWith("#") ? { page, section: url.slice(1) } : legalTargetOf(url);
    if (target?.page !== page) return url;
    const anchor = decoded(target.section ?? "");
    return named.has(anchor) ? `#${anchor}` : "";
  };

  const name = (kind: string) => {
    const place = (counts.get(kind) ?? 0) + 1;
    counts.set(kind, place);
    return testAttributes(instance(text, kind, String(place)));
  };

  const walk = (node: MdNode, listLevel: number, inLink = false) => {
    if (node.type === "link" || node.type === "definition") node.url = insideTarget(node.url ?? "");
    dress(node, listLevel);
    // A link holds no other.
    const linked = inLink || node.type === "link" || node.type === "linkReference";
    if (!linked && node.children !== undefined) {
      node.children = node.children.flatMap((child) => (child.type === "text" ? withMailLinks(child) : [child]));
    }
    const inner = node.type === "list" ? listLevel + 1 : listLevel;
    for (const child of node.children ?? []) walk(child, inner, linked);
  };

  const head: MdNode[] = [];
  const sections: MdNode[] = [];
  const jumps: MdNode[] = [];
  let into = head;
  for (const child of root.children) {
    const anchor = anchors.get(child);
    if (anchor !== undefined) become(child, null, { id: anchor, tabIndex: -1 });
    const kind = child.type === "heading" ? (isSection(child) ? "heading" : "subheading") : KIND[child.type];
    if (kind !== undefined) become(child, null, name(kind));
    if (isSection(child)) {
      into = [];
      sections.push(block("section", `mt-6 ${SECTION_GAP}`, into));
      jumps.push({
        type: "link",
        url: `#${anchor}`,
        children: [{ type: "text", value: toString(child) }],
        data: {
          hProperties: {
            className:
              "cg-state cg-focus box-border flex min-h-12 items-center py-1 text-body-medium text-on-surface no-underline",
            ...testAttributes(instance(text, "contents.list.jump", String(jumps.length + 1))),
          },
        },
      });
    }
    walk(child, 0);
    into.push(child);
  }
  if (contents && jumps.length > 0) head.push(block("nav", "min-w-0", jumps));
  return head.length > 0 ? [block("div", "flex flex-col gap-4", head), ...sections] : sections;
}
