// Session and account calls, lifted into outcomes (api-spec.md
// § Mutations → Conventions).

import type { ApolloClient } from "@apollo/client";

import {
  BorrowedViewDocument,
  ConfirmPasswordResetDocument,
  KeyBackupDocument,
  CreateKeyBackupChallengeDocument,
  DismissVouchBackDocument,
  LogInDocument,
  MeDocument,
  PasswordResetLinkDocument,
  RefreshSessionDocument,
  RequestPasswordResetDocument,
  UploadKeyBackupDocument,
  type BorrowedViewQuery,
  type MeQuery,
} from "@/__generated__/graphql";
import {
  fetchOutcome,
  payloadOutcome,
  success,
  viewerField,
  type Outcome,
} from "./outcome";
import { ASKED_AS_NOBODY, SKIP_SESSION_READINESS } from "@/lib/apollo-link";
import type { RefreshExecutor } from "@/lib/session/refresher";
import type { SessionAuth } from "@/lib/session/token-store";

export type MeUser = NonNullable<MeQuery["me"]>;

/** The actor a reader without a view of their own borrows one from. */
export type BorrowedVantage = NonNullable<BorrowedViewQuery["borrowedView"]>;

/**
 * Lifts a payload's `AuthSession` into the stored shape. A non-null auth
 * without its user is a server-contract break — the null feeds `payload`'s
 * null-without-userErrors failure.
 */
export function sessionAuthOf(
  auth:
    | { accessToken: string; refreshToken: string; user: { id: string } | null }
    | null
    | undefined,
): SessionAuth | null {
  if (auth == null || auth.user === null) return null;
  return {
    accessToken: auth.accessToken,
    refreshToken: auth.refreshToken,
    accountId: auth.user.id,
  };
}

/**
 * A successful login's payload: the token pair plus the pending
 * refresh-token-reuse security event, delivered exactly once by the
 * first login after detection (auth.md "Reuse detection").
 */
export type LoginGrant = {
  readonly auth: SessionAuth;
  readonly reuseDetectedAt: string | null;
};

export function logIn(
  client: ApolloClient,
  email: string,
  password: string,
  deviceLabel: string | null,
): Promise<Outcome<LoginGrant>> {
  return payloadOutcome(
    () =>
      client.mutate({
        mutation: LogInDocument,
        variables: { input: { email, password, deviceLabel } },
        context: { [ASKED_AS_NOBODY]: true },
      }),
    (data) => data.logIn.userErrors,
    (data) => {
      const auth = sessionAuthOf(data.logIn.auth);
      return auth === null ? null : { auth, reuseDetectedAt: data.logIn.reuseDetectedAt ?? null };
    },
  );
}

export function refreshExecutor(client: ApolloClient): RefreshExecutor {
  return (refreshToken) =>
    payloadOutcome(
      () =>
        client.mutate({
          mutation: RefreshSessionDocument,
          variables: { input: { refreshToken } },
          // The one operation that does not wait for the session to settle:
          // it is what settles it (`apollo-link.ts`).
          context: { [SKIP_SESSION_READINESS]: true },
        }),
      (data) => data.refreshSession.userErrors,
      (data) => sessionAuthOf(data.refreshSession.auth),
    );
}

/** One of api-spec.md's two deliberately-silent verbs — never a userError. */
export function requestPasswordReset(
  client: ApolloClient,
  email: string,
): Promise<Outcome<boolean>> {
  return payloadOutcome(
    () =>
      client.mutate({
        mutation: RequestPasswordResetDocument,
        variables: { input: { email } },
        context: { [ASKED_AS_NOBODY]: true },
      }),
    () => [],
    (data) => data.requestPasswordReset.ok,
  );
}

export function confirmPasswordReset(
  client: ApolloClient,
  resetToken: string,
  newPassword: string,
): Promise<Outcome<true>> {
  return payloadOutcome(
    () =>
      client.mutate({
        mutation: ConfirmPasswordResetDocument,
        variables: { input: { resetToken, newPassword } },
        context: { [ASKED_AS_NOBODY]: true },
      }),
    (data) => data.confirmPasswordReset.userErrors,
    (data) => (data.confirmPasswordReset.ok === true ? true : null),
  );
}

/**
 * The login email of the account a live reset link resets — read-only, never
 * consuming (api-spec.md `passwordResetLink`). Null alike for a link used, one
 * past its time and a token nothing knows: ResetExpired never says which.
 */
export async function checkPasswordResetLink(
  client: ApolloClient,
  token: string,
): Promise<Outcome<string | null>> {
  const fetched = await fetchOutcome(() =>
    client.query({
      query: PasswordResetLinkDocument,
      variables: { token },
      fetchPolicy: "network-only",
      context: { [ASKED_AS_NOBODY]: true },
    }),
  );
  if (fetched.kind !== "success") return fetched;
  return success(fetched.value.passwordResetLink?.email ?? null);
}

/**
 * The viewer's newest backup blob (base64), null when none was ever
 * uploaded. Guarded by the caller.
 */
export async function fetchKeyBackup(client: ApolloClient): Promise<Outcome<string | null>> {
  const me = await viewerField(
    () => client.query({ query: KeyBackupDocument, fetchPolicy: "network-only" }),
    (data) => data.me,
  );
  if (me.kind !== "success") return me;
  return success(me.value.keyBackup);
}

/** The challenge an upload must spend (auth.md "Key recovery"). */
export function createKeyBackupChallenge(client: ApolloClient): Promise<Outcome<string>> {
  return payloadOutcome(
    () => client.mutate({ mutation: CreateKeyBackupChallengeDocument }),
    (data) => data.createKeyBackupChallenge.userErrors,
    (data) => data.createKeyBackupChallenge.challenge,
  );
}

export function uploadKeyBackup(
  client: ApolloClient,
  blob: string,
  challenge: string,
  signature: string,
): Promise<Outcome<true>> {
  return payloadOutcome(
    () =>
      client.mutate({
        mutation: UploadKeyBackupDocument,
        variables: { input: { blob, challenge, signature } },
      }),
    (data) => data.uploadKeyBackup.userErrors,
    (data) => (data.uploadKeyBackup.ok === true ? true : null),
  );
}

/** Puts the vouch-back prompt away for good, on every device — account state. */
export function dismissVouchBack(client: ApolloClient): Promise<Outcome<true>> {
  return payloadOutcome(
    () => client.mutate({ mutation: DismissVouchBackDocument }),
    (data) => data.dismissVouchBack.userErrors,
    (data) => (data.dismissVouchBack.user?.vouchBackDismissed === true ? true : null),
  );
}

/** The viewer, live. */
export function fetchMe(client: ApolloClient): Promise<Outcome<MeUser>> {
  return viewerField(
    () => client.query({ query: MeDocument, fetchPolicy: "network-only" }),
    (data) => data.me,
  );
}

/**
 * Whose view this reader browses from, for the borrowed-view band.
 *
 * NULL IS AN ANSWER HERE, not a missing viewer: it is the contract saying
 * this reader's view is their own. So this is the plain fetch rather than
 * `viewerField`, whose null means UNAUTHENTICATED — lifting a landed
 * member's answer into a refusal would send the guard chasing a refresh
 * for a question that was answered.
 */
export function fetchBorrowedView(
  client: ApolloClient,
): Promise<Outcome<BorrowedVantage | null>> {
  return fetchOutcome(() =>
    client.query({ query: BorrowedViewDocument, fetchPolicy: "network-only" }),
  ).then((outcome) =>
    outcome.kind === "success" ? success(outcome.value.borrowedView ?? null) : outcome,
  );
}
