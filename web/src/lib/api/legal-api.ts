// The Terms and the Privacy Policy, lifted into outcomes (api-spec.md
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
import { legalTexts, type LegalTexts } from "@/lib/legal/language";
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
    client.query({ query: LegalDocumentDocument, variables: { kind }, fetchPolicy: "network-only" }),
  );
  if (fetched.kind !== "success") return fetched;
  return readingOf(fetched.value.legalDocument.inForce, null);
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
