"use client";

// THE SEAL A PART-LANDED POST'S ROW OPENS (DidntSign.md:43, :17): the composer
// at its seal, on what the row keeps, with what landed read from the server
// first, since the row's own Retry may have taken a part of it meanwhile.
//
// THE ROW STANDS IN THE DRAFT'S PLACE. The reader may have another post under
// way, so nothing here is read from, saved over or cleared out of the working
// draft: the draft store this composer is handed is the row's, and a post
// taken whole removes the row (:37). Leaving any other way leaves it standing.

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useApolloClient } from "@apollo/client/react";

import { fetchStagedWrite } from "@/lib/api/writes-api";
import { composeDraftStore, type ComposeDraftStore } from "@/lib/compose/draft-store";
import { readPostRest } from "@/lib/compose/post-rest";
import type { PartLanded } from "@/lib/compose/seal-fault";
import type { SealedDraftStore } from "@/lib/compose/sealed-draft";
import { publishedHref, type TakenElsewhere } from "@/lib/compose/taken-elsewhere";
import type { WizardState } from "@/lib/compose/wizard";
import { listDidntSignRows, removeDidntSignRow, writeFateOf } from "@/lib/didnt-sign/rows";
import type { IdentityStore } from "@/lib/identity/store";
import { reportFault } from "@/lib/report-fault";
import { guardAs } from "@/lib/session/as-owner";
import { useTokenStore } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { ComposeWizard } from "./wizard-view";

const DIDNT_SIGN = "/didnt-sign";

/** The post's own copy was put aside at Close; a row's seal keeps none of its own. */
const NO_COPIES: SealedDraftStore = {
  seal: async () => {},
  list: async () => [],
  settle: async () => {},
  forget: async () => {},
};

function rowDrafts(owner: string, rowId: string, state: WizardState): ComposeDraftStore {
  let spilled = false;
  return {
    load: async () => state,
    /**
     * The row holds the press as it was made. Words CHANGED after the post was
     * out carry no signing (`attempt` null): they are the reader's working
     * draft, as they are in the composer itself, where no other stands.
     */
    async save(next, account) {
      if (next.attempt !== null) return;
      if (!spilled && (await composeDraftStore.load(owner)) !== null) return;
      spilled = true;
      await composeDraftStore.save(next, account);
    },
    clear: () => removeDidntSignRow(owner, rowId),
    abandonPendingSaves: () => {
      if (spilled) composeDraftStore.abandonPendingSaves();
    },
  };
}

type Opened = { readonly owner: string; readonly state: WizardState; readonly landed: PartLanded };

export function PostRestSeal({
  rowId,
  store,
  takenElsewhere,
}: {
  rowId: string;
  /** Test injection. */
  store?: IdentityStore;
  takenElsewhere?: TakenElsewhere;
}) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const tokens = useTokenStore();
  const router = useRouter();
  const [owner] = useState(() => tokens.activeAccountId());
  const [opened, setOpened] = useState<Opened | null>(null);

  useEffect(() => {
    let cancelled = false;
    const open = async () => {
      const row = owner === null ? undefined : (await listDidntSignRows(owner)).find((standing) => standing.id === rowId);
      const kept = row === undefined ? null : readPostRest(row);
      if (cancelled) return;
      // Taken, expired or dropped since: the page says what stands.
      if (owner === null || kept === null || kept.state.attempt === null) return router.replace(DIDNT_SIGN);
      const own = guardAs(guard, owner, tokens);
      const taken = await Promise.all(
        kept.state.attempt.writes.map(
          async (id) => writeFateOf(await own.run(() => fetchStagedWrite(client, id, owner))) === "taken",
        ),
      );
      if (cancelled) return;
      if (taken.every(Boolean)) {
        await removeDidntSignRow(owner, rowId);
        if (!cancelled) router.replace(publishedHref(kept.node));
        return;
      }
      // What was known to have landed stays landed where a read did not answer.
      const known = [true, ...kept.landed.tags, ...kept.landed.references].map((was, at) => was || taken[at] === true);
      const tags = kept.landed.tags.length;
      setOpened({ owner, state: kept.state, landed: { tags: known.slice(1, 1 + tags), references: known.slice(1 + tags) } });
    };
    open().catch((cause: unknown) => {
      reportFault("post: opening the rest of a press", cause);
      if (!cancelled) router.replace(DIDNT_SIGN);
    });
    return () => {
      cancelled = true;
    };
  }, [client, guard, tokens, router, owner, rowId]);

  const drafts = useMemo(() => (opened === null ? null : rowDrafts(opened.owner, rowId, opened.state)), [opened, rowId]);
  if (opened === null || drafts === null) return null;
  return (
    <ComposeWizard
      store={store}
      drafts={drafts}
      seals={NO_COPIES}
      takenElsewhere={takenElsewhere}
      rest={{ landed: opened.landed, exitHref: DIDNT_SIGN }}
    />
  );
}
