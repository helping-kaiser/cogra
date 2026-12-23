"use client";

// SIGN IN (design/designs/canonical/screens/SignIn.jsx; behavior/SignIn.md,
// SignInError.md, SignInExpired.md, SignInLimited.md) on the task page's anatomy under the
// entry head — Back to the landing, the fields, the commit that waits, and the
// link stack flush with the gutter (Android's LoginScreen/LoginViewModel). Success
// only writes the token store (phase flips navigate: web.md "Routes") — the
// signed-in redirect below covers a fresh login and an already-signed-in
// visit.
//
// THE DEVICE LOCK'S LEG RIDES INSIDE THE PRESS (sign-out-custody §3.5). The
// fresh session is held, NOT committed, while the leg runs: a locked slot of
// this account is released with the password still in hand and put back,
// and a ticked "don't remember" obtains its lock — the sign-in refuses to
// complete until one is held (PR-61). Only then are the tokens committed, so
// no signed-in render ever reads a locked slot. A leg that is not ready keeps
// the session and says why (SignIn.md:73-77); the retry press runs the leg
// again without a second login.
//
// OVER THE JOIN LAYER (SignIn.md:7-11, :87): opened from the join form that
// stands over a signed-in account, SignIn is a layer too — the signed-in visit
// does not send it away, its arrow brings the form back, and a sign-in taken
// here switches this device to that account exactly as Create account does.
//
// THE INSTALLED WEB APP OPENS ON ITS SIGN-IN (SignIn.md:3, :101): its root is
// this screen, never the landing, so with no place beneath the header stands
// with no arrow and Back is the platform's. Opened from inside, the arrow and
// system Back both open the bare feed (`system-back.ts`). Until the browser has
// said which it is, no arrow stands.

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useApolloClient } from "@apollo/client/react";

import type { ErrorCode } from "@/__generated__/graphql";
import { APK_HREF, APK_LINE } from "@/lib/ui/apk-download";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { answeredFaultLine, NOT_THROUGH_LINE } from "@/lib/ui/error-messages";
import { logIn, type LoginGrant } from "@/lib/api/auth-api";
import type { DeviceLockEngine, SignInLeg } from "@/lib/identity/device-lock";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import { useLeftScreen } from "@/lib/legal/left-screen";
import { deviceLabel } from "@/lib/session/device-label";
import { takeSessionEnded } from "@/lib/session/ended-session";
import { afterSignIn } from "@/lib/session/held-link";
import { useInstalledApp } from "@/lib/session/installed-app";
import { useAuthPhase, useTokenStore } from "@/lib/session/provider";
import { useDeviceLock } from "@/lib/session/runtime";
import { securityNotices, type SecurityNotices } from "@/lib/session/security-notices";
import { Checkbox } from "@/lib/ui2/checkbox";
import { FormPasswordField, FormTextField } from "@/lib/ui2/form-fields";
import { LegalDoors } from "@/lib/ui2/legal-doors";
import { LinkRow, LinkStack } from "@/lib/ui2/link-stack";
import { NOT_A_RETRY_LIMIT_LINE, TaskPage } from "@/lib/ui2/task-page";
import { useSlowAnswer, WaitingCommit } from "@/lib/ui2/waiting-commit";
import { SystemBack, useOpenedOverPlace } from "./system-back";

/** The sign-in family's registered prefix — SignIn, SignInError, SignInExpired, SignInLimited (nodes.json `signIn`, round 28). */
const SIGN_IN: DataNode = { path: "signIn" };

/** SignIn.md:75 — the drawn line when no answer reaches the device. */
const NO_ANSWER = "That didn't send. Try again.";

/** What the form holds while its reader is on a legal page it opened (SignIn.md:105). */
type LeftForm = {
  readonly email: string;
  readonly password: string;
  readonly dontRemember: boolean;
  readonly error: ErrorCode | null;
  readonly failedLine: string | null;
  readonly signedOut: boolean;
};

function loginMessage(code: ErrorCode): string {
  switch (code) {
    case "INVALID_CREDENTIALS":
      return "That email and password don't match.";
    // The login backoff (SignInLimited.md): no figure, no countdown, the same
    // whether or not the email has an account.
    case "RATE_LIMITED":
      return "Too many tries in a row. Wait a moment, then try again.";
    // SignIn.md:77 — any other answered refusal (INTERNAL, a BAD_INPUT naming
    // no field) is the not-through line, never the shared generic copy.
    default:
      return NOT_THROUGH_LINE;
  }
}

/**
 * The line of a leg that is not ready. A lock the server refuses, for its limit
 * or otherwise, reads the refused lock's line (SignIn.md:73). No answer, and a
 * locked set that could not be opened, read the no-answer line (:75). A leg that
 * broke off here, null, is this device's own refusal (:77; NetworkError.md:7).
 */
function legLine(leg: Extract<SignInLeg, { ready: false }> | null): string {
  if (leg === null) return NOT_THROUGH_LINE;
  return leg.fault === "limited" || leg.fault === "refused" ? NOT_A_RETRY_LIMIT_LINE : NO_ANSWER;
}

export function LoginForm({
  joinLayer = null,
  identity = identityStore,
  notices = securityNotices,
  deviceLock,
}: {
  /** The join form's address when SignIn opened from it over the signed-in state. */
  joinLayer?: string | null;
  /** Test injection. */
  identity?: IdentityStore;
  notices?: SecurityNotices;
  deviceLock?: DeviceLockEngine;
} = {}) {
  const client = useApolloClient();
  const store = useTokenStore();
  const phase = useAuthPhase();
  const router = useRouter();
  const installed = useInstalledApp();
  const overPlace = useOpenedOverPlace();
  const clientLock = useDeviceLock();
  const lock = deviceLock ?? clientLock;

  const { returned, leave } = useLeftScreen<LeftForm>("signIn");
  const [email, setEmail] = useState(returned?.email ?? "");
  const [password, setPassword] = useState(returned?.password ?? "");
  const [dontRemember, setDontRemember] = useState(returned?.dontRemember ?? false);
  const [inProgress, setInProgress] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(returned?.error ?? null);
  /** The line of a press that failed outside a refusal — no answer, or an answer on the transport tier. */
  const [failedLine, setFailedLine] = useState<string | null>(returned?.failedLine ?? null);
  /** A session the leg did not finish with — the retry runs the leg again on it. */
  const held = useRef<LoginGrant | null>(null);
  /** PR-62's dead locks seen on an earlier press and not yet said, by account. */
  const lockLost = useRef(new Set<string>());

  /** SignInExpired: this sign-in opened because the session ended mid-use. */
  const [signedOut, setSignedOut] = useState(returned?.signedOut ?? false);
  useEffect(() => {
    // THE RULE IS DISABLED DELIBERATELY: the mark lives in this tab's
    // sessionStorage, which the server render cannot read, so it is read
    // after hydration — React's documented pattern for content that differs
    // between server and client (react.dev, hydrateRoot, "Handling different
    // client and server content").
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (takeSessionEnded()) setSignedOut(true);
  }, []);

  useEffect(() => {
    // A sign-in begun from the email change's signed-out landing goes back
    // to it, where the held link's side applies (`held-link.ts`).
    if (phase === "signedIn" && joinLayer === null) router.replace(afterSignIn());
  }, [phase, router, joinLayer]);

  const canSubmit = email !== "" && password !== "" && !inProgress;
  const fault = error !== null ? loginMessage(error) : failedLine;
  // SignIn.md: the ways out refuse a press from 200ms after the press until the answer.
  const exitsHeld = useSlowAnswer(inProgress);

  const backHref = joinLayer ?? (installed === true ? "/feed" : "/");
  const arrowStands = joinLayer !== null || installed === false || (installed === true && overPlace === true);
  // Over the join layer the step beneath is the form itself, so Back is taken
  // only where the form's address was opened cold. A reader signed in when the
  // screen opens is on the way out of it, and Back is not taken for them.
  const takesBack =
    installed === true && (joinLayer === null ? phase === "signedOut" && overPlace === true : overPlace === false);
  // Kept once taken: a session beginning here is leaving by its own navigation,
  // and giving the entry back then would be a traversal that cancels it.
  const [backTaken, setBackTaken] = useState(false);
  if (takesBack && !backTaken) setBackTaken(true);

  /** Credentials changed: a session held for the old ones is not this sign-in's. */
  const dropHeld = () => {
    held.current = null;
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    setInProgress(true);
    // A line the server answered stands until this press, never cleared by
    // typing (SignIn.md: only a local format line re-checks live).
    setError(null);
    setFailedLine(null);
    let grant = held.current;
    if (grant === null) {
      const outcome = await logIn(client, email.trim(), password, deviceLabel());
      if (outcome.kind !== "success") {
        setInProgress(false);
        if (outcome.kind === "refused") setError(outcome.errors[0].code);
        // An INTERNAL rides the errors array, so it arrives as `failed`: it
        // was answered (SignIn.md:77), only a lost request is SignIn.md:75.
        else setFailedLine(answeredFaultLine(outcome.cause) ?? NO_ANSWER);
        return;
      }
      grant = outcome.value;
    }
    const { accountId, accessToken } = grant.auth;
    const leg = await lock.signIn(accountId, password, accessToken, dontRemember).catch(() => null);
    if (leg?.lockLost) lockLost.current.add(accountId);
    if (leg === null || !leg.ready) {
      held.current = grant;
      setInProgress(false);
      setFailedLine(legLine(leg));
      return;
    }
    held.current = null;
    setInProgress(false);
    // The notices post before the token save: saving flips the auth phase
    // and this form unmounts on the redirect, so the shell's banner must
    // already be pending (auth.md "Reuse detection" — delivered exactly
    // once, a dropped notice never comes back). The reuse notice is kept on
    // this device for the account signing in, not the one still active.
    if (grant.reuseDetectedAt !== null) notices.post(grant.reuseDetectedAt, accountId);
    lockLost.current.forEach((account) => notices.postLockLost(account));
    lockLost.current.clear();
    // Over the join layer the signed-in phase does not flip, so the switch
    // is done here: the cache read as the other account is emptied before
    // this one renders, nothing is revoked, and the app opens where app-open
    // lands (SignIn.md:11).
    if (joinLayer !== null) await client.clearStore();
    store.save(grant.auth);
    // Recorded per account, after save() sets the active account custody
    // resolves by — always written, so an unchecked login clears an
    // earlier flag (auth.md "Sign-out").
    await identity.setEphemeral(dontRemember);
    if (joinLayer !== null) router.replace("/");
  };

  return (
    <TaskPage
      node={SIGN_IN}
      entrance
      backHref={backHref}
      bandOnly={!arrowStands}
      backLabel="Back"
      backHeld={exitsHeld}
      title="Sign in to CoGra"
      lead={signedOut ? "You've been signed out." : undefined}
    >
      {backTaken && installed === true && <SystemBack href={backHref} held={exitsHeld} />}
      <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-4" noValidate>
        <FormTextField
          label="Email"
          kind="email"
          autoComplete="username"
          value={email}
          onChange={(value) => {
            setEmail(value);
            dropHeld();
          }}
          node={part(SIGN_IN, "email")}
        />
        <FormPasswordField
          label="Password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            dropHeld();
          }}
          autoComplete="current-password"
          node={part(SIGN_IN, "password")}
        />
        <Checkbox
          label="Don't remember this account on this device"
          checked={dontRemember}
          onChange={setDontRemember}
          node={part(SIGN_IN, "forget")}
        />
        {/* THE ONE FAULT SLOT, right above Sign in (SignInError.jsx,
            SignInLimited.jsx `fault`): the refusal, the backoff and the
            no-answer line all stand here, each until the next press. */}
        {fault !== null && (
          <p role="alert" {...testAttributes(part(SIGN_IN, "fault"))} className="m-0 text-body-medium text-error">
            {fault}
          </p>
        )}
        <WaitingCommit
          label="Sign in"
          busyLabel="Signing in…"
          reason="Waiting for your email and password"
          waiting={email === "" || password === ""}
          busy={inProgress}
          node={part(SIGN_IN, "commit")}
        />
      </form>
      <LinkStack>
        <LinkRow href="/reset" node={part(SIGN_IN, "forgot")} held={exitsHeld}>
          Forgot password?
        </LinkRow>
        <LinkRow href="/join" node={part(SIGN_IN, "invite")} held={exitsHeld}>
          New here? Enter your invite
        </LinkRow>
        <LinkRow href="/feed" node={part(SIGN_IN, "browse")} held={exitsHeld}>
          Just looking? Browse the feed →
        </LinkRow>
        {/* A static file under public/, staged by `make web-apk` — a plain
            anchor, since it leaves the router entirely. */}
        <LinkRow href={APK_HREF} download node={part(SIGN_IN, "apk")} held={exitsHeld}>
          {APK_LINE}
        </LinkRow>
      </LinkStack>
      <LegalDoors
        node={part(SIGN_IN, "legal")}
        held={exitsHeld}
        onLeave={() => leave({ email, password, dontRemember, error, failedLine, signedOut })}
      />
    </TaskPage>
  );
}
