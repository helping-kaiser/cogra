// What a new password's field says, on every form that takes one: the join
// form, the reset and the password change. The limits the figures name are
// `registration-rules.ts`'s.

/** The hint under the field before anything is wrong. */
export const PASSWORD_HINT = "At least 12 characters.";

/** The length rule's lines, by what `passwordLength` answers. */
export const LENGTH_LINES = {
  short: "A password is at least 12 characters.",
  long: "A password is at most 128 characters.",
} as const;

/** The server's WEAK_PASSWORD. */
export const BREACHED = "That password has turned up in a data breach — pick another one.";
