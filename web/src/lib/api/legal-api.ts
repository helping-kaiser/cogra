// The Terms and the Privacy Policy, lifted into an outcome (api-spec.md
// `legalDocument`). No session is needed: the join form opens both before an
// account exists.
//
// A document with no version in force, or none in a language this reader can
// be shown, is a failed read: the page has nothing of its own to show in its
// place.

import type { ApolloClient } from "@apollo/client";

import { LegalDocumentDocument, type LegalDocumentKind } from "@/__generated__/graphql";
import { textForReader } from "@/lib/legal/language";
import { failed, fetchOutcome, success, type Outcome } from "./outcome";

/** One document's text in force, in the language the reader gets. */
export type LegalText = { readonly language: string; readonly body: string };

export async function fetchLegalText(client: ApolloClient, kind: LegalDocumentKind): Promise<Outcome<LegalText>> {
  const fetched = await fetchOutcome(() =>
    client.query({ query: LegalDocumentDocument, variables: { kind }, fetchPolicy: "network-only" }),
  );
  if (fetched.kind !== "success") return fetched;
  const text = textForReader(fetched.value.legalDocument.inForce?.texts ?? []);
  if (text === null) return failed(new Error(`no ${kind} text in force for this reader`));
  return success({ language: text.language, body: text.body });
}
