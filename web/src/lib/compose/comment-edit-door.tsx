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
import { createContext, useCallback, useContext, useState, type ComponentType, type ReactNode } from "react";

import type { Removal } from "@/lib/api/removal-api";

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
 * on either exit before handing the exit back to the card.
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
  const [request, setRequest] = useState<CommentEditAsk | null>(null);
  const open = useCallback<Open>((asked) => setRequest(asked), []);
  return (
    <Door.Provider value={open}>
      {children}
      {request !== null && (
        <Editor
          key={request.comment.id}
          {...request}
          onLeave={() => {
            setRequest(null);
            request.onLeave();
          }}
          onSigned={() => {
            setRequest(null);
            request.onSigned();
          }}
          // Off the thread there is no post page under the edit: it leaves,
          // and the post's page opens, its read carrying the mark.
          onRemoved={() => {
            setRequest(null);
            request.onLeave();
            openPost?.(request.postId, request.threadFrom ?? null);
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
