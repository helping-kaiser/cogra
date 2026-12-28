// The Terms, the Privacy Policy and the Imprint, lifted into outcomes (api-spec.md
// `legalDocument`, `User.termsToAccept`, `acceptTerms`). The documents need no
// session: the join form opens both before an account exists.
//
// A document with no version in force, or none in a language this reader can
// be shown, is a failed read: the page has nothing of its own to show in its
// place.

import type { ApolloClient } from "@apollo/client";

import {
  AcceptTermsDocument,
  LegalDocumentDocument,
  TermsForAccountDocument,
  type LegalDocumentKind,
  type LegalVersionFieldsFragment,
} from "@/__generated__/graphql";
import { ASKED_AS_NOBODY } from "@/lib/apollo-link";
import { inLanguage, legalTexts, type LegalLanguage, type LegalTexts } from "@/lib/legal/language";
import { failed, fetchOutcome, payloadOutcome, success, viewerField, type Outcome } from "./outcome";

/** One version of a document as the page shows it, in the languages it switches between. */
export type LegalReading = {
  readonly version: number;
  readonly texts: LegalTexts<{ readonly language: string; readonly body: string }>;
  /** The Terms version this text is, while the reader still has to accept it; else null. */
  readonly toAccept: number | null;
};

function readingOf(version: LegalVersionFieldsFragment | null | undefined, toAccept: number | null): Outcome<LegalReading> {
  const texts = legalTexts(version?.texts ?? []);
  if (version == null || texts === null) return failed(new Error("no legal text for this reader"));
  return success({ version: version.version, texts, toAccept });
}

/** A document's version in force, for a reader with nothing to accept. */
export async function fetchLegalText(client: ApolloClient, kind: LegalDocumentKind): Promise<Outcome<LegalReading>> {
  const fetched = await fetchOutcome(() =>
    client.query({
      query: LegalDocumentDocument,
      variables: { kind },
      fetchPolicy: "network-only",
      context: { [ASKED_AS_NOBODY]: true },
    }),
  );
  if (fetched.kind !== "success") return fetched;
  return readingOf(fetched.value.legalDocument.inForce, null);
}

/** The Imprint as its page shows it: every language there is, in the page's own order. */
export type ImprintReading = {
  readonly version: number;
  readonly halves: readonly { readonly language: LegalLanguage; readonly body: string }[];
};

/**
 * The Imprint in force, the German text before the English one (Imprint.md):
 * the API's order is no promise, so the page's is made here.
 */
export async function fetchImprint(client: ApolloClient): Promise<Outcome<ImprintReading>> {
  const fetched = await fetchOutcome(() =>
    client.query({
      query: LegalDocumentDocument,
      variables: { kind: "IMPRINT" },
      fetchPolicy: "network-only",
      context: { [ASKED_AS_NOBODY]: true },
    }),
  );
  if (fetched.kind !== "success") return fetched;
  const inForce = fetched.value.legalDocument.inForce;
  const halves = (["de", "en"] as const).flatMap((language) => {
    const text = inLanguage(inForce?.texts ?? [], language);
    return text === null ? [] : [{ language, body: text.body }];
  });
  if (inForce == null || halves.length === 0) return failed(new Error("no imprint for this reader"));
  return success({ version: inForce.version, halves });
}

/**
 * The Terms as the signed-in account meets them: the version waiting for its
 * acceptance, or the one in force once nothing waits. Runs in the guard: an
 * account the server did not resolve is a refusal, never a reader who owes
 * nothing.
 */
export async function fetchTermsForAccount(client: ApolloClient): Promise<Outcome<LegalReading>> {
  const fetched = await viewerField(
    () => client.query({ query: TermsForAccountDocument, fetchPolicy: "network-only" }),
    (data) => data.me && { waiting: data.me.termsToAccept ?? null, inForce: data.legalDocument.inForce },
  );
  if (fetched.kind !== "success") return fetched;
  const { waiting, inForce } = fetched.value;
  return waiting === null ? readingOf(inForce, null) : readingOf(waiting, waiting.version);
}

/**
 * Accepts the Terms version the page showed. BAD_INPUT is a version CoGra has
 * announced a newer one after: the page reads the text again.
 */
export async function acceptTerms(client: ApolloClient, version: number): Promise<Outcome<void>> {
  const outcome = await payloadOutcome(
    () => client.mutate({ mutation: AcceptTermsDocument, variables: { input: { version } } }),
    (data) => data.acceptTerms.userErrors,
    (data) => data.acceptTerms.user,
  );
  return outcome.kind === "success" ? success(undefined) : outcome;
}
