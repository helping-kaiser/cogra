// A FAULT THE SCREEN ABSORBS LEAVES ONE LINE IN THE BROWSER'S OWN CONSOLE, so a
// bug of ours and a lost connection can be told apart by whoever looks. The line
// is where it happened and what kind of thing was thrown: the error's name and
// the API's error codes. NEVER ITS MESSAGE, its data or what was asked. A
// message can quote a token, a code or a stored text back at its reader
// (`JSON.parse` quotes the text it could not read). Nothing leaves the device.

import { CombinedGraphQLErrors } from "@apollo/client/errors";

/** An error class's name; anything else a thrown object calls itself is not printed. */
const NAME = /^[A-Za-z][A-Za-z0-9]{0,40}$/;

/** An `ErrorCode` as the API writes them. */
const CODE = /^[A-Z][A-Z_]{0,40}$/;

function kindOf(cause: unknown): string {
  if (CombinedGraphQLErrors.is(cause)) {
    const codes = cause.errors
      .map((error) => error.extensions?.code)
      .filter((code): code is string => typeof code === "string" && CODE.test(code));
    return ["CombinedGraphQLErrors", ...new Set(codes)].join(" ");
  }
  if (cause instanceof Error || cause instanceof DOMException) return NAME.test(cause.name) ? cause.name : "Error";
  return typeof cause;
}

/** Writes that `where`, a fixed name of a place in the code, failed with `cause`. */
export function reportFault(where: string, cause: unknown): void {
  console.warn(`cogra: ${where} failed (${kindOf(cause)})`);
}

/**
 * Runs a step whose failure must not stop what comes after it, and says so
 * where it fails.
 */
export async function bestEffort(where: string, step: () => Promise<unknown>): Promise<void> {
  try {
    await step();
  } catch (cause) {
    reportFault(where, cause);
  }
}
