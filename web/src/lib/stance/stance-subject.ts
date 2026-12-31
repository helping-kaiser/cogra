// WHAT A STANCE'S `Didn't sign` ROW NAMES ITS TARGET BY (DidntSign.md:7;
// `didntSign.unsigned.name` and `.mark`): a post by its title over its cover,
// a comment by its first line, a person by their name over their circle, an
// applicant by their handle. The kept picks' own readings of the same targets
// (`kept-preview.ts`), without the byline the board does not draw here.

import { bodyIsSensitive } from "@/lib/content/body";
import { firstLine, postTitle } from "@/lib/content/naming";
import { commentPreview, postPreview, profilePreview } from "./kept-preview";
import type { StanceSubject } from "./stance-row";

/** A post: a cover under a veil is not shown outside it. */
export function postSubject(
  post: Parameters<typeof postPreview>[0] & Parameters<typeof bodyIsSensitive>[0],
): StanceSubject {
  const { removed, src } = postPreview(post);
  return {
    name: removed ?? postTitle(post),
    mark: { kind: "cover", url: bodyIsSensitive(post) ? null : src },
  };
}

export function commentSubject(comment: Parameters<typeof commentPreview>[0]): StanceSubject {
  const { removed } = commentPreview(comment);
  return {
    name: removed ?? (firstLine(comment.content?.value ?? "") || "A comment"),
    mark: { kind: "comment" },
  };
}

export function personSubject(person: Parameters<typeof profilePreview>[0]): StanceSubject {
  const { removed, name, src } = profilePreview(person);
  return { name: removed ?? name, mark: { kind: "person", handle: person.handle, avatarUrl: src } };
}

/** An applicant, by the handle alone; no picture of theirs is read before they are in. */
export function applicantSubject(handle: string): StanceSubject {
  return { name: `@${handle}`, mark: { kind: "person", handle, avatarUrl: null } };
}
