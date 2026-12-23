"use client";

// THE OPINIONS PAGE (design/designs/canonical/screens/ProfileStances.jsx;
// behavior/ProfileStances.md; graph.json `ProfileStances`). Opened from any
// profile's figures row: titled with the person's handle and `Opinions`, the
// two directions on two tabs named in words — `Received` · `Given` on every
// page — and never one merged list. Each row is a person with the public opinion the row
// is about (`StanceRow`), read-only, strongest first; tapping one opens their
// profile, whose arrow reads `Back to the opinions`. A read drill-in: the back
// arrow names the profile it came from, and the bar rides, lit for the root
// that profile was opened from.
//
// THE FIGURE AND THE PAGE COUNT THE SAME PEOPLE (open-questions.md Q35, ruled
// 2026-11-10): `Opinions received` counts the bundles of unmarked Opinion
// records aimed at the person — one per person, however often revised — and
// `Received` draws one row per person, at the opinion they hold now
// (`held-opinions.ts`).
//
// THE WHOLE SET IS READ, 100 RECORDS A PAGE, BEFORE A ROW IS DRAWN: the order
// is strongest first, and a bundle's place is not known until its last record
// is. The list then stands whole, with nothing left to page in.
//
// REGISTERED AS `profileStances` (nodes.json, round 26): the rows stand in
// `list`, each `list.row` keyed by the handle of the person it names — the
// opinion's holder on Received, the one it is held on on Given — never by
// position. A
// deleted account's row is `list.redactedRow`, keyed by its id (round 27), and
// opens the deleted account's page like any row (ProfileStances.md:23-27).

import { useCallback, useEffect, useRef, useState } from "react";
import { useApolloClient } from "@apollo/client/react";

import { fetchMe } from "@/lib/api/auth-api";
import { fetchProfileOpinions, type HeldOpinionView } from "@/lib/api/opinions-api";
import { fetchMyProfile, fetchProfileByHandle, type ProfileView as Profile } from "@/lib/api/profile-api";
import {
  opinionsHref,
  opinionsOrigin,
  type OpinionDirection,
} from "@/lib/profile/opinions-route";
import { useHoldBeneathAsk, useLeftScreen } from "@/lib/legal/left-screen";
import { useAuthGuard } from "@/lib/session/runtime";
import { useAuthPhase } from "@/lib/session/provider";
import { Button } from "@/lib/ui/button";
import { CollapsingTop } from "@/lib/ui/collapsing-top";
import { instance, part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { EmptyState } from "@/lib/ui/empty-state";
import { PageHeader } from "@/lib/ui/page-header";
import { usePullToRefresh } from "@/lib/ui/pull-to-refresh";
import { useScrollHost } from "@/lib/ui/scroll-host";
import { TransportError } from "@/lib/ui/transport-error";
import { GuestLegalDoors } from "@/lib/ui2/legal-doors";
import { StanceRow } from "@/lib/ui2/stance-row";
import { TabBar, type Tab } from "@/lib/ui2/tab-bar";

const PAGE: DataNode = { path: "profileStances" };
const LIST = part(PAGE, "list");

/**
 * A row's node, keyed by the id of the person the row names — the lowercase
 * UUID the wire carries — so the key outlives a handle change (nodes.json
 * `profileStances.list.row`). A DELETED ACCOUNT is its own node,
 * `profileStances.list.redactedRow`, keyed by that same id. An address no
 * account fronts has no account id; it keeps a `row`, keyed by that address —
 * opaque, one per person.
 */
export function rowNode(opinion: HeldOpinionView): DataNode {
  const id = opinion.holder.actorId;
  if (opinion.holder.redacted && id !== null) return instance(LIST, "redactedRow", id);
  return instance(LIST, "row", id ?? opinion.holderId);
}

/**
 * The tab row (ProfileStances.jsx): the choice is named `Which direction`,
 * its tabs `Received` · `Given` on every page, the reader's own, another's
 * and a deleted account's — the figures' own words, no pronoun
 * (ProfileStances.md:9; jakob 2026-12-08).
 */
export const DIRECTION_TABS: readonly Tab<OpinionDirection>[] = [
  { id: "on", label: "Received" },
  { id: "by", label: "Given" },
];
export const DIRECTION_TABS_LABEL = "Which direction";

/**
 * The empty list's line, per tab: the figure's own noun at zero, in the empty
 * sheet's calm register, never the error colour (ProfileStances.md:35-39;
 * jakob 2026-12-08). A deleted account, which will give none again, says so
 * in the past on its Given tab.
 */
export function emptyLine(direction: OpinionDirection, whose: "own" | "other" | "deleted"): string {
  if (direction === "on") return "No opinions received yet.";
  return whose === "deleted" ? "This account gave no opinions." : "No opinions given yet.";
}

type Rows = { readonly direction: OpinionDirection; readonly rows: readonly HeldOpinionView[] };

/** What the page shows while its reader is on a legal page its doors opened (ProfileStances.md:63). */
type LeftOpinions = {
  readonly profile: Profile | null;
  readonly own: boolean;
  readonly direction: OpinionDirection;
  readonly listed: Rows | null;
};

export function OpinionsScreen({
  handle,
  from = null,
  tab = "on",
}: {
  /** The person whose page this is; null on the reader's own root (`/profile/opinions`). */
  handle: string | null;
  /** The `from` the profile itself was opened with, carried so its way back holds. */
  from?: string | null;
  /** The direction the page opens on. */
  tab?: OpinionDirection;
}) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const phase = useAuthPhase();
  const host = useScrollHost();

  const { returned, leave } = useLeftScreen<LeftOpinions>(`opinions:${handle ?? ""}`);
  const [profile, setProfile] = useState<Profile | null>(returned?.profile ?? null);
  const [own, setOwn] = useState(returned?.own ?? handle === null);
  const [notFound, setNotFound] = useState(false);
  const [direction, setDirection] = useState<OpinionDirection>(returned?.direction ?? tab);
  const [listed, setListed] = useState<Rows | null>(returned?.listed ?? null);
  const [loading, setLoading] = useState(returned?.listed == null);
  const [failed, setFailed] = useState(false);
  useHoldBeneathAsk(() => leave({ profile, own, direction, listed }));

  // Which read is the live one: a tab switched mid-read must not have the
  // previous tab's rows land on it.
  const request = useRef(0);

  const readRows = useCallback(
    async (userId: string, which: OpinionDirection) => {
      const asked = (request.current += 1);
      setLoading(true);
      setFailed(false);
      const outcome = await fetchProfileOpinions(client, userId, which);
      if (asked !== request.current) return;
      setLoading(false);
      if (outcome.kind === "success") setListed({ direction: which, rows: outcome.value });
      else setFailed(true);
    },
    [client],
  );

  // The direction rides in a ref too, written where it changes (the tab tap),
  // so a refresh reads the tab standing now without re-running the profile
  // read on every switch.
  const directionNow = useRef<OpinionDirection>(direction);

  const refresh = useCallback(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setFailed(false);
      const viewer = phase === "signedIn" ? await guard.run(() => fetchMe(client)) : null;
      const outcome =
        handle === null ? await guard.run(() => fetchMyProfile(client)) : await fetchProfileByHandle(client, handle);
      if (cancelled) return;
      if (outcome.kind !== "success") {
        setLoading(false);
        setFailed(true);
        return;
      }
      if (outcome.value === null) {
        setLoading(false);
        setNotFound(true);
        return;
      }
      const loaded = outcome.value;
      setNotFound(false);
      setProfile(loaded);
      const me = viewer?.kind === "success" ? viewer.value : null;
      setOwn(handle === null || (me !== null && me.id === loaded.id));
      void readRows(loaded.id, directionNow.current);
    })();
    return () => {
      cancelled = true;
      request.current += 1;
    };
  }, [client, guard, handle, phase, readRows]);

  // Back from a legal page the rows stand as they were left, and nothing is asked.
  const restored = useRef(returned?.listed != null);
  useEffect(() => {
    if (phase === "resolving") return;
    if (restored.current) {
      restored.current = false;
      return;
    }
    return refresh();
  }, [refresh, phase]);

  // THE PULL-DOWN AT THE TOP REFRESHES (ProfileStances.md:55; readme, the
  // pull-down on every full-screen scrolling root), through the first read.
  usePullToRefresh({ host, onPull: refresh });

  // A TAB TAP SWAPS THE LIST IN PLACE (ProfileStances.md:23-25) and writes the
  // direction into the address without a new history entry, so a way back to
  // the page lands on the tab it was left on (Next: the native History API
  // integrates with the router — linking-and-navigating.md).
  const onDirection = (next: OpinionDirection) => {
    if (next === direction) return;
    directionNow.current = next;
    setDirection(next);
    setListed(null);
    window.history.replaceState(null, "", opinionsHref(handle, next, from));
    if (profile !== null) void readRows(profile.id, next);
  };

  const deleted = profile?.displayName.status === "REDACTED";
  const whose = own ? "own" : deleted ? "deleted" : "other";
  // THE WAY BACK NAMES WHOSE PROFILE (ProfileStances.md:45-47): `Back to your
  // profile` from the reader's own, `Back to the profile` from another's —
  // returning it as it was opened, its own `from` and all.
  const back =
    handle === null
      ? { href: "/profile", label: "Back to your profile" }
      : {
          href: from === null ? `/u/${encodeURIComponent(handle)}` : `/u/${encodeURIComponent(handle)}?from=${encodeURIComponent(from)}`,
          label: own ? "Back to your profile" : "Back to the profile",
        };
  // THE READER IS NEVER A ROW ON THEIR OWN PAGE (ProfileStances.md:21; the
  // board's own page drops @sol's row): an opinion the reader holds on
  // themselves, on either tab, names the reader, who is the page.
  const rows =
    listed !== null && listed.direction === direction
      ? own && profile !== null
        ? listed.rows.filter((opinion) => opinion.holder.handle !== profile.handle)
        : listed.rows
      : null;
  // A deleted account's handle went with the rest (ProfileDeleted.md:11), so
  // its page is titled with what it holds alone.
  const title =
    profile === null ? undefined : deleted ? "Opinions" : `@${profile.handle} · Opinions`;
  // A ROW'S PERSON KEEPS THE PAGE'S ROOT (ProfileStances.md:51): the rows
  // carry the origin this page was opened with, chained (`opinions-route.ts`).
  const rowOrigin = opinionsOrigin(handle, direction, from);

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col pb-2">
      <CollapsingTop flush>
        {/* THE TAB ROW STANDS DIRECTLY UNDER THE BAR (ProfileStances.jsx): one
            block, so the collapsing region's own gap never opens between them. */}
        <div>
          <PageHeader
            node={part(PAGE, "header")}
            title={title}
            backHref={back.href}
            backScroll={false}
            backLabel={back.label}
            backTestId="opinions-back"
          />
          <TabBar
            tabs={DIRECTION_TABS}
            value={direction}
            ariaLabel={DIRECTION_TABS_LABEL}
            onSelect={onDirection}
            node={part(PAGE, "tabRow")}
            testId="opinions-tabs"
          />
        </div>
        {/* The last line of the collapsing top, for a guest (ProfileStances.md:61). */}
        <GuestLegalDoors
          node={part(PAGE, "legal")}
          place="top"
          onLeave={() => leave({ profile, own, direction, listed })}
        />
      </CollapsingTop>
      {notFound && (
        <p data-testid="opinions-not-found" className="px-4 py-2">
          This profile doesn&apos;t exist.
        </p>
      )}
      {loading && rows === null && !notFound && (
        <p role="status" aria-live="polite" data-testid="opinions-loading" className="px-4 py-2">
          Loading…
        </p>
      )}
      {failed && !loading && rows === null && (
        <div className="flex items-center gap-3 px-4 py-2">
          <TransportError testId="opinions-transport-error" />
          <Button testId="opinions-retry" variant="outline" size="sm" onClick={refresh}>
            Retry
          </Button>
        </div>
      )}
      {rows !== null && rows.length === 0 && profile !== null && (
        <div className="px-6 pt-2">
          <EmptyState
            title={emptyLine(direction, whose)}
            testId="opinions-empty"
            node={part(PAGE, "empty")}
          />
        </div>
      )}
      {rows !== null && rows.length > 0 && (
        <div className="flex flex-col pt-1" {...testAttributes(LIST)}>
          {rows.map((opinion, index) => (
            <StanceRow
              key={opinion.holderId}
              name={opinion.holder.name}
              handle={opinion.holder.handle}
              // THE DELETED ACCOUNT'S ROW OPENS ITS PAGE (ProfileStances.md:27)
              // by the route its account still answers to, never printed.
              opens={opinion.holder.door}
              src={opinion.holder.avatarUrl}
              redacted={opinion.holder.redacted}
              pair={opinion.pair}
              severed={opinion.severed}
              from={rowOrigin}
              node={rowNode(opinion)}
              testId={`opinions-row-${index + 1}`}
            />
          ))}
        </div>
      )}
    </main>
  );
}
