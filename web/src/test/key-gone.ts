// AN ACCOUNT THAT CAN NEVER SIGN AGAIN, for the surfaces that say so
// (FeedLockLost.md:27, :37): the fact this browser keeps of a dead lock, and
// what the server says of a backup, each set apart, since only both together
// make the state.

import { HttpResponse } from "msw/http";

import { securityNotices } from "@/lib/session/security-notices";

import { gqlLink } from "./gql-link";

/** The standing card's title and body (FeedLockLost.md:27), as a notice's text reads them. */
export const KEY_GONE_TITLE_LAW = "This account can't sign anymore";
export const KEY_GONE_LINE_LAW =
  "Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account.";
export const KEY_GONE_LAW = `${KEY_GONE_TITLE_LAW}${KEY_GONE_LINE_LAW}`;

/** `account`'s key went with its lock on this browser. */
export function loseTheLock(account: string): void {
  securityNotices.postLockLost(account);
}

export function forgetTheLostLock(account: string): void {
  securityNotices.forget(account);
}

/** What the server answers of the account's backup: none, one, or no answer at all. */
export function backupAnswers(backup: "none" | "one" | "failed") {
  return gqlLink.query("KeyBackupState", () =>
    backup === "failed"
      ? HttpResponse.error()
      : HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "u-viewer",
              keyBackupCreatedAt: backup === "one" ? "2026-08-12T10:00:00Z" : null,
            },
          },
        }),
  );
}

/** The day `settingsAccountOf` says a backup was made. */
export const BACKUP_MADE_AT = "2026-08-12T10:00:00Z";

/** Settings' one read of the account (`SettingsAccount`), with a backup or without one. */
export function settingsAccountOf(backup: "none" | "one", account = "u-viewer") {
  return {
    data: {
      me: {
        __typename: "User",
        id: account,
        handle: "sol",
        email: "sol@example.com",
        emailVerified: true,
        accountState: "MEMBER",
        actorPubkey: "pk",
        passwordChangedAt: null,
        keyBackupCreatedAt: backup === "one" ? BACKUP_MADE_AT : null,
        pendingEmailChange: null,
        preferences: { __typename: "UserPreferences", contentFilteringSeverityLevel: null, defaultLicense: null },
        sessions: [],
      },
    },
  };
}

/** The no-backup sentence, the same on every key-absent notice (KeyElsewhereNoBackup.md:9, :17). */
export const NO_BACKUP_LAW =
  "This account has no backup, so the key can't be brought here yet. Make a recovery code on the device that holds it, then restore it here. Until then, anything you sign waits as pending.";
