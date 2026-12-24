// The three outcome tiers of every API call — `failed` / `refused` /
// `success` (api-spec.md § Errors are tiered; Android's Outcome.kt twin).

import { CombinedGraphQLErrors } from "@apollo/client/errors";

import type { ErrorCode } from "@/__generated__/graphql";
import { reportFault } from "@/lib/report-fault";

export type UserError = {
  message: string;
  code: ErrorCode;
  field: readonly string[] | null;
};

export type Outcome<T> =
  | { readonly kind: "success"; readonly value: T }
  | { readonly kind: "refused"; readonly errors: readonly UserError[] }
  | { readonly kind: "failed"; readonly cause: unknown };

export function success<T>(value: T): Outcome<T> {
  return { kind: "success", value };
}

export function refused(errors: readonly UserError[]): Outcome<never> {
  return { kind: "refused", errors };
}

export function failed(cause: unknown): Outcome<never> {
  return { kind: "failed", cause };
}

/**
 * A call that failed, recorded once, here where its result is read: its cause
 * picks a sentence further up and is dropped there. A `failed` built from an
 * outcome already in hand is not a second one.
 */
function failedCall(cause: unknown): Outcome<never> {
  reportFault("an API call", cause);
  return failed(cause);
}

/** The refusal a null viewer read and an errors-array UNAUTHENTICATED share. */
export function unauthenticated(): Outcome<never> {
  return refused([
    { code: "UNAUTHENTICATED", message: "no viewer for this request", field: null },
  ]);
}

/**
 * A viewer-scoped read: run the query and unwrap the picked field — a
 * null viewer field is the shared UNAUTHENTICATED refusal, so the guard
 * treats a stale access token and an explicit refusal the same way.
 */
export async function viewerField<D, T>(
  call: () => Promise<{ data: D | undefined; error?: unknown }>,
  pick: (data: D) => T | null | undefined,
): Promise<Outcome<T>> {
  const fetched = await fetchOutcome(call);
  if (fetched.kind !== "success") return fetched;
  const value = pick(fetched.value);
  if (value === null || value === undefined) return unauthenticated();
  return success(value);
}

export function hasCode(outcome: Outcome<unknown>, code: ErrorCode): boolean {
  return outcome.kind === "refused" && outcome.errors.some((e) => e.code === code);
}

/**
 * Whether CoGra refused this because the account is frozen (auth.md "A frozen
 * account"). It stays in the `failed` tier on purpose: a frozen account's
 * write is not answered for good, so whatever a caller keeps for its next try
 * it keeps here, and the screen itself follows the freeze
 * (`session/account-freeze.ts`).
 */
export function refusedAsFrozen(outcome: Outcome<unknown>): boolean {
  return (
    outcome.kind === "failed" &&
    CombinedGraphQLErrors.is(outcome.cause) &&
    outcome.cause.errors.some((e) => e.extensions?.code === "ACCOUNT_FROZEN")
  );
}

// Four deliberate lifts out of the transport tier: UNAUTHENTICATED, so
// the auth guard can refresh-and-replay on it; RATE_LIMITED, because a
// deliberate backoff rendered as "can't reach the server" misleads; and
// FORBIDDEN and EMAIL_NOT_VERIFIED, for the same reason as RATE_LIMITED
// and with more at stake. The guard replays only on UNAUTHENTICATED.
//
// A MEMBERSHIP REFUSAL IS AN ANSWER, NOT A FAULT. Acting mutations read
// the account state live and refuse a non-member at the transport tier
// (`crates/api/src/schema/mutation.rs`: "a transport fault otherwise,
// never a userError: `EMAIL_NOT_VERIFIED` while the address is unproven,
// `FORBIDDEN` for every other non-member"), so an account that cannot act
// yet — an applicant whose email is not verified — was told the server
// could not be reached. It can; it said no. Lifted, either code reaches
// the same `writeRefusalMessage`
// vocabulary every other refusal does, and the reader is answered rather
// than sent to check their connection.
function classify(error: unknown): Outcome<never> {
  if (CombinedGraphQLErrors.is(error)) {
    if (error.errors.some((e) => e.extensions?.code === "UNAUTHENTICATED")) {
      return unauthenticated();
    }
    if (error.errors.some((e) => e.extensions?.code === "RATE_LIMITED")) {
      return refused([
        { code: "RATE_LIMITED", message: "too many attempts, wait before retrying", field: null },
      ]);
    }
    for (const code of ["FORBIDDEN", "EMAIL_NOT_VERIFIED"] as const) {
      if (error.errors.some((e) => e.extensions?.code === code)) {
        return refused([{ code, message: "this account may not act yet", field: null }]);
      }
    }
  }
  return failedCall(error);
}

/**
 * A failure that carried no answer: the request left, or may have left, and
 * no HTTP response was read. The Fetch standard rejects with a `TypeError` on
 * a network error and with the signal's abort reason on an abort — an
 * `AbortError`, or a `TimeoutError` from `AbortSignal.timeout`
 * (fetch.spec.whatwg.org, "fetch() method"). Everything else that fails
 * (`ServerError`, `ServerParseError`, GraphQL errors, a contract break) was
 * answered.
 */
export function answerLost(outcome: Outcome<unknown>): boolean {
  if (outcome.kind !== "failed") return false;
  const { cause } = outcome;
  if (!(cause instanceof Error || cause instanceof DOMException)) return false;
  return ["TypeError", "AbortError", "TimeoutError"].includes(cause.name);
}

/**
 * Transport split: run an Apollo call and lift its result into an outcome.
 * Apollo v4 surfaces GraphQL errors on `result.error` under the default
 * error policy and rejects on link-level faults — both land in `failed`.
 */
export async function fetchOutcome<D>(
  call: () => Promise<{ data: D | undefined; error?: unknown }>,
): Promise<Outcome<D>> {
  let result: { data: D | undefined; error?: unknown };
  try {
    result = await call();
  } catch (error) {
    return classify(error);
  }
  if (result.error !== undefined) return classify(result.error);
  if (result.data === undefined || result.data === null) {
    return failedCall(new Error("response carried no data"));
  }
  return success(result.data);
}

/**
 * Payload split: the named result field is null exactly when userErrors is
 * non-empty; null with an empty list is a server-contract break.
 */
export function payload<T>(
  errors: readonly UserError[],
  value: T | null | undefined,
): Outcome<T> {
  if (errors.length > 0) return refused(errors);
  if (value === null || value === undefined) {
    return failedCall(new Error("null result without userErrors"));
  }
  return success(value);
}

/** Both splits in one motion, for the common payload-carrying mutation. */
export async function payloadOutcome<D, T>(
  call: () => Promise<{ data: D | undefined; error?: unknown }>,
  errorsOf: (data: D) => readonly UserError[],
  valueOf: (data: D) => T | null | undefined,
): Promise<Outcome<T>> {
  const fetched = await fetchOutcome(call);
  if (fetched.kind !== "success") return fetched;
  return payload(errorsOf(fetched.value), valueOf(fetched.value));
}
