"use client";

// THE SEAL A PART-LANDED POST'S ROW OPENS (DidntSign.md:43, :17): the composer
// at its seal, on what the row keeps, with what landed read from the server
// first, since the row's own Retry may have taken a part of it meanwhile.
//
// THE ROW STANDS IN THE DRAFT'S PLACE. The reader may have another post under
// way, so nothing here is read from, saved over or cleared out of the working
// draft: the draft store this composer is handed is the row's, and a post
// taken whole removes the row (:37). Leaving any other way leaves it standing.
//
// THIS SEAL SIGNS THE ROW'S OWN WRITES AND NEVER PREPARES. It has no plain
// state to fall back to: where nothing of the press can be signed any more, the
// row is swept into its did-not-land cards (:31) and the page stands again.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useApolloClient } from "@apollo/client/react";

import { fetchStagedWrite, fetchViewerStagedWrites } from "@/lib/api/writes-api";
import { composeDraftStore, type ComposeDraftStore } from "@/lib/compose/draft-store";
import {
  deadCitation,
  postRestDead,
  postRestHeard,
  pressMoment,
  readPostRest,
  standingRefusals,
  type RestRefusal,
} from "@/lib/compose/post-rest";
import type { PartLanded } from "@/lib/compose/seal-fault";
import type { SealedDraftStore } from "@/lib/compose/sealed-draft";
import { publishedHref, type TakenElsewhere } from "@/lib/compose/taken-elsewhere";
import type { WizardState } from "@/lib/compose/wizard";
import { keepExpiredCards } from "@/lib/didnt-sign/expired-cards";
import {
  isOver,
  listDidntSignRows,
  removeDidntSignRow,
  sweepDidntSignRows,
  updateDidntSignRow,
  writeFateOf,
  type DidntSignPatch,
  type DidntSignRow,
} from "@/lib/didnt-sign/rows";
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

type Opened = {
  readonly owner: string;
  readonly state: WizardState;
  readonly landed: PartLanded;
  /** An approval of the rest left and the server does not know its outcome (NetworkError.md:13). */
  readonly unheard: boolean;
  readonly fault: RestRefusal | null;
};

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

  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  /**
   * Nothing of the press is left to sign: the sweep the feed runs turns the row
   * into its cards (DidntSign.md:31; ComposeExpired.md:13), and the page says
   * what stands. A sweep that reads no answer leaves the row where it is.
   */
  const over = useCallback(async () => {
    if (owner !== null) {
      const own = guardAs(guard, owner, tokens);
      try {
        const expired = await sweepDidntSignRows(
          owner,
          async (id) => writeFateOf(await own.run(() => fetchStagedWrite(client, id, owner))),
          pressMoment(),
          () => own.run(() => fetchViewerStagedWrites(client, owner)),
        );
        keepExpiredCards(owner, expired);
      } catch (cause) {
        reportFault("post: sweeping the rest of a press", cause);
      }
    }
    if (here.current && tokens.activeAccountId() === owner) router.replace(DIDNT_SIGN);
  }, [client, guard, tokens, router, owner]);

  /** Writes what a press here was answered to the row, read as it stands; a row that left meanwhile stays gone. */
  const note = useCallback(
    async (said: (row: DidntSignRow) => DidntSignPatch | null) => {
      if (owner === null) return;
      try {
        const row = (await listDidntSignRows(owner)).find((standing) => standing.id === rowId);
        const patch = row === undefined ? null : said(row);
        if (patch !== null) await updateDidntSignRow(owner, rowId, patch);
      } catch (cause) {
        reportFault("post: keeping what a row's press was answered", cause);
      }
    },
    [owner, rowId],
  );

  useEffect(() => {
    let cancelled = false;
    const open = async () => {
      const row = owner === null ? undefined : (await listDidntSignRows(owner)).find((standing) => standing.id === rowId);
      const kept = row === undefined ? null : readPostRest(row);
      if (cancelled) return;
      // Taken, expired or dropped since: the page says what stands.
      if (owner === null || kept === null || kept.state.attempt === null) return router.replace(DIDNT_SIGN);
      const own = guardAs(guard, owner, tokens);
      const fates = await Promise.all(
        kept.state.attempt.writes.map(async (id) => writeFateOf(await own.run(() => fetchStagedWrite(client, id, owner)))),
      );
      if (cancelled) return;
      if (fates.every((fate) => fate === "taken")) {
        await removeDidntSignRow(owner, rowId);
        if (!cancelled) router.replace(publishedHref(kept.node));
        return;
      }
      // The post is over, or no act of the rest can be signed any more.
      if (isOver(fates[0]!) || fates.every((fate) => fate === "taken" || isOver(fate))) return over();
      // WHAT LANDED IS READ, NEVER ASSUMED: with a write unread the seal could
      // only claim what it does not know, so none opens and the row stands. The
      // post itself waiting is no part-landed press either.
      if (fates[0] !== "taken" || fates.includes("unknown")) return router.replace(DIDNT_SIGN);
      const taken = fates.map((fate) => fate === "taken");
      const tags = kept.landed.tags.length;
      const landed = { tags: taken.slice(1, 1 + tags), references: taken.slice(1 + tags) };
      // A refusal goes with its act's landing, from the row as from the seal.
      const standing = standingRefusals(row!, taken);
      if (standing.patch !== null) {
        await updateDidntSignRow(owner, rowId, standing.patch).catch((cause: unknown) =>
          reportFault("post: keeping the refusals of a row", cause),
        );
        if (cancelled) return;
      }
      const unheard = fates.includes("unconfirmed");
      setOpened({ owner, state: kept.state, landed, unheard, fault: standing.refusals[0] ?? null });
    };
    open().catch((cause: unknown) => {
      reportFault("post: opening the rest of a press", cause);
      if (!cancelled) router.replace(DIDNT_SIGN);
    });
    return () => {
      cancelled = true;
    };
  }, [client, guard, tokens, router, owner, rowId, over]);

  const drafts = useMemo(() => (opened === null ? null : rowDrafts(opened.owner, rowId, opened.state)), [opened, rowId]);
  if (opened === null || drafts === null) return null;
  return (
    <ComposeWizard
      store={store}
      drafts={drafts}
      seals={NO_COPIES}
      takenElsewhere={takenElsewhere}
      rest={{
        landed: opened.landed,
        unheard: opened.unheard,
        fault: opened.fault,
        exitHref: DIDNT_SIGN,
        over,
        heard: (results, unheard) => note((row) => postRestHeard(row, results, unheard)),
        dead: (targetId) => note((row) => postRestDead(row, deadCitation(opened.state, targetId))),
      }}
    />
  );
}
