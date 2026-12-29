// THE SHEET BEHIND THE THREE DOTS BELONGS TO THE ACCOUNT THAT OPENED IT
// (SignOutConfirm.md:39-43): it closes when another tab changes the account,
// and what a row sends goes as its opener or not at all.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { useState, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PostView } from "@/lib/api/content-api";
import { createTokenStore } from "@/lib/session/token-store";
import { CommentFeedCard, type CommentFeedView } from "@/lib/ui/comment-feed-card";
import { signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { gqlLink, startMswServer } from "@/test/msw";
import { profileComment } from "@/test/profile-comment";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";

import { MenuSheet } from "./overflow-menu";
import { PostMenuHost } from "./post-menu-host";
import { ProfileMenu } from "./profile-menu";

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

const A = "acct-a";
const B = "acct-b";

const server = startMswServer(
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
);

/** Every keep and hide this tab sent. */
let sent: string[] = [];
beforeEach(() => {
  sent = [];
});

/** Both row writes refused for their token, another tab having signed in by the answer. */
function refusedAsAnotherTabSignsIn() {
  const refuse = (name: string) =>
    gqlLink.mutation(name, () => {
      sent.push(name);
      writeFromAnotherTab(B);
      return HttpResponse.json({ data: null, errors: [{ message: "no", extensions: { code: "UNAUTHENTICATED" } }] });
    });
  server.use(refuse("SetBookmark"), refuse("HideActor"));
}

/** Both row writes counted, and answered by nobody. */
function counted() {
  const count = (name: string) =>
    gqlLink.mutation(name, () => {
      sent.push(name);
      return HttpResponse.error();
    });
  server.use(count("SetBookmark"), count("HideActor"));
}

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));

function signedIn() {
  const store = createTokenStore();
  store.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  return store;
}

const moderated = (value: string | null) => ({ __typename: "ModeratedText", value, status: "NORMAL" });
const ADA = { __typename: "User", id: "u-ada", handle: "ada", displayName: moderated("Ada"), avatar: null };
const POST = {
  __typename: "Post",
  id: "p1",
  title: moderated("Post p1"),
  description: moderated(null),
  content: moderated("body"),
  attachments: [],
  attachmentsStatus: "NORMAL",
  author: ADA,
  moderationStatus: "NORMAL",
  removal: null,
  genesisRecordId: "rec-p1",
  license: { __typename: "License", attribution: 0, provenance: 0 },
  topics: [],
  viewerBookmarkedAt: null,
  comments: { __typename: "CommentConnection", totalCount: 1 },
} as unknown as PostView;

/** A host's sheet behind a button, as every ⋮ wires it. */
function Opened({ children }: { children: (open: boolean, close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button data-testid="dots" onClick={() => setOpen(true)} />
      {children(open, () => setOpen(false))}
    </>
  );
}

const HOSTS: readonly { name: string; sheet: string; open: () => void }[] = [
  {
    name: "a post's menu",
    sheet: "Post actions",
    open: () => {
      renderWithProviders(
        <Opened>
          {(open, close) => (
            <PostMenuHost post={POST} open={open} onClose={close} testId="menu" notify={() => {}} onRemoved={() => {}} />
          )}
        </Opened>,
        { store: signedIn() },
      );
      fireEvent.click(screen.getByTestId("dots"));
    },
  },
  {
    name: "a profile's menu",
    sheet: "Profile actions",
    open: () => {
      renderWithProviders(
        <ProfileMenu
          kind="other"
          profile={ADA as unknown as Parameters<typeof ProfileMenu>[0]["profile"]}
          signedIn
          notify={() => {}}
        />,
        { store: signedIn() },
      );
      fireEvent.click(screen.getByRole("button", { name: "More about @ada" }));
    },
  },
  {
    name: "a comment card's menu",
    sheet: "Comment actions",
    open: () => {
      renderWithProviders(
        <CommentFeedCard
          comment={profileComment("c1", { author: ADA }) as unknown as CommentFeedView}
          from="history"
          testId="card"
          shape="thread"
          onNotify={() => {}}
          onLinkCopied={() => {}}
        />,
        { store: signedIn(), writeSigner: fakeWriteSigner() },
      );
      fireEvent.click(screen.getByRole("button", { name: "More on this comment" }));
    },
  },
];

/** Whether the sheet stands: it stays in the page, closed, once its exit is over. */
const stands = (name: string) =>
  screen.queryAllByRole("dialog", { name, hidden: true }).some((sheet) => (sheet as HTMLDialogElement).open);
const row = (name: string) => screen.getByRole("button", { name });

describe.each(HOSTS)("$name", ({ sheet, open }) => {
  it("SignOutConfirm.md:39 closes when another tab changes the account, and sends nothing", async () => {
    counted();
    open();
    expect(stands(sheet)).toBe(true);
    switchInAnotherTab(B);
    await waitFor(() => expect(stands(sheet)).toBe(false));
    await settle();
    expect(sent).toEqual([]);
  });

  it.each(["Save", "Hide @ada"])("%s sends nothing for a tap made before this tab hears of the change", async (word) => {
    counted();
    open();
    const hear = writeFromAnotherTab(B);
    fireEvent.click(row(word));
    await settle();
    expect(sent).toEqual([]);
    hear();
    await waitFor(() => expect(stands(sheet)).toBe(false));
    await settle();
    expect(sent).toEqual([]);
  });

  it.each([
    ["Save", "SetBookmark"],
    ["Hide @ada", "HideActor"],
  ])("SignOutConfirm.md:41 a refused %s is never sent again as the account that came after", async (word, sends) => {
    refusedAsAnotherTabSignsIn();
    open();
    fireEvent.click(row(word));
    await waitFor(() => expect(sent).toEqual([sends]));
    await settle();
    expect(sent).toEqual([sends]);
  });
});

describe("the sheet itself", () => {
  const onSelect = vi.fn();
  beforeEach(() => onSelect.mockReset());
  const open = (store = signedIn()) => {
    renderWithProviders(
      <Opened>
        {(isOpen, close) => (
          <MenuSheet
            open={isOpen}
            onClose={close}
            items={[{ label: "Act", onSelect, testId: "act" }]}
            ariaLabel="Actions"
            testId="sheet"
          />
        )}
      </Opened>,
      { store },
    );
    fireEvent.click(screen.getByTestId("dots"));
  };

  it("closes and acts at a tap of the account that opened it", async () => {
    open();
    fireEvent.click(row("Act"));
    expect(onSelect).toHaveBeenCalledOnce();
    await waitFor(() => expect(stands("Actions")).toBe(false));
  });

  it("acts for nobody in the first account's place, and for the next one once it opens the sheet itself", async () => {
    open();
    const hear = writeFromAnotherTab(B);
    fireEvent.click(row("Act"));
    expect(onSelect).not.toHaveBeenCalled();
    hear();
    await waitFor(() => expect(stands("Actions")).toBe(false));
    fireEvent.click(screen.getByTestId("dots"));
    fireEvent.click(row("Act"));
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it("acts at a guest's tap", () => {
    open(createTokenStore());
    fireEvent.click(row("Act"));
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it("still answers a tap after its opener signed out", () => {
    open();
    signOutInAnotherTab();
    fireEvent.click(row("Act"));
    expect(onSelect).toHaveBeenCalledOnce();
  });
});
