"use client";

// THE DOOR TO A COMMENT'S EDIT FROM OFF ITS THREAD (CommentMenuOwn.md:11-13,
// HistoryCommentMenuOwn.md:7, ProfileCommentsMenuOwn.md:7; round 41). The own
// comment's menu row is the one way into the edit on every host it stands on —
// History, Saved, the profile's Comments tab, a feed — and the edit opens over
// the surface the menu was opened on.
//
// A CONTEXT, NOT A PROP AND NOT AN IMPORT, the way a kept pick's anchor opens
// its review (`kept-picks-route.tsx`): the card lives in `lib/`, the editor in
// `app/`, and `lib/` never imports `app/`. The shell provides the editor
// component and hosts the one edit surface, outside the scrolling column, so a
// card asks "edit this comment" and the shell answers. The thread mounts its
// own editor, whose return is the thread's (`comments-sheet.tsx`).

import type { CommentFieldsFragment } from "@/__generated__/graphql";
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";

import type { Removal } from "@/lib/api/removal-api";
import { TabOpenerContext } from "@/lib/session/tab-follows-account";
import { tokenStore } from "@/lib/session/token-store";

/** The settling line an edit's signing ends on, in the thread and off it. */
export const COMMENT_SETTLING = "Signed — it's in the thread now, still settling.";

/** What the edit surface needs, and where its two exits land. */
export type CommentEditRequest = {
  readonly comment: CommentFieldsFragment;
  /** The comment this one answers, or null when it answers the post. */
  readonly parentId: string | null;
  /** The post whose thread it is. */
  readonly postId: string;
  /**
   * The origin of the surface the edit was opened on: the post's page an exit
   * opens names it on its back arrow (PostDetail.md:75).
   */
  readonly threadFrom?: string | null;
  /** What the comment is on, for the editor's lede. */
  readonly targetLabel: string;
  /** Back to where the edit was opened, nothing kept. */
  readonly onLeave: () => void;
  /** In its place where a part of the edit landed: the host reads the comment again. */
  readonly onLeftPart?: () => void;
  /** The signing was taken. */
  readonly onSigned: () => void;
  /**
   * The comment was removed while the edit stood open (CommentEdit.md:171):
   * the edit closes onto the post's page, the comment wearing its mark.
   */
  readonly onRemoved: (removal: Removal) => void;
};

/** What a card asks the door for: the door itself answers a removal. */
export type CommentEditAsk = Omit<CommentEditRequest, "onRemoved">;

type Open = (request: CommentEditAsk) => void;

const Door = createContext<Open | null>(null);

/**
 * The shell's half: it mounts `editor` for whichever card asked, and drops it
 * on either exit before handing the exit back to the card, and once the tab
 * stands for another account than the one it was opened under.
 */
export function CommentEditDoor({
  editor: Editor,
  openPost,
  children,
}: {
  editor: ComponentType<CommentEditRequest>;
  /**
   * Opens a post's page, naming the surface the edit was opened on — the
   * shell's router. Where none is handed in, a comment removed under its edit
   * only leaves the edit.
   */
  openPost?: (postId: string, from: string | null) => void;
  children: ReactNode;
}) {
  // Undefined with no gate over the door: no account is remembered then, and
  // none takes an edit away.
  const opener = useContext(TabOpenerContext);
  const [asked, setAsked] = useState<{ readonly request: CommentEditAsk; readonly openedAs: string | null } | null>(
    null,
  );
  const open = useCallback<Open>(
    (request) => {
      // The tab may stand for nobody still, where it was not told of a sign-in
      // the card has read from the store. A card offers Edit on the reader's own
      // comment alone, so its author is whom the edit is opened under.
      const openedAs =
        opener === undefined
          ? null
          : (opener ?? request.comment.author?.id ?? tokenStore.activeAccountId());
      // Asked again, the edit that stands is the one asked for: a signing it has
      // out ends on the exits it began with.
      setAsked((standing) =>
        standing?.request.comment.id === request.comment.id ? standing : { request, openedAs },
      );
    },
    [opener],
  );
  // THE EDIT GOES WITH THE ACCOUNT IT WAS OPENED UNDER, what was typed with it
  // and nothing said, so none of the card's exits is told (SignOutConfirm.md:77,
  // :81). It stands beside the pages, so the tab's way to another account, by
  // the sign-in screen, does not take it along. While nobody is signed in it
  // stays: its own account may come back to it (:41, :75). Adjusted during
  // render (React's "adjusting state when a prop changes"), so it is never
  // drawn for the other account.
  if (asked !== null && asked.openedAs !== null && opener != null && opener !== asked.openedAs) setAsked(null);
  const request = asked?.request ?? null;
  // A signing may answer after its edit is gone; a later edit stays open.
  const close = () => setAsked((standing) => (standing === asked ? null : standing));
  // The ask as last committed, for the one exit that opens a page: a ref written
  // after commit, never during render (as `comment-editor.tsx`'s `latest`). A
  // layout effect, so no answer comes between the edit's change and it; null
  // once the door itself is gone.
  const drawn = useRef(asked);
  useLayoutEffect(() => {
    drawn.current = asked;
    return () => {
      drawn.current = null;
    };
  }, [asked]);
  return (
    <Door.Provider value={open}>
      {children}
      {request !== null && (
        <Editor
          key={request.comment.id}
          {...request}
          onLeave={() => {
            close();
            request.onLeave();
          }}
          onLeftPart={() => {
            close();
            (request.onLeftPart ?? request.onLeave)();
          }}
          onSigned={() => {
            close();
            request.onSigned();
          }}
          // Off the thread there is no post page under the edit: it leaves,
          // and the post's page opens, its read carrying the mark. Late, it
          // opens no page under the edit that took its place, and where no edit
          // stands any more it does nothing.
          onRemoved={() => {
            const standing = drawn.current;
            close();
            if (standing === null) return;
            request.onLeave();
            if (standing === asked) openPost?.(request.postId, request.threadFrom ?? null);
          }}
        />
      )}
    </Door.Provider>
  );
}

/** Opens a comment's edit over wherever the reader stands; null outside a door. */
export function useOpenCommentEdit(): Open | null {
  return useContext(Door);
}
