// A PAGE'S OWN READ, ASKED WITH A TOKEN THAT DIED IN HAND. The token's claim
// still reads good, so the gate sends it, and the server refuses it: the
// session was ended elsewhere, or the server came back under another seed
// (auth.md "Access token"). The read then has to go through the guard, or the
// page stands on its fault and its Retry sends the same dead token again.
//
// Asserted on the wire: the read is asked once more, with the token the
// refresh minted, or with none where the session has ended.

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

import { forgetThread } from "@/app/comments/thread-memory";
import { beginTrace, forgetTrace } from "@/lib/score/trace-session";
import { createTokenStore } from "@/lib/session/token-store";
import { ReferencePicker } from "@/lib/ui2/compose/reference-picker";
import { TagPicker } from "@/lib/ui2/compose/tag-picker";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { reelPost } from "@/test/reel";
import { fakeWriteSigner } from "@/test/registration";
import { PostEditRoute } from "./(app)/compose/post-edit-route";
import { CommentsSheet } from "./comments/comments-sheet";
import { PostView } from "./posts/[id]/post-view";
import { ReelView } from "./reel/[id]/reel-view";
import { TopicView } from "./topics/[name]/topic-view";
import { TraceView } from "./trace/[id]/trace-view";
import { ProfileScreen } from "./u/[handle]/profile-view";
import { OpinionsScreen } from "./u/[handle]/opinions/opinions-view";

// One router for the life of the file, as the app's is: a new one per render
// would run every effect that names it again, and send the read a second time
// with nobody having asked for it.
const router = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => router,
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const server = startMswServer();

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  forgetTrace();
  forgetThread();
});

type Ask = { readonly operation: string; readonly bearer: string | null };
/** An operation's data, by the operation's name. */
type Answers = Readonly<Record<string, Record<string, unknown>>>;

/**
 * A server on which the token in hand dies as `dying` is first asked: that
 * token is refused from then on, whatever carries it. Every other read gets an
 * error of its own unless `answers` holds its data, which leaves the surface on
 * faults this file does not look at.
 */
function serverWhere(dying: string, session: "lives" | "ended", answers: Answers): Ask[] {
  const asked: Ask[] = [];
  const dead = new Set<string | null>();
  let minted = 0;
  server.use(
    gqlLink.operation(({ operationName, request }) => {
      const operation = operationName ?? "";
      const bearer = request.headers.get("authorization");
      asked.push({ operation, bearer });
      if (operation === "RefreshSession") {
        minted += 1;
        return HttpResponse.json({
          data: {
            refreshSession:
              session === "lives"
                ? {
                    auth: { accessToken: `minted-${minted}`, refreshToken: `r-${minted}`, user: { id: "u1" } },
                    userErrors: [],
                  }
                : {
                    auth: null,
                    userErrors: [{ code: "REFRESH_TOKEN_INVALID", message: "revoked", field: null }],
                  },
          },
        });
      }
      if (operation === dying && dead.size === 0) dead.add(bearer);
      if (bearer !== null && dead.has(bearer)) {
        return HttpResponse.json({
          data: null,
          errors: [{ message: "authentication required", extensions: { code: "UNAUTHENTICATED" } }],
        });
      }
      if (operation in answers) return HttpResponse.json({ data: answers[operation] });
      return HttpResponse.json({ data: null, errors: [{ message: "no", extensions: { code: "INTERNAL" } }] });
    }),
  );
  return asked;
}

const keyed = () => fakeIdentityStore({ keyOnDevice: true });
const type = (name: string, value: string) =>
  fireEvent.change(screen.getByRole("searchbox", { name }), { target: { value } });

type Surface = {
  readonly page: string;
  /** The read whose failure leaves the reader on a fault. */
  readonly read: string;
  readonly answers?: Answers;
  readonly ui: () => ReactNode;
  readonly then?: () => void;
};

const TRACE = { targetId: "p1", kind: "post", origin: { kind: "feed" }, settling: false } as const;

const SURFACES: readonly Surface[] = [
  { page: "the post page", read: "PostDetail", ui: () => <PostView postId="p1" /> },
  {
    page: "the comments' first load",
    read: "PostComments",
    ui: () => (
      <CommentsSheet open onOpenChange={() => {}} onClosed={() => {}} post={reelPost("p1")} store={keyed()} />
    ),
  },
  { page: "the topic page", read: "HashtagDetail", ui: () => <TopicView name="rust" /> },
  { page: "a reel's cold link", read: "Feed", ui: () => <ReelView postId="p1" store={keyed()} /> },
  { page: "the trace, its viewer", read: "BorrowedView", ui: () => <TraceView address={TRACE} level={{ kind: "entry" }} /> },
  {
    page: "the trace, its paths",
    read: "FeedTrace",
    ui: () => {
      beginTrace("p1", null, "u1");
      return <TraceView address={TRACE} level={{ kind: "entry" }} />;
    },
  },
  {
    page: "the trace, its people",
    read: "TraceNodes",
    answers: { FeedTrace: { feedTrace: { __typename: "FeedTrace", score: 0.5, paths: [] } } },
    ui: () => {
      beginTrace("p1", null, "u1");
      return <TraceView address={TRACE} level={{ kind: "entry" }} />;
    },
  },
  { page: "the edit route", read: "PostDetail", ui: () => <PostEditRoute postId="p1" store={keyed()} /> },
  { page: "a person's page", read: "UserProfile", ui: () => <ProfileScreen handle="ada" store={keyed()} /> },
  { page: "a person's opinions", read: "UserProfile", ui: () => <OpinionsScreen handle="ada" /> },
  {
    page: "the reference picker",
    read: "ReferenceCandidates",
    ui: () => <ReferencePicker references={[]} onReferences={() => {}} onDone={() => {}} debounceMs={0} />,
    then: () => type("Cite something", "salt"),
  },
  {
    page: "the tag picker",
    read: "TagNames",
    ui: () => <TagPicker tags={[]} onTags={() => {}} onDone={() => {}} debounceMs={0} />,
    then: () => fireEvent.change(screen.getByRole("searchbox"), { target: { value: "salt" } }),
  },
];

function open(surface: Surface) {
  const store = createTokenStore();
  store.save({ accessToken: "held", refreshToken: "r", accountId: "u1" });
  renderWithProviders(surface.ui(), { store, writeSigner: fakeWriteSigner() });
  surface.then?.();
  return store;
}

describe("a read whose token died in hand", () => {
  it.each(SURFACES)("$page asks $read again with the refreshed token", async (surface) => {
    const asked = serverWhere(surface.read, "lives", surface.answers ?? {});
    open(surface);
    await waitFor(() => {
      const bearers = asked.filter((ask) => ask.operation === surface.read).map((ask) => ask.bearer);
      expect(bearers.length).toBeGreaterThan(1);
      expect(bearers[1]).toMatch(/^Bearer minted-/);
    });
  });

  it.each(SURFACES)("$page asks $read again as the visitor once the session has ended", async (surface) => {
    const asked = serverWhere(surface.read, "ended", surface.answers ?? {});
    const store = open(surface);
    await waitFor(() => {
      const bearers = asked.filter((ask) => ask.operation === surface.read).map((ask) => ask.bearer);
      expect(bearers.length).toBeGreaterThan(1);
      expect(bearers[1]).toBeNull();
    });
    expect(store.hasSession()).toBe(false);
  });
});
