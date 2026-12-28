// The page for an address that names nothing
// (design/designs/canonical/screens/PageNotFound.jsx;
// behavior/PageNotFound.md). Next's root `not-found` answers every unmatched
// address inside the root layout. It is the answer no, so nothing on it
// retries, and the arrow to the root is the one way on.

import { part, type DataNode } from "@/lib/ui/data-node";
import { EmptyState } from "@/lib/ui/empty-state";
import { PageHeader } from "@/lib/ui/page-header";

const NODE: DataNode = { path: "pageNotFound" };
const ABSENCE = part(NODE, "absence");

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col">
      <PageHeader backHref="/" backLabel="Back to CoGra" node={part(NODE, "header")} />
      <div className="flex flex-col px-6 py-2">
        <EmptyState title="This page doesn't exist." testId={ABSENCE.path} node={ABSENCE} />
      </div>
    </main>
  );
}
