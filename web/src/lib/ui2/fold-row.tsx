// A ROW THAT FOLDS, the words behind it opening under it (_shared.jsx
// `FoldRow`). The whole row is the control, title and chevron together, and
// says whether it is open; a hairline closes the row under whatever is open.

import type { ReactNode } from "react";

import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { Icon } from "@/lib/ui/icons";

export function FoldRow({
  title,
  open,
  onToggle,
  node,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  /** The row's registered node: its control is the `row` part, with a `title` and a `chevron`. */
  node: DataNode;
  /** What opens under the row, named by the host. */
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col" {...testAttributes(node)}>
      <h2 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="cg-state cg-focus flex min-h-12 w-full cursor-pointer items-center gap-3 border-0 bg-transparent py-2 text-left font-sans text-title-small text-on-surface"
          {...testAttributes(part(node, "row"))}
        >
          <span className="min-w-0 flex-1" {...testAttributes(part(node, "row.title"))}>
            {title}
          </span>
          <span
            aria-hidden="true"
            className={`inline-flex flex-none text-on-surface-variant ${open ? "rotate-180" : ""}`}
            {...testAttributes(part(node, "row.chevron"))}
          >
            <Icon name="expand_more" size={20} />
          </span>
        </button>
      </h2>
      {open && children}
      <div aria-hidden="true" className="h-px bg-outline-variant" />
    </section>
  );
}
