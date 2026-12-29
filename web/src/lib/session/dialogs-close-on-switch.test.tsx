// A DIALOG BELONGS TO THE ACCOUNT THAT OPENED IT (SignOutConfirm.md:39-43): when
// another tab changes the account it closes as its Close closes it, what was
// pressed goes on under the account that pressed it, and nothing is ever sent
// as the account that came after. The pads hold the same law in
// `stance-control.test.tsx`; this walks every dialog and sheet that commits an act.

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { useRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ChangeHandleView } from "@/app/(app)/settings/handle/change-handle-view";
import { SettingsView } from "@/app/(app)/settings/settings-view";
import { useSignOut, type SignOutStores } from "@/app/(app)/settings/use-sign-out";
import { InvitesView } from "@/app/(app)/invites/invites-view";
import { KEY_MADE_NO_BACKUP, KeyCeremonyView } from "@/app/(app)/key/key-ceremony-view";
import { CommentsSheet } from "@/app/comments/comments-sheet";
import type { PostView } from "@/lib/api/content-api";
import { AccountDeletionProvider } from "@/lib/deletion/deletion-status";
import type { DeclineAnswer } from "@/lib/identity/key-ceremony";
import { RemovalLine } from "@/lib/removal/removal-line";
import { accountFilterLevel, setAccountFilterLevel } from "@/lib/settings/sensitive-content";
import { CarriedSnackbar } from "@/lib/ui/carried-snackbar";
import { CommentFeedCard, type CommentFeedView } from "@/lib/ui/comment-feed-card";
import { VeilPart, sensitiveSignature } from "@/lib/ui/post-media";
import { VeilGate } from "@/lib/ui2/media/veil-gate";
import { forgetReveals } from "@/lib/ui2/media/reveal";
import { PostMenuHost } from "@/lib/ui2/post-menu-host";
import { ProfileMenu } from "@/lib/ui2/profile-menu";
import { signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { byNode } from "@/test/data-node";
import { hiddenHandlers, hiddenLog } from "@/test/hidden";
import { fakeIdentityStore } from "@/test/identity";
import { application, daysAgo, inviteLink, invitesHandler, linkNode, MANY, meHandler, NOW, USED } from "@/test/invites";
import { gqlLink, startMswServer } from "@/test/msw";
import { ADA_AUTHOR, profileComment } from "@/test/profile-comment";
import { renderWithProviders } from "@/test/providers";
import { fakeCeremony, fakeFlow, fakeWriteSigner } from "@/test/registration";
import { stanceHandlers } from "@/test/stance";
import { createTokenStore } from "./token-store";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/settings",
}));

const A = "acct-a";
const B = "acct-b";

const server = startMswServer(
  ...stanceHandlers(),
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
  gqlLink.query("SettingsAccount", () =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: A,
          handle: "sol",
          email: "sol@solferreira.art",
          emailVerified: true,
          accountState: "MEMBER",
          actorPubkey: "pk",
          passwordChangedAt: null,
          keyBackupCreatedAt: "2026-08-12T10:00:00Z",
          pendingEmailChange: null,
          preferences: { __typename: "UserPreferences", defaultLicense: null, contentFilteringSeverityLevel: null },
          sessions: [],
        },
      },
    }),
  ),
  gqlLink.query("AccountDeletion", () =>
    HttpResponse.json({
      data: { me: { __typename: "User", id: A, accountFreeze: null, deletionPath: "BY_LINK", accountDeletion: null } },
    }),
  ),
);

/** Every mutation this tab sent, the session's own refresh aside. */
let sent: string[] = [];
beforeEach(() => {
  sent = [];
  router.push.mockReset();
  router.replace.mockReset();
  setAccountFilterLevel(null);
  forgetReveals();
  const listener = ({ request }: { request: Request }) => {
    void request
      .clone()
      .json()
      .then((body: { operationName?: string; query?: string }) => {
        if (!/^\s*mutation\b/m.test(body.query ?? "") || body.operationName === "RefreshSession") return;
        sent.push(String(body.operationName));
      })
      .catch(() => {});
  };
  server.events.on("request:start", listener);
  return () => server.events.removeListener("request:start", listener);
});

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));

function signedIn(account = A) {
  const store = createTokenStore();
  store.save({ accessToken: `access-${account}`, refreshToken: `refresh-${account}`, accountId: account });
  return store;
}

const REFUSED_TOKEN = { data: null, errors: [{ message: "no", extensions: { code: "UNAUTHENTICATED" } }] };

/** A payload that took nothing but answered: what the sheets read as success. */
const PAYLOADS: Record<string, Record<string, unknown>> = {
  ChangeHandle: { changeHandle: { __typename: "ChangeHandlePayload", user: { __typename: "User", id: A, handle: "newsol" }, userErrors: [] } },
  CreateInviteLink: {
    createInviteLink: {
      __typename: "CreateInviteLinkPayload",
      inviteLink: linkNode(inviteLink({ id: "fresh", singleUse: true })),
      userErrors: [],
    },
  },
  SetPreferences: {
    setPreferences: {
      __typename: "SetPreferencesPayload",
      preferences: { __typename: "UserPreferences", contentFilteringSeverityLevel: 0, defaultLicense: null },
      userErrors: [],
    },
  },
  SendReport: { sendReport: { __typename: "SendReportPayload", reportedAt: "2026-11-12T12:00:00Z", userErrors: [] } },
  RevokeSession: {
    revokeSession: { __typename: "RevokeSessionPayload", session: { __typename: "Session", id: "s1" }, userErrors: [] },
  },
  RevokeInviteLink: {
    revokeInviteLink: {
      __typename: "RevokeInviteLinkPayload",
      inviteLink: { __typename: "InviteLink", id: "link-1", revokedAt: daysAgo(0) },
      userErrors: [],
    },
  },
};

type Reply = "taken" | "lost";

/** `operation` answered only when the test lets it. */
function held(operation: string): (reply: Reply) => Promise<void> {
  let release: (reply: Reply) => void = () => {};
  server.use(
    gqlLink.mutation(operation, async () => {
      const reply = await new Promise<Reply>((resolve) => {
        release = resolve;
      });
      return reply === "lost" ? HttpResponse.error() : HttpResponse.json({ data: PAYLOADS[operation] });
    }),
  );
  return async (reply) => {
    release(reply);
    await settle();
  };
}

// ---- the surfaces, each stood up with its dialog open ----------------------

const click = (id: Parameters<typeof screen.getByTestId>[0]) => fireEvent.click(screen.getByTestId(id));

/** Whether the dialog or sheet stands: a sheet stays in the page, closed. */
function stands(id: Parameters<typeof screen.getByTestId>[0]): boolean {
  const dialog = screen.queryByTestId(id) as HTMLDialogElement | null;
  return dialog !== null && dialog.open;
}

async function openHandle() {
  renderWithProviders(<ChangeHandleView />, { store: signedIn() });
  fireEvent.change(screen.getByTestId("changeHandle.handle.input"), { target: { value: "newsol" } });
  click("changeHandle.commit.action");
}

const JUNO = { id: "0b8c8a2e-7a43-4b7e-9a0e-0a5f6d3c2b1a", handle: "juno", displayName: "Juno", hiddenAt: "2026-10-01T00:00:00Z" };

function settingsStores() {
  return {
    drafts: { clear: vi.fn(async () => {}) },
    seals: { forget: vi.fn(async () => {}) },
    carried: { forget: vi.fn(async () => {}) },
    forgetKept: vi.fn<(account: string) => Promise<void>>(async () => {}),
    forgetDidntSign: vi.fn<(account: string) => Promise<void>>(async () => {}),
    forgetSeenRecord: vi.fn<(account: string) => Promise<void>>(async () => {}),
    deviceLock: {
      ensureHeld: vi.fn(async () => "held" as const),
      hold: vi.fn(async () => ({ kind: "held" as const })),
      discard: vi.fn(async () => {}),
      lock: vi.fn(async (_account: string, clear: () => void) => {
        clear();
        return true;
      }),
    },
  };
}

async function openSettings(row: string) {
  const store = signedIn();
  const stores = settingsStores();
  const erase = vi.fn(async () => {});
  const leave = vi.fn();
  renderWithProviders(
    <AccountDeletionProvider>
      <SettingsView {...stores} store={fakeIdentityStore({ keyOnDevice: true })} erase={erase} leave={leave} />
    </AccountDeletionProvider>,
    { store },
  );
  await screen.findByTestId("settings.writing.license.value");
  click(row);
  return { store, erase, leave, ...stores };
}

/** The sign-out as Settings and the frozen screen hold it, over a row of its own. */
function SignOutHost({ backedUp, ...stores }: SignOutStores & { backedUp: boolean }) {
  const opener = useRef<HTMLButtonElement>(null);
  const { signOut, busy, dialogs } = useSignOut({ forget: true, backedUp, opener, ...stores });
  return (
    <>
      <button ref={opener} data-testid="leave" aria-disabled={busy || undefined} onClick={() => void signOut()} />
      {dialogs}
    </>
  );
}

async function openSignOut(backedUp: boolean) {
  const store = signedIn();
  const stores = settingsStores();
  const custody = fakeIdentityStore({ keyOnDevice: true, ephemeral: true });
  const purge = vi.spyOn(custody, "purgeIfEphemeral");
  renderWithProviders(<SignOutHost backedUp={backedUp} store={custody} {...stores} />, { store });
  click("leave");
  await screen.findByTestId("settings.dialog");
  // The dialog knows its opener once its effects ran; a press before that is dropped.
  await settle();
  return { store, purge, ...stores };
}

function invitesHandlers() {
  return [
    meHandler("MEMBER"),
    ...invitesHandler({
      queue: () => [
        application({ handle: "rafa", createdAt: daysAgo(3), link: USED }),
        application({ handle: "vora81", createdAt: daysAgo(1.2), link: MANY, keyAttached: false }),
        application({ handle: "vora82", createdAt: daysAgo(1.1), link: MANY, keyAttached: false }),
      ],
      links: () => [inviteLink({ id: MANY.id, singleUse: false })],
      people: () => [],
    }),
  ];
}

async function openInvites() {
  server.use(...invitesHandlers());
  renderWithProviders(<InvitesView from={null} now={() => NOW} />, { store: signedIn(), writeSigner: fakeWriteSigner() });
  await screen.findAllByTestId("invites.application");
}

const moderated = (value: string | null) => ({ __typename: "ModeratedText", value, status: "NORMAL" });

const post = (author: string) =>
  ({
    __typename: "Post",
    id: "p1",
    title: moderated("Post p1"),
    description: moderated(null),
    content: moderated("body"),
    attachments: [],
    attachmentsStatus: "NORMAL",
    author: { __typename: "User", id: author, handle: "ada", displayName: moderated("Ada"), avatar: null },
    moderationStatus: "NORMAL",
    removal: null,
    genesisRecordId: "rec-p1",
    license: { __typename: "License", attribution: 0, provenance: 0 },
    topics: [],
    viewerBookmarkedAt: null,
    comments: { __typename: "CommentConnection", totalCount: 1 },
  }) as unknown as PostView;

const notify = vi.fn();
beforeEach(() => notify.mockReset());

/** The menu's own row, by its word: which path it wears is each host's. */
const menuRow = (word: string) =>
  fireEvent.click(screen.getAllByRole("button", { name: word, hidden: true }).at(0) as HTMLElement);

function openPostMenu(author: string, word: "Report" | "Remove") {
  renderWithProviders(
    <PostMenuHost post={post(author)} open onClose={() => {}} testId="menu" notify={notify} onRemoved={() => {}} />,
    { store: signedIn() },
  );
  menuRow(word);
}

async function openCommentCard(author: string, word: "Report" | "Remove") {
  renderWithProviders(
    <CommentFeedCard
      comment={profileComment("c1", { author: { ...ADA_AUTHOR, id: author } }) as unknown as CommentFeedView}
      from="history"
      testId="card"
      node={{ path: "history.commentCard", key: "c1" }}
      shape="thread"
      onNotify={notify}
      onLinkCopied={() => {}}
    />,
    { store: signedIn(), writeSigner: fakeWriteSigner() },
  );
  fireEvent.click(await screen.findByTestId(byNode("history.commentCard.menu", "c1")));
  menuRow(word);
}

async function openThread(author: string, word: "Report" | "Remove") {
  server.use(
    gqlLink.query("PostComments", () =>
      HttpResponse.json({
        data: {
          post: {
            __typename: "Post",
            id: "p1",
            comments: {
              __typename: "CommentConnection",
              totalCount: 1,
              edges: [
                {
                  __typename: "CommentEdge",
                  node: {
                    ...profileComment("c1", { author: { ...ADA_AUTHOR, id: author } }),
                    replies: { __typename: "CommentConnection", totalCount: 0 },
                  },
                },
              ],
              pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
            },
          },
        },
      }),
    ),
  );
  renderWithProviders(
    <CommentsSheet
      node={{ path: "postDetail.threadSheet" }}
      open
      onOpenChange={() => {}}
      post={post("u-else")}
      store={fakeIdentityStore({ keyOnDevice: true })}
    />,
    { store: signedIn(), writeSigner: fakeWriteSigner() },
  );
  fireEvent.click(await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
  menuRow(word);
}

function openProfileReport() {
  renderWithProviders(
    <ProfileMenu
      kind="other"
      profile={{ ...ADA_AUTHOR, handle: "ada" } as unknown as Parameters<typeof ProfileMenu>[0]["profile"]}
      signedIn
      notify={notify}
    />,
    { store: signedIn() },
  );
  click("profile.identity.actionRow.menu");
  click("profile.menuSheet.report");
}

const VEIL = sensitiveSignature({ attachmentsStatus: "SENSITIVE", moderationStatus: "SENSITIVE" });

function openVeil() {
  renderWithProviders(
    <VeilGate>
      <VeilPart veiled testId="media" nodeId="post-1" signature={VEIL}>
        <p>the picture</p>
      </VeilPart>
    </VeilGate>,
    { store: signedIn() },
  );
  click("media-veil-reveal");
}

function openCeremony(
  button: "keyCeremony.create" | "keyCeremony.later",
  attach: () => Promise<DeclineAnswer> = () => Promise.resolve({ kind: "attached" }),
) {
  const ceremony = fakeCeremony({ createActorKey: vi.fn(() => Promise.resolve({ attach })) });
  renderWithProviders(
    <>
      <KeyCeremonyView />
      <CarriedSnackbar />
    </>,
    { store: signedIn(), ceremony, flow: fakeFlow().flow },
  );
  click(button);
  return ceremony;
}

type Surface = {
  readonly name: string;
  readonly open: () => unknown;
  /** The dialog, then its committing answer. */
  readonly dialog: Parameters<typeof screen.getByTestId>[0];
  readonly commit: Parameters<typeof screen.getByTestId>[0];
  /** What its commit sends, where it sends anything. */
  readonly sends?: string;
  /** Where its own Close puts the focus. */
  readonly focus?: Parameters<typeof screen.getByTestId>[0];
};

const SURFACES: readonly Surface[] = [
  {
    name: "Change your handle",
    open: openHandle,
    dialog: "changeHandle.dialog",
    commit: "changeHandle.dialog.change",
    sends: "ChangeHandle",
    focus: "changeHandle.commit.action",
  },
  {
    name: "Close one application",
    open: async () => {
      await openInvites();
      fireEvent.click(screen.getAllByTestId("invites.application.close")[0]);
    },
    dialog: "invites.dialog",
    commit: "invites.dialog.close",
    sends: "RejectApplication",
  },
  {
    name: "Close all of a link's applications",
    open: async () => {
      await openInvites();
      click(byNode("invites.group.close", MANY.id));
    },
    dialog: "invites.dialog",
    commit: "invites.dialog.close",
    sends: "RejectLinkApplications",
  },
  {
    name: "New invite",
    open: async () => {
      await openInvites();
      click("invites.create");
    },
    dialog: "invites.createSheet",
    commit: "invites.createSheet.create",
    sends: "CreateInviteLink",
  },
  {
    name: "Report a post",
    open: () => openPostMenu("u-else", "Report"),
    dialog: "menu-report-sheet",
    commit: "menu-report-sheet-report",
    sends: "SendReport",
  },
  {
    name: "Report a profile",
    open: openProfileReport,
    dialog: "profile-report-sheet",
    commit: "profile-report-sheet-report",
    sends: "SendReport",
  },
  {
    name: "Report a comment on its card",
    open: () => openCommentCard("u-else", "Report"),
    dialog: "card-report-sheet",
    commit: "card-report-sheet-report",
    sends: "SendReport",
  },
  {
    name: "Report a comment in the thread",
    open: () => openThread("u-else", "Report"),
    dialog: "postDetail.reportSheet",
    commit: "postDetail.reportSheet.report",
    sends: "SendReport",
  },
  {
    name: "Remove a post",
    open: () => openPostMenu(A, "Remove"),
    dialog: "menu-remove-confirm",
    commit: "menu-remove-confirm-remove",
    sends: "RemoveContent",
  },
  {
    name: "Remove a comment on its card",
    open: () => openCommentCard(A, "Remove"),
    dialog: "card-remove-confirm",
    commit: "card-remove-confirm-remove",
    sends: "RemoveContent",
  },
  {
    name: "Remove a comment in the thread",
    open: () => openThread(A, "Remove"),
    dialog: "postDetail.dialog",
    commit: "postDetail.dialog.remove",
    sends: "RemoveContent",
  },
  {
    name: "Always show sensitive content",
    open: () => openSettings("settings.sensitive.unveil"),
    dialog: "settings.dialog",
    commit: "settings.dialog.unveil",
    sends: "SetPreferences",
    focus: "settings.sensitive.unveil",
  },
  {
    name: "Default license",
    open: () => openSettings("settings.writing.license"),
    dialog: "settings.licenseSheet",
    commit: "settings.licenseSheet.foot.done",
    sends: "SetPreferences",
    focus: "settings.writing.license",
  },
  {
    name: "Erase everything",
    open: () => openSettings("settings.clearing.erase"),
    dialog: "settings.dialog",
    commit: "settings.dialog.erase",
    sends: "RevokeSession",
    focus: "settings.clearing.erase",
  },
  {
    name: "Sign out and clear",
    open: () => openSignOut(true),
    dialog: "settings.dialog",
    commit: "settings.dialog.leave",
    sends: "RevokeSession",
    focus: "leave",
  },
  {
    name: "Sign out without a backup, erased",
    open: () => openSignOut(false),
    dialog: "settings.dialog",
    commit: "settings.dialog.erase",
    sends: "RevokeSession",
    focus: "leave",
  },
  {
    name: "Sign out without a backup, kept locked",
    open: () => openSignOut(false),
    dialog: "settings.dialog",
    commit: "settings.dialog.lock",
    sends: "RevokeSession",
    focus: "leave",
  },
  {
    name: "Hidden accounts",
    open: async () => {
      server.use(...hiddenHandlers(hiddenLog(), { entries: [JUNO] }));
      await openSettings("settings.theme");
      await waitFor(() => expect(screen.getByTestId("settings.people.hidden.value")).toHaveTextContent("1"));
      click("settings.people.hidden");
    },
    dialog: "settings.hiddenSheet",
    commit: byNode("settings.hiddenSheet.list.account.trailing.unhide", JUNO.id),
    sends: "UnhideActor",
  },
  {
    name: "Show sensitive content",
    open: openVeil,
    dialog: byNode("feed.dialog"),
    commit: byNode("feed.dialog.always"),
    sends: "SetPreferences",
    focus: "media-veil-reveal",
  },
  {
    name: "What your feed shows",
    open: () => openSettings("settings.reading.feed"),
    dialog: "settings.feedSheet",
    commit: "settings.feedSheet.foot.done",
    focus: "settings.reading.feed",
  },
  {
    name: "Ready to record your code",
    open: () => openCeremony("keyCeremony.create"),
    dialog: "key_confirm",
    commit: "key_confirm_show",
  },
  {
    name: "Continue without a backup",
    open: () => openCeremony("keyCeremony.later"),
    dialog: "key_decline",
    commit: "backup_decline_confirm",
  },
];

describe.each(SURFACES)("$name", ({ open, dialog, commit, sends, focus }) => {
  it("SignOutConfirm.md:39 closes when another tab changes the account, and sends nothing", async () => {
    await open();
    await waitFor(() => expect(stands(dialog)).toBe(true));
    switchInAnotherTab(B);
    await waitFor(() => expect(stands(dialog)).toBe(false));
    if (focus !== undefined) await waitFor(() => expect(screen.getByTestId(focus)).toHaveFocus());
    await settle();
    expect(sent).toEqual([]);
  });

  if (sends === undefined) return;

  it("sends nothing for a press made before this tab hears of the change", async () => {
    await open();
    await waitFor(() => expect(stands(dialog)).toBe(true));
    const hear = writeFromAnotherTab(B);
    click(commit);
    await settle();
    expect(sent).toEqual([]);
    hear();
    await waitFor(() => expect(stands(dialog)).toBe(false));
    await settle();
    expect(sent).toEqual([]);
    expect(window.localStorage.getItem("cogra.activeAccount")).toBe(B);
  });

  it("SignOutConfirm.md:41 a refused token is never sent again as the account that came after", async () => {
    await open();
    await waitFor(() => expect(stands(dialog)).toBe(true));
    // After the opening, whose own handlers would answer first.
    server.use(
      gqlLink.mutation(sends, () => {
        writeFromAnotherTab(B);
        return HttpResponse.json(REFUSED_TOKEN);
      }),
    );
    click(commit);
    await waitFor(() => expect(sent).toContain(sends));
    await settle();
    expect(sent).toEqual([sends]);
    expect(window.localStorage.getItem("cogra.activeAccount")).toBe(B);
  });
});

// ---- an act already pressed ------------------------------------------------

describe("an act pressed before the change goes on, and its result is never laid under the next account", () => {
  it("a changed handle takes the next account nowhere", async () => {
    const answer = held("ChangeHandle");
    await openHandle();
    click("changeHandle.dialog.change");
    await waitFor(() => expect(sent).toEqual(["ChangeHandle"]));
    switchInAnotherTab(B);
    await waitFor(() => expect(stands("changeHandle.dialog")).toBe(false));
    await answer("taken");
    expect(router.push).not.toHaveBeenCalled();
  });

  it("a fresh invite never shows in the next account's sheet", async () => {
    const answer = held("CreateInviteLink");
    await openInvites();
    click("invites.create");
    click("invites.createSheet.create");
    await waitFor(() => expect(sent).toEqual(["CreateInviteLink"]));
    switchInAnotherTab(B);
    await waitFor(() => expect(stands("invites.createSheet")).toBe(false));
    await answer("taken");
    click("invites.create");
    expect(screen.getByTestId("invites.createSheet.create")).toHaveTextContent("Create invite");
    expect(screen.getByTestId("invites.createSheet.create")).not.toHaveAttribute("aria-disabled");
    expect(screen.queryByTestId("invites.linkSheet")).toBeNull();
  });

  it.each(["taken", "lost"] as const)("a report answered %s says nothing to the next account", async (reply) => {
    const answer = held("SendReport");
    openPostMenu("u-else", "Report");
    click("menu-report-sheet-report");
    await waitFor(() => expect(sent).toEqual(["SendReport"]));
    switchInAnotherTab(B);
    await waitFor(() => expect(stands("menu-report-sheet")).toBe(false));
    await answer(reply);
    expect(notify).not.toHaveBeenCalled();
    menuRow("Report");
    expect(screen.queryByTestId("menu-report-sheet-line")).toBeNull();
    expect(screen.getByTestId("menu-report-sheet-report")).toBeEnabled();
    expect(screen.getByTestId("menu-report-sheet-report")).toHaveTextContent(/^Report$/);
  });

  it("a declined backup's end neither moves the next account nor speaks to it", async () => {
    let answer: (value: DeclineAnswer) => void = () => {};
    openCeremony("keyCeremony.later", () => new Promise((resolve) => (answer = resolve)));
    click("backup_decline_confirm");
    await settle();
    switchInAnotherTab(B);
    await waitFor(() => expect(stands("key_decline")).toBe(false));
    await act(async () => answer({ kind: "attached" }));
    await settle();
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.queryByText(KEY_MADE_NO_BACKUP)).toBeNull();
  });

  it("a key minted for one account is never attached by the next", async () => {
    const attach = vi.fn(() => Promise.resolve<DeclineAnswer>({ kind: "failed", cause: new Error("lost") }));
    const ceremony = openCeremony("keyCeremony.later", attach);
    click("backup_decline_confirm");
    await screen.findByTestId("key_decline_line");
    switchInAnotherTab(B);
    await waitFor(() => expect(stands("key_decline")).toBe(false));
    click("keyCeremony.later");
    expect(screen.queryByTestId("key_decline_line")).toBeNull();
    click("backup_decline_confirm");
    await settle();
    expect(ceremony.createActorKey).toHaveBeenCalledTimes(2);
  });

  it("a code made ready for one account is never shown to the next", async () => {
    let ready: () => void = () => {};
    const code = "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE";
    const ceremony = openCeremony("keyCeremony.create");
    vi.mocked(ceremony.prepareBackedKey).mockReturnValue(
      new Promise((resolve) => (ready = () => resolve({ code, confirm: vi.fn() }))),
    );
    click("key_confirm_show");
    switchInAnotherTab(B);
    await act(async () => ready());
    await settle();
    expect(screen.queryByTestId("recoveryCode.code.value")).toBeNull();
    expect(screen.getByTestId("keyCeremony.create")).toBeInTheDocument();
  });

  it("a sign-out never ends the next account's session, nor clears what is no account's by name", async () => {
    const answer = held("RevokeSession");
    const { store, purge, drafts, seals, carried, forgetKept } = await openSignOut(true);
    click("settings.dialog.leave");
    await waitFor(() => expect(sent).toEqual(["RevokeSession"]));
    switchInAnotherTab(B);
    await waitFor(() => expect(stands("settings.dialog")).toBe(false));
    expect(screen.getByTestId("leave")).not.toHaveAttribute("aria-disabled");
    await answer("taken");
    expect(store.activeAccountId()).toBe(B);
    expect(store.refreshToken()).toBe(`refresh-${B}`);
    for (const cleared of [purge, drafts.clear, seals.forget, carried.forget]) expect(cleared).not.toHaveBeenCalled();
    // What is kept by account goes, and only the presser's.
    expect(forgetKept.mock.calls).toEqual([[A]]);
  });

  it("a locked sign-out seals the presser's set and leaves the next account signed in", async () => {
    const answer = held("RevokeSession");
    const { store, deviceLock } = await openSignOut(false);
    click("settings.dialog.lock");
    await waitFor(() => expect(sent).toEqual(["RevokeSession"]));
    switchInAnotherTab(B);
    await answer("taken");
    expect(deviceLock.lock).toHaveBeenCalledWith(A, expect.any(Function));
    expect(store.activeAccountId()).toBe(B);
  });

  it("an erase stops at the change: the next account keeps its session and its browser", async () => {
    const answer = held("RevokeSession");
    const { store, erase, leave } = await openSettings("settings.clearing.erase");
    click("settings.dialog.erase");
    await waitFor(() => expect(sent).toEqual(["RevokeSession"]));
    switchInAnotherTab(B);
    await answer("taken");
    expect(erase).not.toHaveBeenCalled();
    expect(leave).not.toHaveBeenCalled();
    expect(store.activeAccountId()).toBe(B);
    expect(screen.getByTestId("settings.leaving.leave")).not.toHaveAttribute("aria-busy", "true");
  });
});

// ---- the session ended, and nobody signed in ---------------------------------

// `AccountPreferencesSync` forgets the level on a sign-out; it is not mounted here.
const signedOutVeiled = () => {
  signOutInAnotherTab();
  act(() => setAccountFilterLevel(null));
};

describe("SignOutConfirm.md:41 a result answered after its account signed out is not the guest's", () => {
  it("Always show, answered late, leaves the guest veiled", async () => {
    const answer = held("SetPreferences");
    renderWithProviders(
      <VeilGate>
        {["media", "other"].map((id) => (
          <VeilPart key={id} veiled testId={id} nodeId={id} signature={VEIL}>
            <p>{id} picture</p>
          </VeilPart>
        ))}
      </VeilGate>,
      { store: signedIn() },
    );
    click("media-veil-reveal");
    click(byNode("feed.dialog.always"));
    await waitFor(() => expect(sent).toEqual(["SetPreferences"]));
    signedOutVeiled();
    await answer("taken");
    expect(accountFilterLevel()).toBeNull();
    expect(screen.getByTestId("other-veil-reveal")).toBeInTheDocument();
  });

  it("Always show, failed late, keeps its line for the writer alone", async () => {
    const answer = held("SetPreferences");
    renderWithProviders(
      <VeilGate>
        <VeilPart veiled testId="media" nodeId="post-1" signature={VEIL}>
          <p>the picture</p>
        </VeilPart>
      </VeilGate>,
      { store: signedIn() },
    );
    click("media-veil-reveal");
    click(byNode("feed.dialog.always"));
    await waitFor(() => expect(sent).toEqual(["SetPreferences"]));
    signedOutVeiled();
    await answer("lost");
    expect(screen.queryByTestId(byNode("feed.snackbar"))).toBeNull();
    switchInAnotherTab(A);
    expect(await screen.findByTestId(byNode("feed.snackbar.message"))).toBeInTheDocument();
    expect(screen.getByTestId(byNode("feed.snackbar.action"))).toHaveTextContent("Retry");
  });

  it("the settings switch turned on, answered late, leaves the guest veiled", async () => {
    const answer = held("SetPreferences");
    await openSettings("settings.sensitive.unveil");
    click("settings.dialog.unveil");
    await waitFor(() => expect(sent).toEqual(["SetPreferences"]));
    signedOutVeiled();
    await answer("taken");
    expect(accountFilterLevel()).toBeNull();
  });

  it("the settings switch turned off and failed late, leaves the guest veiled", async () => {
    const answer = held("SetPreferences");
    await openSettings("settings.theme");
    act(() => setAccountFilterLevel(0));
    click("settings.sensitive.unveil");
    await waitFor(() => expect(sent).toEqual(["SetPreferences"]));
    signedOutVeiled();
    await answer("lost");
    expect(accountFilterLevel()).toBeNull();
  });

  it("a report taken closes its sheet and says nothing to the guest", async () => {
    const answer = held("SendReport");
    openPostMenu("u-else", "Report");
    click("menu-report-sheet-report");
    await waitFor(() => expect(sent).toEqual(["SendReport"]));
    signOutInAnotherTab();
    expect(stands("menu-report-sheet")).toBe(true);
    await answer("taken");
    await waitFor(() => expect(stands("menu-report-sheet")).toBe(false));
    expect(notify).not.toHaveBeenCalled();
  });

  it("a changed handle takes nobody anywhere", async () => {
    const answer = held("ChangeHandle");
    await openHandle();
    click("changeHandle.dialog.change");
    await waitFor(() => expect(sent).toEqual(["ChangeHandle"]));
    signOutInAnotherTab();
    await answer("taken");
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe("a sheet that outlives its account's session", () => {
  it("answers a press with its line, and none once another account signed in", async () => {
    server.use(gqlLink.mutation("SendReport", () => HttpResponse.json(REFUSED_TOKEN)));
    openPostMenu("u-else", "Report");
    await waitFor(() => expect(stands("menu-report-sheet")).toBe(true));
    signOutInAnotherTab();
    expect(stands("menu-report-sheet")).toBe(true);
    click("menu-report-sheet-report");
    expect(await screen.findByTestId("menu-report-sheet-line")).toBeInTheDocument();
    expect(sent).toEqual(["SendReport"]);
    click("menu-report-sheet-report");
    await waitFor(() => expect(sent).toEqual(["SendReport", "SendReport"]));
    await settle();
    writeFromAnotherTab(B);
    click("menu-report-sheet-report");
    await settle();
    expect(sent).toEqual(["SendReport", "SendReport"]);
  });
});

describe("a locked sign-out that ends before this tab hears of the change", () => {
  it("leaves the next account's Sign out free to press", async () => {
    await openSignOut(false);
    let hear: () => void = () => {};
    server.use(
      gqlLink.mutation("RevokeSession", () => {
        // Taken, not refused: a refusal's refresh would tell this tab at once.
        hear = writeFromAnotherTab(B);
        return HttpResponse.json({ data: PAYLOADS.RevokeSession });
      }),
    );
    click("settings.dialog.lock");
    await waitFor(() => expect(screen.queryByTestId("settings.dialog")).toBeNull());
    hear();
    await settle();
    expect(screen.getByTestId("leave")).not.toHaveAttribute("aria-disabled");
    click("leave");
    expect(await screen.findByTestId("settings.dialog")).toBeInTheDocument();
  });
});

// ---- the lines a failed act leaves -----------------------------------------

describe("SignOutConfirm.md:43 another account never presses the first account's Retry", () => {
  it.each([
    ["Default license", "settings.writing.license", "settings.licenseSheet.foot.done", "settings-license-retry"],
    ["Always show", "settings.sensitive.unveil", "settings.dialog.unveil", "settings-unveil-retry"],
  ])("%s: its line stands under its presser alone, and again when it returns", async (_, row, commit, retry) => {
    server.use(gqlLink.mutation("SetPreferences", () => HttpResponse.error()));
    await openSettings(row);
    click(commit);
    await screen.findByTestId(retry);
    switchInAnotherTab(B);
    await waitFor(() => expect(screen.queryByTestId(retry)).toBeNull());
    switchInAnotherTab(A);
    expect(await screen.findByTestId(retry)).toBeInTheDocument();
  });

  it.each([
    ["Default license", "settings.writing.license", "settings.licenseSheet.foot.done", "settings-license-retry"],
    ["Always show", "settings.sensitive.unveil", "settings.dialog.unveil", "settings-unveil-retry"],
  ])("SignOutConfirm.md:41 %s: the next account's failure takes no line of the first's", async (_, row, commit, retry) => {
    server.use(gqlLink.mutation("SetPreferences", () => HttpResponse.error()));
    await openSettings(row);
    click(commit);
    await screen.findByTestId(retry);
    switchInAnotherTab(B);
    await waitFor(() => expect(screen.queryByTestId(retry)).toBeNull());
    // The next account's own read has landed: nothing is saved before it.
    await screen.findByTestId("settings.writing.license.value");
    click(row);
    click(commit);
    await screen.findByTestId(retry);
    switchInAnotherTab(A);
    await settle();
    expect(screen.getByTestId(retry)).toBeInTheDocument();
    switchInAnotherTab(B);
    await settle();
    expect(screen.getByTestId(retry)).toBeInTheDocument();
  });

  it("SignOutConfirm.md:41 a switch that failed late keeps its line past the next account's own flip", async () => {
    const answer = held("SetPreferences");
    await openSettings("settings.sensitive.unveil");
    click("settings.dialog.unveil");
    await waitFor(() => expect(sent).toEqual(["SetPreferences"]));
    switchInAnotherTab(B);
    act(() => setAccountFilterLevel(null));
    server.use(gqlLink.mutation("SetPreferences", () => HttpResponse.json({ data: PAYLOADS.SetPreferences })));
    click("settings.sensitive.unveil");
    click("settings.dialog.unveil");
    await waitFor(() => expect(sent).toEqual(["SetPreferences", "SetPreferences"]));
    await settle();
    await answer("lost");
    expect(accountFilterLevel()).toBe(0);
    expect(screen.queryByTestId("settings-unveil-retry")).toBeNull();
    switchInAnotherTab(A);
    expect(await screen.findByTestId("settings-unveil-retry")).toBeInTheDocument();
  });

  it("a switch that failed late never flips the next account's", async () => {
    const answer = held("SetPreferences");
    await openSettings("settings.sensitive.unveil");
    click("settings.dialog.unveil");
    await waitFor(() => expect(sent).toEqual(["SetPreferences"]));
    switchInAnotherTab(B);
    act(() => setAccountFilterLevel(0));
    await answer("lost");
    expect(accountFilterLevel()).toBe(0);
    expect(screen.queryByTestId("settings-unveil-retry")).toBeNull();
  });

  it("a removal's Retry on its row sends nothing once the account changed", async () => {
    server.use(gqlLink.mutation("RemoveContent", () => HttpResponse.error()));
    renderWithProviders(
      <>
        <PostMenuHost post={post(A)} open onClose={() => {}} testId="menu" notify={notify} onRemoved={() => {}} />
        <RemovalLine node="p1" testId="line" />
      </>,
      { store: signedIn() },
    );
    menuRow("Remove");
    click("menu-remove-confirm-remove");
    click("menu-remove-confirm-keep");
    const line = await screen.findByTestId("line");
    const retry = await within(line).findByRole("button", { name: "Retry" });
    expect(sent).toEqual(["RemoveContent"]);
    writeFromAnotherTab(B);
    fireEvent.click(retry);
    await settle();
    expect(sent).toEqual(["RemoveContent"]);
  });
});

// ---- the revoke on a live link: an act with no dialog over it ----------------

describe("a live link's Revoke", () => {
  const revoke = () => fireEvent.click(screen.getAllByTestId("invites.link.action")[0]);

  it("sends nothing for a press made before this tab hears of the change", async () => {
    await openInvites();
    writeFromAnotherTab(B);
    revoke();
    await settle();
    expect(sent).toEqual([]);
  });

  it("is never sent again as the account that came after", async () => {
    server.use(
      gqlLink.mutation("RevokeInviteLink", () => {
        writeFromAnotherTab(B);
        return HttpResponse.json(REFUSED_TOKEN);
      }),
    );
    await openInvites();
    revoke();
    await waitFor(() => expect(sent).toContain("RevokeInviteLink"));
    await settle();
    expect(sent).toEqual(["RevokeInviteLink"]);
  });

  it("SignOutConfirm.md:41 the next account's failed revoke takes no line of the first's", async () => {
    server.use(gqlLink.mutation("RevokeInviteLink", () => HttpResponse.error()));
    await openInvites();
    revoke();
    await screen.findByTestId("invites-revoke-failed");
    switchInAnotherTab(B);
    await waitFor(() => expect(screen.queryByTestId("invites-revoke-failed")).toBeNull());
    revoke();
    await screen.findByTestId("invites-revoke-failed");
    switchInAnotherTab(A);
    await settle();
    expect(screen.getByTestId("invites-revoke-failed")).toBeInTheDocument();
  });

  it.each(["taken", "lost"] as const)("answered %s, says nothing to the next account", async (reply) => {
    const answer = held("RevokeInviteLink");
    await openInvites();
    revoke();
    await waitFor(() => expect(sent).toEqual(["RevokeInviteLink"]));
    switchInAnotherTab(B);
    await answer(reply);
    expect(screen.queryByText("Invite revoked")).toBeNull();
    expect(screen.queryByTestId("invites-revoke-failed")).toBeNull();
  });
});
