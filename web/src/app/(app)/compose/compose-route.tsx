"use client";

// THE COMPOSER'S OWN ADDRESS IS A DOOR TOO (ApplicantFeed.md:49, ProfileApplicant.md:26:
// "NEVER the wizard opens"). An applicant who opens `/compose` by address lands
// where app-open lands for them, under `You can post once you're in.` — the ask
// link's own answer to a reader it cannot serve (VouchAsk.md:15,
// `vouch-ask-view.tsx`). Until the session's account read has answered, nothing
// is drawn, so the wizard never shows for a moment before the answer
// (`reader-state.ts`).
//
// THE DOOR IS THE TAB'S OWN ACCOUNT'S (`useTabOpener`). Another tab's change of
// account is read anew by every tab, and is this tab's only once its reader
// comes back to it (SignOutConfirm.md:75, :77): an edit that stands is not
// taken down for the reading, since it keeps no draft to come back from. An
// answer counts only where it was settled for the opener; another account's
// moves nothing and is told to nobody, and still stands as the opener comes
// back, until its own is read. The wizard does go: what was written stands in
// its own account's draft.

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";

import { REST_PARAM } from "@/lib/compose/post-rest";
import { publishedHref, useTakenElsewhere } from "@/lib/compose/taken-elsewhere";
import type { IdentityStore } from "@/lib/identity/store";
import { POST_LOCKED, useReaderState } from "@/lib/session/reader-state";
import { useTabOpener } from "@/lib/session/tab-follows-account";
import { tokenStore } from "@/lib/session/token-store";
import { carrySnackbar } from "@/lib/ui/carried-snackbar";
import { PostEditRoute } from "./post-edit-route";
import { PostRestSeal } from "./wizard/post-rest-seal";
import { ComposeWizard } from "./wizard/wizard-view";

export function ComposeRoute({
  store,
}: {
  /** Test injection. */
  store?: IdentityStore;
} = {}) {
  const params = useSearchParams();
  const router = useRouter();
  const reader = useReaderState();
  const active = useSyncExternalStore(
    tokenStore.subscribe,
    () => tokenStore.activeAccountId(),
    () => null,
  );
  const opener = useTabOpener();
  const read = reader.settled && reader.account === opener && active === opener;
  const applicant = read && reader.accountState === "APPLICANT";
  // `?reference=` prefills a citation on a NEW post, so it stays with the
  // wizard; only `?post=` names an existing post to edit.
  const post = params.get("post");
  // Adjusted during render (React's "adjusting state when a prop changes"),
  // so nothing is drawn in between.
  const [editing, setEditing] = useState<string | null>(null);
  const edits = post !== null && !applicant && (editing === post || read) ? post : null;
  if (editing !== edits) setEditing(edits);
  // A post taken while its account is away waits here, not in the wizard, which
  // is gone by then; it goes with this page.
  const takenElsewhere = useTakenElsewhere((node) => {
    router.push(publishedHref(node));
    return undefined;
  });

  useEffect(() => {
    if (!applicant) return;
    carrySnackbar(POST_LOCKED);
    router.replace("/");
  }, [applicant, router]);

  if (edits !== null) {
    // Where the edit began, the origin token its menu row carried (`post-menu.ts`);
    // `resume=1`, the return from a restore begun at its key-absent seal.
    return (
      <PostEditRoute postId={edits} from={params.get("from")} resume={params.get("resume") === "1"} store={store} />
    );
  }
  if (post !== null || !read || applicant) return null;
  // A part-landed post's row on `Didn't sign`, opened at its seal (DidntSign.md:43).
  const rest = params.get(REST_PARAM);
  if (rest !== null) return <PostRestSeal key={rest} rowId={rest} store={store} takenElsewhere={takenElsewhere} />;
  return <ComposeWizard store={store} takenElsewhere={takenElsewhere} />;
}
