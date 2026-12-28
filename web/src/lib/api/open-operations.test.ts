// @vitest-environment node
//
// The operations nobody's account asks (api-spec.md, auth.md "Access token"):
// the server answers them whatever token rides along, and the session gate lets
// them go when the session they waited beside has ended. The names are the
// server's own table (`OPEN`, crates/api/src/bearer_gate.rs), held literally.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Kind, type DocumentNode } from "graphql";
import { describe, expect, it } from "vitest";

import * as generated from "@/__generated__/graphql";

/** The server's table, less `passwordResetLinkCheck`, which this client never asks. */
const OPEN = [
  "appVersions",
  "confirmAccountDeletion",
  "confirmPasswordReset",
  "emailChangeLinkCheck",
  "hostPublicKey",
  "inviteLinkCheck",
  "legalDocument",
  "logIn",
  "passwordResetLink",
  "refreshSession",
  "register",
  "requestPasswordReset",
  "resendVerificationEmail",
  "verifyEmail",
];

/** Open, and never marked. */
const UNMARKED = [
  // Asked inside an account's signing, so it stops with its asker.
  "hostPublicKey",
  // Skips the gate altogether (`SKIP_SESSION_READINESS`).
  "refreshSession",
];
const MARKED = OPEN.filter((name) => !UNMARKED.includes(name));

/** The root fields of a generated document. */
function roots(name: string): string[] {
  const document = (generated as unknown as Record<string, DocumentNode>)[name];
  return document.definitions.flatMap((definition) =>
    definition.kind === Kind.OPERATION_DEFINITION
      ? definition.selectionSet.selections.flatMap((field) => (field.kind === Kind.FIELD ? [field.name.value] : []))
      : [],
  );
}

const source = join(process.cwd(), "src");
const files = readdirSync(source, { recursive: true, encoding: "utf8" })
  .map((file) => file.replaceAll("\\", "/"))
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$|__generated__/.test(file));

/** Every call through the Apollo client, with the text up to the next one. */
const calls = files.flatMap((file) => {
  const parts = readFileSync(join(source, file), "utf8").split(/\b(?:query|mutation): (?=\w+Document\b)/);
  return parts.slice(1).map((text) => ({
    file,
    document: /^\w+/.exec(text)![0],
    marked: text.includes("[ASKED_AS_NOBODY]: true"),
  }));
});

describe("the operations no account asks", () => {
  it("are marked, and nothing else is", () => {
    const marked = new Set(calls.filter((call) => call.marked).flatMap((call) => roots(call.document)));
    expect([...marked].sort()).toEqual(MARKED);
  });

  it("are marked at every call the browser makes of them", () => {
    const bare = calls.filter(
      (call) =>
        call.file.startsWith("lib/api/") &&
        !call.marked &&
        roots(call.document).every((name) => MARKED.includes(name)),
    );
    expect(bare).toEqual([]);
  });
});
