// A TAB FOLLOWS THE BROWSER'S ACTIVE ACCOUNT (SignOutConfirm.md:73-81). As
// the reader comes back to the tab, or presses in it, it asks who is active.
// The account that opened it: the form goes on with what was typed. Another
// one: the tab opens where app-open lands for that account (SignIn.md:13), the
// form gone, and the press that was asked about does nothing.
//
// The gate in front of the shell decides it for every page at once, so each
// form here stands under that gate and nothing else is done for it.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { HttpResponse } from "msw/http";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ComposeRoute } from "@/app/(app)/compose/compose-route";
import { ComposeWizard } from "@/app/(app)/compose/wizard/wizard-view";
import { ChangeHandleView } from "@/app/(app)/settings/handle/change-handle-view";
import { ChangePasswordView } from "@/app/(app)/settings/password/change-password-view";
import { CommentEditor } from "@/app/posts/[id]/edit/comment-editor";
import { ReplyWizard } from "@/app/posts/[id]/reply/reply-wizard-view";
import { ProfileEditScreen } from "@/app/profile/edit/profile-edit-screen";
import { VerifyView } from "@/app/verify/verify-view";
import type { CommentView } from "@/lib/api/content-api";
import { composeDraftStore } from "@/lib/compose/draft-store";
import {
  AccountDeletionProvider,
  useAccountDeletion,
  type AccountDeletionStatus,
} from "@/lib/deletion/deletion-status";
import { listDidntSignRows } from "@/lib/didnt-sign/rows";
import { watchFreeze } from "@/lib/session/account-freeze";
import { readerState, settleReaderState } from "@/lib/session/reader-state";
import { tokenStore } from "@/lib/session/token-store";
import { AccountPreferencesSync } from "@/lib/settings/account-preferences-sync";
import { accountRead } from "@/test/account-read";
import { signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { byNode } from "@/test/data-node";
import { fakeIdentityStore } from "@/test/identity";
import { setsPageVisibility } from "@/test/media-env";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { viewerStagedWrites } from "@/test/staged-edits";

import { AccountFrozenGate } from "./account-frozen-gate";
import { AppShell } from "./shell";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }));
const place = vi.hoisted(() => ({ path: "/feed", search: "", listeners: new Set<() => void>() }));
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    place.listeners.add(listener);
    return () => void place.listeners.delete(listener);
  };
  return {
    useRouter: () => router,
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(
          subscribe,
          () => place.search,
          () => place.search,
        ),
      ),
    usePathname: () =>
      useSyncExternalStore(
        subscribe,
        () => place.path,
        () => place.path,
      ),
  };
});

const A = "acct-a";
const B = "acct-b";

/** The router's answer to a move: the page at `href` stands. */
function arrive(href: string) {
  const [path = "", search = ""] = href.split("?");
  act(() => {
    place.path = path;
    place.search = search;
    place.listeners.forEach((listener) => listener());
  });
}

const active = () => tokenStore.activeAccountId();
const words = (value: string | null) => ({ __typename: "ModeratedText", value, status: "NORMAL" });

const POST = {
  __typename: "Post",
  id: "p1",
  title: words("Old title"),
  description: words(null),
  content: words("Old body"),
  attachments: [],
  attachmentsStatus: "NORMAL",
  author: { __typename: "User", id: "u1", handle: "sol" },
  createdAt: "2026-08-12T10:00:00Z",
  updatedAt: "2026-08-12T10:00:00Z",
  landing: { __typename: "Landing", state: "LANDED" },
  moderationStatus: "NORMAL",
  removal: null,
  genesisRecordId: "rec-genesis",
  license: { __typename: "License", attribution: 0, provenance: 0 },
  sensitiveSelfMark: false,
  sensitiveReason: null,
  topics: [],
  references: [],
  comments: {
    __typename: "CommentConnection",
    totalCount: 0,
    edges: [],
    pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
  },
};

const server = startMswServer(
  viewerStagedWrites(),
  // The session refreshed is the one whose token is sent.
  gqlLink.mutation("RefreshSession", ({ variables }) => {
    const id = String((variables.input as { refreshToken: string }).refreshToken).replace(/^refresh-/, "");
    return HttpResponse.json({
      data: {
        refreshSession: {
          __typename: "AuthPayload",
          auth: {
            __typename: "AuthSession",
            accessToken: `access-${id}`,
            refreshToken: `refresh-${id}`,
            user: { __typename: "User", id },
          },
          userErrors: [],
        },
      },
    });
  }),
  gqlLink.query("AccountDeletion", () =>
    HttpResponse.json({
      data: {
        me: { __typename: "User", id: active(), accountFreeze: null, deletionPath: "BY_LINK", accountDeletion: null },
      },
    }),
  ),
  gqlLink.query("SettingsAccount", () =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: active(),
          handle: "sol",
          email: "sol@solferreira.art",
          emailVerified: true,
          accountState: "MEMBER",
          actorPubkey: "pk",
          passwordChangedAt: null,
          keyBackupCreatedAt: null,
          pendingEmailChange: null,
          preferences: null,
          sessions: [],
        },
      },
    }),
  ),
  gqlLink.query("MyProfile", () =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: active(),
          handle: "sol",
          displayName: words("Sol"),
          bio: words("Old bio"),
          websiteUrl: words(null),
          avatar: null,
        },
      },
    }),
  ),
  gqlLink.query("CommentSelfMark", ({ variables }) =>
    HttpResponse.json({
      data: { comment: { __typename: "Comment", id: variables.id, sensitiveSelfMark: false, sensitiveReason: null } },
    }),
  ),
  gqlLink.query("TagNames", () =>
    HttpResponse.json({ data: { search: { __typename: "SearchConnection", edges: [] } } }),
  ),
  gqlLink.query("Me", () =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: active(),
          handle: "sol",
          displayName: words("Sol"),
          actorPubkey: null,
          accountState: "MEMBER",
          hasReciprocated: true,
          vouchBackDismissed: false,
          invitedBy: null,
          preferences: null,
        },
      },
    }),
  ),
  gqlLink.query("PostDetail", () => HttpResponse.json({ data: { post: POST } })),
  gqlLink.query("PostBacking", () =>
    HttpResponse.json({ data: { post: { __typename: "Post", id: "p1", viewerBacking: null } } }),
  ),
  // No act here is answered: what matters is whether it left, and as whom.
  ...["PreparePostEdit", "PrepareComment", "PrepareTag", "PrepareProfileUpdate", "ChangeHandle", "ChangePassword", "ResendVerificationEmail"].map(
    (operation) => gqlLink.mutation(operation, () => HttpResponse.error()),
  ),
);

/** Every mutation this tab sent, the session's own refresh aside. */
let sent: { readonly operation: string; readonly body: string; readonly as: string | null }[] = [];
beforeEach(async () => {
  sent = [];
  globalThis.indexedDB = new IDBFactory();
  Object.values(router).forEach((call) => call.mockReset());
  tokenStore.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  const listener = ({ request }: { request: Request }) => {
    void request
      .clone()
      .text()
      .then((body) => {
        const { operationName, query } = JSON.parse(body) as { operationName?: string; query?: string };
        if (!/^\s*mutation\b/m.test(query ?? "") || operationName === "RefreshSession") return;
        sent.push({ operation: String(operationName), body, as: request.headers.get("authorization") });
      })
      .catch(() => {});
  };
  server.events.on("request:start", listener);
  // A wizard's stages ride history entries, and jsdom's history outlives a test.
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.history.replaceState(null, "");
  return () => server.events.removeListener("request:start", listener);
});
afterEach(() => tokenStore.clear());

const settle = (ms = 60) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const type = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });

/** A whole press, as a pointer makes one: what leaves the page under it hears no more. */
function press(target: Element) {
  for (const step of [fireEvent.pointerDown, fireEvent.mouseDown, fireEvent.pointerUp, fireEvent.mouseUp, fireEvent.click]) {
    if (target.isConnected) step(target);
  }
}

type Form = {
  readonly name: string;
  readonly path: string;
  /** The address's query, where the page reads one. */
  readonly query?: string;
  readonly page: () => ReactNode;
  /** Types into the form and leaves it one press from its act. */
  readonly fill: () => Promise<void>;
  readonly typed: string;
  /** What the reader left stands. */
  readonly stands: () => void;
  readonly commit: () => HTMLElement;
  readonly sends: string;
  /** Closed by a switch as its Close closes it, so its act is asked for again. */
  readonly dialog?: true;
};

const COMMENT = {
  __typename: "Comment",
  id: "c1",
  content: words("The same headland."),
  attachments: [],
  attachmentsStatus: "NORMAL",
  sensitiveSelfMark: false,
  sensitiveReason: null,
  topics: [],
  referenceCount: 0,
  landing: { __typename: "Landing", state: "LANDED" },
  license: { __typename: "License", attribution: 0, provenance: 0 },
} as unknown as CommentView;

const nothing = () => {};

const FORMS: readonly Form[] = [
  {
    name: "a reply at its seal",
    path: "/posts/p1",
    page: () => (
      <ReplyWizard
        target={{
          id: "p1",
          kind: "post",
          label: "The long way home",
          authorHandle: "ada",
          authorName: "Ada",
          avatarUrl: null,
          snippet: "The light.",
        }}
        store={fakeIdentityStore({ keyOnDevice: true })}
        onLeave={nothing}
        onSigned={nothing}
      />
    ),
    fill: async () => {
      type("reply-words", "typed as the first account");
      fireEvent.click(screen.getByTestId("reply-next"));
      await screen.findByTestId("reply-seal");
    },
    typed: "typed as the first account",
    stands: () => expect(screen.getByTestId("reply-seal")).toBeInTheDocument(),
    commit: () => screen.getByTestId("reply-sign"),
    sends: "PrepareComment",
  },
  {
    name: "a comment's edit that adds a tag alone",
    path: "/posts/p1",
    page: () => (
      <CommentEditor
        store={fakeIdentityStore({ keyOnDevice: true })}
        comment={COMMENT}
        parentId={null}
        postId="p1"
        targetLabel="The long way home"
        onLeave={nothing}
        onSigned={nothing}
        onRemoved={nothing}
      />
    ),
    fill: async () => {
      fireEvent.click(await screen.findByTestId("commentEdit.tags.add"));
      fireEvent.change(await screen.findByRole("searchbox", { name: "Name a tag" }), { target: { value: "tidepools" } });
      fireEvent.click(await screen.findByTestId(byNode("tagPicker.tag", "tidepools")));
      fireEvent.click(screen.getByTestId(byNode("tagPicker.done")));
      await waitFor(() => expect(screen.getByTestId("commentEdit.sign")).toBeEnabled());
    },
    typed: "tidepools",
    stands: () => expect(document.body).toHaveTextContent("tidepools"),
    commit: () => screen.getByTestId("commentEdit.sign"),
    sends: "PrepareTag",
  },
  {
    name: "the handle's dialog",
    path: "/settings/handle",
    page: () => <ChangeHandleView />,
    fill: async () => {
      type("changeHandle.handle.input", "newsol");
      fireEvent.click(screen.getByTestId("changeHandle.commit.action"));
      await screen.findByTestId("changeHandle.dialog.change");
    },
    typed: "newsol",
    stands: () => expect(screen.getByTestId("changeHandle.handle.input")).toHaveValue("newsol"),
    commit: () =>
      screen.queryByTestId("changeHandle.dialog.change") ?? screen.getByTestId("changeHandle.commit.action"),
    sends: "ChangeHandle",
    dialog: true,
  },
  {
    name: "the profile's edit",
    path: "/profile/edit",
    page: () => <ProfileEditScreen store={fakeIdentityStore({ keyOnDevice: true })} />,
    fill: async () => {
      await waitFor(() => expect(screen.getByTestId("profileEdit.name.input")).toHaveValue("Sol"));
      type("profileEdit.name.input", "Sol of the first");
    },
    typed: "Sol of the first",
    stands: () => expect(screen.getByTestId("profileEdit.name.input")).toHaveValue("Sol of the first"),
    commit: () => screen.getByTestId("profileEdit.save"),
    sends: "PrepareProfileUpdate",
  },
  {
    name: "the password's form",
    path: "/settings/password",
    page: () => <ChangePasswordView />,
    fill: async () => {
      type("changePassword.current.input", "the first account's own");
      type("changePassword.password.input", "a fresh strong password");
      type("changePassword.confirm.input", "a fresh strong password");
    },
    typed: "a fresh strong password",
    stands: () => expect(screen.getByTestId("changePassword.password.input")).toHaveValue("a fresh strong password"),
    commit: () => screen.getByTestId("changePassword.commit.action"),
    sends: "ChangePassword",
  },
  {
    // The door in front of it waits for the reader's account to be read, which
    // a change of account starts anew.
    name: "a post's edit",
    path: "/compose",
    query: "post=p1",
    page: () => (
      <>
        <AccountPreferencesSync />
        <ComposeRoute store={fakeIdentityStore({ keyOnDevice: true })} />
      </>
    ),
    fill: async () => {
      fireEvent.change(await screen.findByTestId("postEdit.title.input"), {
        target: { value: "titled by the first account" },
      });
    },
    typed: "titled by the first account",
    stands: () => expect(screen.getByTestId("postEdit.title.input")).toHaveValue("titled by the first account"),
    commit: () => screen.getByTestId("postEdit.sign"),
    sends: "PreparePostEdit",
  },
];

/** The address a form opens at. */
const addressOf = (form: Pick<Form, "path" | "query">) =>
  form.query === undefined ? form.path : `${form.path}?${form.query}`;

/** The app in front of `page`, which stands at `path`; every other address shows its own name. */
function App({ path, children }: { path: string; children: ReactNode }) {
  return (
    <AccountDeletionProvider>
      <AccountFrozenGate>
        <AppShell>
          <Routes path={path}>{children}</Routes>
        </AppShell>
      </AccountFrozenGate>
    </AccountDeletionProvider>
  );
}

const pressed = vi.fn();
function Routes({ path, children }: { path: string; children: ReactNode }) {
  const at = usePathname();
  return at === path ? (
    <div data-testid="the-form">{children}</div>
  ) : (
    <button data-testid="elsewhere" onClick={pressed}>
      {at}
    </button>
  );
}

async function open(form: Pick<Form, "path" | "query" | "page" | "fill">) {
  pressed.mockReset();
  arrive(addressOf(form));
  renderWithProviders(<App path={form.path}>{form.page()}</App>, { store: tokenStore, writeSigner: fakeWriteSigner() });
  await screen.findByTestId("the-form");
  await form.fill();
  await settle();
  expect(sent).toEqual([]);
}

const RETURNS: readonly (readonly [string, () => void])[] = [
  [
    "is shown again",
    () =>
      act(() => {
        setsPageVisibility("hidden");
        setsPageVisibility("visible");
      }),
  ],
  ["gains focus", () => void fireEvent.focus(window)],
];

/** Whether anything typed is on the page, in a field or drawn. */
function pageHolds(typed: string): boolean {
  const fields = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")];
  return fields.some((field) => field.value.includes(typed)) || (document.body.textContent ?? "").includes(typed);
}

/** The tab opens where app-open lands for `B`, and nothing of the form is left anywhere. */
async function landsAsB(form: Pick<Form, "path" | "query" | "typed">) {
  expect(router.replace).toHaveBeenCalledWith("/");
  expect(screen.queryByTestId("the-form")).toBeNull();
  expect(pageHolds(form.typed)).toBe(false);
  arrive("/");
  expect(screen.getByTestId("elsewhere")).toHaveTextContent("/");
  await settle();
  expect(sent).toEqual([]);
  expect(router.replace).toHaveBeenCalledTimes(1);
  // The tab stands as B: nothing it holds is A's any more.
  expect(tokenStore.activeAccountId()).toBe(B);
  expect(tokenStore.accessToken()).not.toBe(`access-${A}`);
  expect(await listDidntSignRows(B)).toEqual([]);
  // The form opened again is B's own, and empty.
  arrive(addressOf(form));
  expect(await screen.findByTestId("the-form")).toBeInTheDocument();
  expect(pageHolds(form.typed)).toBe(false);
  fireEvent.focus(window);
  expect(router.replace).toHaveBeenCalledTimes(1);
}

describe.each(FORMS.map((form) => [form.name, form] as const))("%s", (_name, form) => {
  it.each(RETURNS)("goes, the tab landing, once another account is active and it %s", async (_how, comesBack) => {
    await open(form);
    switchInAnotherTab(B);
    expect(router.replace).not.toHaveBeenCalled();
    comesBack();
    await landsAsB(form);
  });

  it("goes at a press, which does nothing, once this tab has heard of another account", async () => {
    await open(form);
    switchInAnotherTab(B);
    press(form.commit());
    await landsAsB(form);
  });

  it("goes at a press, which does nothing, before this tab has heard of another account", async () => {
    await open(form);
    writeFromAnotherTab(B);
    press(form.commit());
    await landsAsB(form);
  });

  it.each(RETURNS)("goes on with what was typed once its opener is active again and the tab %s", async (_how, comesBack) => {
    await open(form);
    switchInAnotherTab(B);
    switchInAnotherTab(A);
    comesBack();
    form.stands();
    expect(router.replace).not.toHaveBeenCalled();
    press(form.commit());
    if (form.dialog) press(form.commit());
    await waitFor(() => expect(sent.map((one) => one.operation)).toContain(form.sends));
    expect(router.replace).not.toHaveBeenCalled();
    expect(sent[0]?.body).toContain(form.typed);
    expect(sent[0]?.as).toBe(`Bearer access-${A}`);
  });

  it("sends its act at a press while its opener stays active, a refreshed token included", async () => {
    await open(form);
    tokenStore.save({ accessToken: "access-a-2", refreshToken: "refresh-a-2", accountId: A });
    fireEvent.focus(window);
    form.stands();
    press(form.commit());
    await waitFor(() => expect(sent.map((one) => one.operation)).toContain(form.sends));
    expect(sent[0]?.as).toBe("Bearer access-a-2");
    expect(router.replace).not.toHaveBeenCalled();
  });
});

/** The post's edit and the wizard behind the door that reads whose the tab is, over the real sync. */
const composeAt = (query?: string) => ({
  path: "/compose",
  query,
  page: () => (
    <>
      <AccountPreferencesSync />
      <ComposeRoute store={fakeIdentityStore({ keyOnDevice: true })} />
    </>
  ),
});

/** Who answers the account read as an applicant; everyone else is a member. */
const applicantIs = (applicant: string) =>
  gqlLink.query("Me", () =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: active(),
          handle: "sol",
          displayName: words("Sol"),
          actorPubkey: null,
          accountState: active() === applicant ? "APPLICANT" : "MEMBER",
          hasReciprocated: true,
          vouchBackDismissed: false,
          invitedBy: null,
          preferences: null,
        },
      },
    }),
  );

// ApplicantFeed.md:49 is told to the applicant it is about: another account's
// state is never taken for the opener's, however soon the opener is back.
describe("the other account is an applicant", () => {
  it("a_members_post_edit_stands_as_typed_once_its_member_is_back", async () => {
    server.use(applicantIs(B));
    const form = FORMS.find((one) => one.name === "a post's edit")!;
    await open(form);
    switchInAnotherTab(B);
    await waitFor(() => expect(readerState().accountState).toBe("APPLICANT"));
    switchInAnotherTab(A);
    form.stands();
    await settle();
    form.stands();
    expect(screen.queryByTestId("carried-snackbar")).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("a_members_wizard_is_neither_told_nor_sent_away_and_is_there_again", async () => {
    server.use(applicantIs(B));
    await open({ ...composeAt(), fill: async () => void (await screen.findByTestId("wizard-to-words")) });
    switchInAnotherTab(B);
    await waitFor(() => expect(readerState().accountState).toBe("APPLICANT"));
    switchInAnotherTab(A);
    expect(await screen.findByTestId("wizard-to-words")).toBeInTheDocument();
    await settle();
    expect(screen.queryByTestId("carried-snackbar")).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it.each([undefined, "post=p1"])("an_applicant_who_opened_the_tab_is_still_told_and_sent_away_at_?%s", async (query) => {
    server.use(applicantIs(A));
    await open({ ...composeAt(query), fill: async () => {} });
    await waitFor(() => expect(router.replace.mock.calls).toEqual([["/"]]));
    expect(screen.getByTestId("carried-snackbar")).toHaveTextContent("You can post once you're in.");
    expect(screen.queryByTestId("wizard-to-words")).toBeNull();
    expect(screen.queryByTestId("postEdit.title.input")).toBeNull();
  });
});

// SignOutConfirm.md:75: the active account is the tab's own, so a form that
// came to stand while another one was active is the tab's own too.
describe("a form that comes to stand while another account is active", () => {
  /** A's tab, its form opened only once B is active; nobody has come back to the tab yet. */
  async function openWhileAway(
    { path, query, page }: Pick<Form, "path" | "query" | "page">,
    writeSigner = fakeWriteSigner(),
  ) {
    pressed.mockReset();
    arrive("/feed");
    renderWithProviders(<App path={path}>{page()}</App>, { store: tokenStore, writeSigner });
    await screen.findByTestId("elsewhere");
    switchInAnotherTab(B);
    arrive(addressOf({ path, query }));
    await screen.findByTestId("the-form");
    await settle();
  }
  const signsAsA = async (operation: string, typed: string) => {
    await waitFor(() => expect(sent.map((one) => one.operation)).toContain(operation));
    expect(sent[0]?.as).toBe(`Bearer access-${A}`);
    expect(sent[0]?.body).toContain(typed);
    expect(router.replace).not.toHaveBeenCalled();
  };

  it("a_posts_edit_is_read_and_prepared_as_the_tabs_own_account_once_it_is_back", async () => {
    const reads: (string | null)[] = [];
    server.use(
      gqlLink.query("PostDetail", ({ request }) => {
        reads.push(request.headers.get("authorization"));
        return HttpResponse.json({ data: { post: POST } });
      }),
    );
    await openWhileAway(composeAt("post=p1"));
    expect(reads).toEqual([]);
    switchInAnotherTab(A);
    const title = await screen.findByTestId("postEdit.title.input");
    expect(title).toHaveValue("Old title");
    expect(reads).toEqual([`Bearer access-${A}`]);
    fireEvent.change(title, { target: { value: "titled by the tab's own" } });
    press(screen.getByTestId("postEdit.sign"));
    await signsAsA("PreparePostEdit", "titled by the tab's own");
  });

  /** Each account's own profile, by who asks. */
  const ownProfile = (asked: (string | null)[]) =>
    gqlLink.query("MyProfile", () => {
      asked.push(active());
      return HttpResponse.json({
        data: {
          me: {
            __typename: "User",
            id: active(),
            handle: "sol",
            displayName: words(`Name of ${active()}`),
            bio: words(`Bio of ${active()}`),
            websiteUrl: words(null),
            avatar: null,
          },
        },
      });
    });
  const PROFILE = FORMS.find((one) => one.name === "the profile's edit")!;

  it("a_profiles_edit_holds_and_prepares_the_tabs_own_profile_once_it_is_back", async () => {
    const asked: (string | null)[] = [];
    server.use(ownProfile(asked));
    await openWhileAway(PROFILE);
    expect(screen.queryByTestId("profileEdit.name.input")).toBeNull();
    expect(asked).toEqual([]);
    switchInAnotherTab(A);
    expect(await screen.findByTestId("profileEdit.name.input")).toHaveValue(`Name of ${A}`);
    expect(screen.getByTestId("profileEdit.bio.input")).toHaveValue(`Bio of ${A}`);
    expect(pageHolds(`Name of ${B}`)).toBe(false);
    type("profileEdit.name.input", "Named by the tab's own");
    press(screen.getByTestId("profileEdit.save"));
    await signsAsA("PrepareProfileUpdate", "Named by the tab's own");
  });

  it("where_the_tabs_own_profile_stands_is_asked_once_it_is_back", async () => {
    const asked: (string | null)[] = [];
    server.use(
      ownProfile([]),
      gqlLink.query("MyProfileStanding", () => {
        asked.push(active());
        const landing = { __typename: "Landing", state: "PENDING" };
        return HttpResponse.json({ data: { me: { __typename: "User", id: active(), landing } } });
      }),
    );
    await openWhileAway({
      ...PROFILE,
      page: () => (
        <>
          <AccountPreferencesSync />
          {PROFILE.page()}
        </>
      ),
    });
    expect(asked).toEqual([]);
    switchInAnotherTab(A);
    expect(await screen.findByTestId("profileEdit.settling.line")).toBeInTheDocument();
    expect(new Set(asked)).toEqual(new Set([A]));
  });

  // The key asked after is the tab's own account's, never that of whoever was
  // active as the form came to stand.
  it.each([
    ["has_no_key_here", (account: string | null) => account === A],
    ["has_a_key_here_too", () => true],
  ])("a_profiles_edit_signs_with_the_tabs_own_key_where_the_other_account_%s", async (_how, keyOf) => {
    const me = accountRead(() => "MEMBER");
    const asked: (string | null)[] = [];
    const write = { id: "w1", family: "REGISTRATION", canonicalProposal: "cHJvcG9zYWw=", gcAfterEpochs: 8 };
    server.use(
      me.handler,
      ownProfile(asked),
      gqlLink.mutation("PrepareProfileUpdate", () =>
        HttpResponse.json({
          data: {
            prepareProfileUpdate: {
              __typename: "PreparePayload",
              writes: [{ __typename: "PreparedWrite", ...write }],
              userErrors: [],
            },
          },
        }),
      ),
    );
    const signer = fakeWriteSigner();
    const store = fakeIdentityStore({ keyOf });
    await openWhileAway({ path: PROFILE.path, page: () => <ProfileEditScreen store={store} /> }, signer);
    // What it shows while it waits.
    expect(screen.getByTestId("profile-edit-loading")).toHaveTextContent("Loading…");
    expect(asked).toEqual([]);
    expect(me.asked).toEqual([]);
    switchInAnotherTab(A);
    await screen.findByTestId("profileEdit.name.input");
    type("profileEdit.name.input", "Named by the tab's own");
    press(screen.getByTestId("profileEdit.save"));
    press(await screen.findByTestId("profile-edit-seal-sign"));
    await settle();
    expect(screen.queryByTestId("profile-edit-seal-key-absent")).toBeNull();
    await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
    expect(new Set(me.asked)).toEqual(new Set([A]));
  });
});

// SignOutConfirm.md:75, the plain case beside the ones above.
it("a_profiles_edit_that_stood_in_its_own_turn_is_never_taken_down_by_a_switch", async () => {
  const form = FORMS.find((one) => one.name === "the profile's edit")!;
  await open(form);
  const field = screen.getByTestId("profileEdit.name.input");
  switchInAnotherTab(B);
  await settle();
  expect(screen.getByTestId("profileEdit.name.input")).toBe(field);
  form.stands();
  switchInAnotherTab(A);
  await settle();
  expect(screen.getByTestId("profileEdit.name.input")).toBe(field);
  form.stands();
});

// Profile.md:131: the hold is the reader's own last change's, "never at whether
// their Registration has landed". An applicant's profile reads PENDING until
// then, and may say so before the account's own state is read.
describe("where the profile stands, answered before the account's own state is read", () => {
  const EDIT = FORMS.find((one) => one.name === "the profile's edit")!;
  const standing = { state: "LANDED", asked: 0 };
  /** A's profile edit opened over the app's one account read, a name typed. */
  async function openOver(me: ReturnType<typeof accountRead>, before: () => Promise<void> = async () => {}) {
    standing.state = "LANDED";
    standing.asked = 0;
    server.use(
      me.handler,
      gqlLink.query("MyProfileStanding", () => {
        standing.asked += 1;
        const landing = { __typename: "Landing", state: standing.state };
        return HttpResponse.json({ data: { me: { __typename: "User", id: active(), landing } } });
      }),
    );
    arrive("/feed");
    renderWithProviders(
      <>
        <AccountPreferencesSync />
        <App path={EDIT.path}>{EDIT.page()}</App>
      </>,
      { store: tokenStore, writeSigner: fakeWriteSigner() },
    );
    await screen.findByTestId("elsewhere");
    await before();
    arrive(EDIT.path);
    await EDIT.fill();
  }
  const readFor = (account: string, state: string) =>
    waitFor(() => expect(readerState()).toEqual({ settled: true, account, accountState: state }));
  /** Another tab to B and back to A, whose own state is read only after everything else was answered. */
  async function awayAndBackReadLate(me: ReturnType<typeof accountRead>, state: "APPLICANT" | "MEMBER") {
    switchInAnotherTab(B);
    await readFor(B, "MEMBER");
    await settle();
    me.hold();
    standing.state = "PENDING";
    switchInAnotherTab(A);
    await settle(120);
    act(() => me.answer());
    await readFor(A, state);
    await settle();
  }
  const notHeld = () => {
    expect(screen.queryByTestId("profileEdit.settling.line")).toBeNull();
    expect(screen.getByTestId("profileEdit.save")).toBeEnabled();
    EDIT.stands();
  };

  it("never_holds_an_applicants_edit_once_its_account_is_back", async () => {
    const me = accountRead((account) => (account === A ? "APPLICANT" : "MEMBER"));
    await openOver(me, () => readFor(A, "APPLICANT"));
    await awayAndBackReadLate(me, "APPLICANT");
    notHeld();
  });

  it("never_holds_an_applicants_edit_opened_by_its_address", async () => {
    const me = accountRead(() => "APPLICANT");
    me.hold();
    await openOver(me, async () => void (standing.state = "PENDING"));
    await settle();
    act(() => me.answer());
    await readFor(A, "APPLICANT");
    await settle();
    notHeld();
  });

  // No answer says neither that the reader is a member nor an applicant.
  it("never_holds_an_edit_whose_account_was_not_read", async () => {
    const me = accountRead(() => "APPLICANT");
    await openOver(me, async () => {
      standing.state = "PENDING";
      await readFor(A, "APPLICANT");
      act(() => settleReaderState(null, A));
    });
    await settle();
    notHeld();
  });

  it("holds_a_members_edit_whose_change_is_settling_once_its_account_is_back", async () => {
    const me = accountRead(() => "MEMBER");
    await openOver(me, () => readFor(A, "MEMBER"));
    await waitFor(() => expect(standing.asked).toBe(1));
    notHeld();
    await awayAndBackReadLate(me, "MEMBER");
    expect(await screen.findByTestId("profileEdit.settling.line")).toBeInTheDocument();
    expect(screen.getByTestId("profileEdit.save")).toBeDisabled();
    EDIT.stands();
  });
});

const PASSWORD = FORMS[4]!;

describe("what counts as a press", () => {
  it.each<readonly [string, () => boolean]>([
    ["a click no pointer made", () => fireEvent.click(PASSWORD.commit())],
    ["a key", () => fireEvent.keyDown(screen.getByTestId("changePassword.confirm.input"), { key: "Enter" })],
    ["a form sent by the keyboard of a phone", () => fireEvent.submit(PASSWORD.commit().closest("form")!)],
  ])("%s is asked about before the control hears it", async (_what, made) => {
    await open(PASSWORD);
    writeFromAnotherTab(B);
    expect(made()).toBe(false);
    await landsAsB(PASSWORD);
  });

  // The finger still lies where the form's button was when the next page stands.
  it("the_end_of_the_press_that_landed_presses_nothing_on_the_page_it_landed_on", async () => {
    await open(PASSWORD);
    writeFromAnotherTab(B);
    fireEvent.pointerDown(PASSWORD.commit());
    expect(router.replace).toHaveBeenCalledWith("/");
    arrive("/");
    arrive("/feed");
    fireEvent.click(screen.getByTestId("elsewhere"));
    expect(pressed).not.toHaveBeenCalled();
    press(screen.getByTestId("elsewhere"));
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it("a_key_held_down_stays_stopped_until_it_is_let_go", async () => {
    await open(PASSWORD);
    writeFromAnotherTab(B);
    fireEvent.keyDown(screen.getByTestId("changePassword.confirm.input"), { key: "Enter" });
    arrive("/");
    arrive("/feed");
    const next = screen.getByTestId("elsewhere");
    expect(fireEvent.keyDown(next, { key: "Enter", repeat: true })).toBe(false);
    expect(fireEvent.keyDown(next, { key: "Enter", repeat: true })).toBe(false);
    expect(fireEvent.keyUp(next, { key: "Enter" })).toBe(false);
    expect(fireEvent.keyDown(next, { key: "Enter" })).toBe(true);
    expect(fireEvent.keyUp(next, { key: "Enter" })).toBe(true);
  });

  it.each([
    ["mousedown", fireEvent.mouseDown],
    ["keyup", fireEvent.keyUp],
  ] as const)("a %s that comes first is asked about before the control hears it", async (kind, made) => {
    await open(PASSWORD);
    const field = screen.getByTestId("changePassword.confirm.input");
    const heard = vi.fn();
    field.addEventListener(kind, heard);
    expect(made(field)).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
    writeFromAnotherTab(B);
    expect(made(field)).toBe(false);
    expect(heard).toHaveBeenCalledTimes(1);
    await landsAsB(PASSWORD);
  });
});

describe("the tab's landing", () => {
  it("nothing_typed_as_the_first_account_is_kept_as_the_second_accounts_draft", async () => {
    await open({
      path: "/compose",
      page: () => <ComposeWizard store={fakeIdentityStore({ keyOnDevice: true })} />,
      fill: async () => {
        fireEvent.click(await screen.findByTestId("wizard-to-words"));
        type("wizard-words", "typed as the first account");
        await settle(300);
      },
    });
    writeFromAnotherTab(B);
    const field = screen.getByTestId("wizard-words");
    if (fireEvent.keyDown(field, { key: "x" })) type("wizard-words", "typed as the first account, and x");
    await settle(300);
    expect(await composeDraftStore.load()).toBeNull();
    await landsAsB({ path: "/compose", typed: "typed as the first account" });
    // It waits where it was kept, for the account that typed it.
    switchInAnotherTab(A);
    expect((await composeDraftStore.load())?.words).toBe("typed as the first account");
  });

  // A wizard closed on a later stage takes its history entries back, and that
  // step discards a navigation still on its way (`stage-history.ts`).
  it("is_asked_for_again_when_the_browser_steps_back_before_it_has_arrived", async () => {
    await open(PASSWORD);
    switchInAnotherTab(B);
    fireEvent.focus(window);
    expect(router.replace).toHaveBeenCalledTimes(1);
    act(() => void window.dispatchEvent(new PopStateEvent("popstate")));
    expect(router.replace.mock.calls).toEqual([["/"], ["/"]]);
    arrive("/");
    act(() => void window.dispatchEvent(new PopStateEvent("popstate")));
    expect(router.replace).toHaveBeenCalledTimes(2);
  });

  it("waits_for_the_reader_while_the_tab_is_in_the_background", async () => {
    await open(PASSWORD);
    switchInAnotherTab(B);
    act(() => setsPageVisibility("hidden"));
    expect(router.replace).not.toHaveBeenCalled();
    PASSWORD.stands();
  });
});

describe("where the tab follows without landing", () => {
  const link = { page: () => <input data-testid="field" />, fill: async () => void type("field", "typed") };

  // No account opened these: the way in, and a mailed link's own page.
  it.each(["/", "/login", "/join", "/join/0b8c8a2e", "/reset", "/delete-account"])(
    "%s stands whoever is active, and what opens from it is the new account's",
    async (path) => {
      await open({ path, ...link });
      switchInAnotherTab(B);
      fireEvent.focus(window);
      press(screen.getByTestId("field"));
      expect(screen.getByTestId("field")).toHaveValue("typed");
      arrive("/feed");
      press(screen.getByTestId("elsewhere"));
      expect(pressed).toHaveBeenCalledTimes(1);
      expect(router.replace).not.toHaveBeenCalled();
    },
  );

  it("a_sign_in_taken_in_this_tab_lands_by_itself_alone", async () => {
    await open({ path: "/login", ...link });
    act(() => tokenStore.save({ accessToken: `access-${B}`, refreshToken: `refresh-${B}`, accountId: B }));
    arrive("/feed");
    press(screen.getByTestId("elsewhere"));
    expect(pressed).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("a_guests_page_is_the_account_s_that_signs_in_first", async () => {
    tokenStore.clear();
    await open({ path: "/posts/p1", ...link });
    switchInAnotherTab(A);
    press(screen.getByTestId("field"));
    expect(router.replace).not.toHaveBeenCalled();
    switchInAnotherTab(B);
    press(screen.getByTestId("field"));
    expect(router.replace).toHaveBeenCalledWith("/");
  });

  // Not part of the ruling: a public page stays as it always has, and the
  // account that comes after a sign-out is another one all the same.
  it("a_sign_out_elsewhere_moves_nothing_until_another_account_is_active", async () => {
    await open({ path: "/posts/p1", ...link });
    signOutInAnotherTab();
    fireEvent.focus(window);
    press(screen.getByTestId("field"));
    expect(screen.getByTestId("field")).toHaveValue("typed");
    expect(router.replace).not.toHaveBeenCalled();
    switchInAnotherTab(B);
    fireEvent.focus(window);
    expect(router.replace).toHaveBeenCalledWith("/");
  });
});

const deletion = vi.fn<(status: AccountDeletionStatus) => void>();
/** The delete page as far as its answer goes, which may come once the page is gone. */
function DeletePage() {
  const status = useAccountDeletion();
  useEffect(() => deletion(status), [status]);
  return <input data-testid="field" />;
}

// A navigation newer than the one still on its way takes its place (Next's own
// router queue), so what the page that went still asks for can discard the
// landing. Only what is asked for last arrives, by `commits`.
describe("a landing whose navigation another one discards", () => {
  let pending: string | null = null;
  const go = (href: string) => {
    pending = href;
  };
  const commits = () => {
    const href = pending;
    pending = null;
    expect(href).not.toBeNull();
    arrive(href!);
  };
  beforeEach(() => {
    pending = null;
    router.push.mockImplementation(go);
    router.replace.mockImplementation(go);
  });

  const blank = () => {
    expect(screen.queryByTestId("the-form")).toBeNull();
    expect(screen.queryByTestId("elsewhere")).toBeNull();
  };
  const standsAt = (path: string) => expect(screen.getByTestId("elsewhere")).toHaveTextContent(path);
  /** The tab on its way to B's landing, the navigation still out. */
  const landing = async (form: Pick<Form, "path" | "page" | "fill"> = PASSWORD) => {
    await open(form);
    switchInAnotherTab(B);
    fireEvent.focus(window);
    expect(pending).toBe("/");
    blank();
  };

  it("lands_when_an_act_still_out_answers_with_its_own_way_on", async () => {
    let answers = () => {};
    const answered = new Promise<void>((resolve) => {
      answers = resolve;
    });
    server.use(
      gqlLink.mutation("ChangePassword", async () => {
        await answered;
        return HttpResponse.json({
          data: { changePassword: { __typename: "ChangePasswordPayload", ok: true, userErrors: [] } },
        });
      }),
    );
    await open(PASSWORD);
    press(PASSWORD.commit());
    await waitFor(() => expect(sent.map((one) => one.operation)).toEqual(["ChangePassword"]));
    switchInAnotherTab(B);
    fireEvent.focus(window);
    blank();
    answers();
    await waitFor(() => expect(pending).toBe("/settings?done=password"));
    commits();
    blank();
    expect(pending).toBe("/");
    commits();
    standsAt("/");
  });

  it.each([
    ["to_another_page", ["/posts/p1"]],
    ["that_changes_the_query_alone", ["/settings/password?done=1"]],
    ["one_after_another", ["/settings?done=password", "/settings", "/posts/p1?edited=1", "/posts/p1"]],
    ["to_a_page_of_no_account", ["/login"]],
    ["to_the_first_accounts_own_deletion", ["/settings/delete/pending"]],
  ] as const)("lands_after_a_late_move_%s", async (_how, moves) => {
    await landing();
    for (const href of moves) {
      act(() => router.push(href));
      commits();
      blank();
      expect(pending).toBe("/");
    }
    commits();
    standsAt("/");
    await settle();
    // Once for the switch and once for each arrival, and never again.
    expect(pending).toBeNull();
    expect(router.replace.mock.calls).toEqual([["/"], ...moves.map(() => ["/"])]);
  });

  it.each(RETURNS)("is_asked_for_again_when_the_tab_is_still_blank_and_%s", async (_how, comesBack) => {
    await landing();
    pending = null;
    comesBack();
    expect(pending).toBe("/");
    commits();
    standsAt("/");
    comesBack();
    expect(router.replace).toHaveBeenCalledTimes(2);
  });

  // With nobody signed in there is no account to land for, and the pages leave
  // by their own gates (`(app)/layout.tsx`, `deletion-status.tsx`).
  it("yields_once_nobody_is_signed_in", async () => {
    await landing();
    act(() => router.push("/settings"));
    signOutInAnotherTab();
    commits();
    standsAt("/settings");
    fireEvent.focus(window);
    expect(pending).toBeNull();
    expect(router.replace).toHaveBeenCalledTimes(1);
  });

  it("yields_to_the_way_out_of_a_deletion_that_left_nobody_signed_in", async () => {
    await landing({ path: "/settings/delete", page: () => <DeletePage />, fill: async () => void type("field", "typed") });
    signOutInAnotherTab();
    act(() => deletion.mock.lastCall![0].leaveDeleted(A));
    expect(pending).toBe("/feed");
    commits();
    standsAt("/feed");
    expect(screen.getByTestId("deletion-snackbar")).toHaveTextContent("Your account is deleted.");
    await settle();
    expect(pending).toBeNull();
  });

  it("stands_blank_before_the_frozen_screen_of_the_account_it_lands_for", async () => {
    server.use(
      gqlLink.query("AccountDeletion", () =>
        HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: active(),
              accountFreeze: active() === B ? "HOLD" : null,
              deletionPath: "BY_LINK",
              accountDeletion: null,
            },
          },
        }),
      ),
    );
    await open(PASSWORD);
    writeFromAnotherTab(B);
    act(() => watchFreeze().told(B, "HOLD"));
    fireEvent.focus(window);
    blank();
    expect(screen.queryByTestId("frozen.line")).toBeNull();
    commits();
    expect(await screen.findByTestId("frozen.line")).toBeInTheDocument();
    act(() => watchFreeze().told(B, null));
  });
});

describe("a verification link's page", () => {
  const LINK = {
    path: "/verify",
    page: () => <VerifyView />,
    fill: async () => void (await screen.findByTestId("verify.resend")),
  };

  it.each<readonly [string, () => void]>([
    ["once heard", () => switchInAnotherTab(B)],
    ["before it is heard", () => void writeFromAnotherTab(B)],
  ])("follows like any other, and mails nothing for the account it left, %s", async (_when, switches) => {
    await open(LINK);
    switches();
    press(screen.getByTestId("verify.resend"));
    expect(router.replace.mock.calls).toEqual([["/"]]);
    expect(screen.queryByTestId("the-form")).toBeNull();
    await settle();
    expect(sent).toEqual([]);
  });

  it("opened_by_nobody_stands_for_the_account_that_signs_in_first", async () => {
    tokenStore.clear();
    await open(LINK);
    switchInAnotherTab(A);
    fireEvent.focus(window);
    press(screen.getByTestId("verify.resend"));
    expect(screen.getByTestId("the-form")).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
    await settle();
  });
});
