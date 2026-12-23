"use client";

// JOIN (design/designs/canonical/screens/Join.jsx, JoinErrors.jsx; behavior/
// Join.md, JoinErrors.md): the invite link's check, then the application form
// under its inviter's face — Android's InviteEntry/Apply folded into the link
// route, since the route carries the id (web.md "Routes").
//
// A LINK THAT CANNOT BE USED reads JoinInvalid where the reader pasted it, or
// where the registration was refused for it: the invite door's own field and
// ways out under its heading (`InviteEntry invalid`), so a different link can
// be pasted right there. One OPENED FROM OUTSIDE never does (JoinInvalid.md:11,
// :13): a guest lands on the web's landing (Main.md:19), or in the installed web
// app, whose root is not the landing, on the bare view (FeedBare.md:21), and a
// signed-in reader stays where they were. Each is told once, by a snackbar.
//
// THE QUIET HEAD stands behind the inviter's picture (Join.jsx): the picture is
// the point the walk grows out of.
//
// THE FIELDS ANSWER ON THE PRESS. Typing never marks a field before the next
// press of Create account; a press checks the handle's, the email's and the
// password's shape here, whether Repeat password matches and whether the date
// of birth exists, each field on its own (JoinErrors.md), and only a
// well-formed form goes out. A local line
// re-checks as the text changes once it stands; a line the server answered (a
// taken handle or email, a breached password, no answer) stands until the
// next press.
//
// THE EXITS HOLD WHILE THE ACCOUNT IS MADE (Join.md:51, :55): the back arrow,
// the "?", Sign in and the legal doors refuse a press, never dimmed, from 200ms
// after the press until the registration answers (the entry forms' named
// exception, design backlog 191). The browser's own Back stays the browser's.
// A press before that leaves, and the account is made all the same (Join.md:57).
//
// WHAT WAS TYPED OUTLIVES A WAY OUT (Join.md): leaving by Sign in or the back
// arrow and coming back in the same session finds the handle and the email as
// they were, and both passwords and the date of birth empty; a cold start
// finds nothing.
// The memory is this module's, so it lives exactly as long as the loaded app.
//
// A TRIP TO A PAGE THE FORM OPENS, About or a legal one, IS NOT A WAY OUT
// (Join.md; About.md, Terms.md, Privacy.md): its Back brings the form back with
// every field as it was left, so the passwords and the date of birth make that
// one trip too, in this module's memory alone and never in the URL or the
// browser's storage. The next invite to open here takes them or drops them, and
// any other end of the trip drops them too: a way out of the form, a move to a
// place the trip does not lead back from (`trip.ts`), or an account that begins,
// ends or changes in this browser.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useState } from "react";
import { useApolloClient } from "@apollo/client/react";

import type { ErrorCode } from "@/__generated__/graphql";
import { checkInviteLink, register, type InviteCheck } from "@/lib/api/onboarding-api";
import { returnsTo } from "@/lib/legal/left-screen";
import type { LegalPage } from "@/lib/legal/pages";
import { extractInviteId } from "@/lib/onboarding/invite-input";
import { joinBackHref, joinHref, signInOverJoinHref, type JoinOrigin } from "@/lib/onboarding/join-origin";
import { emailValid, handleValid, passwordLength } from "@/lib/onboarding/registration-rules";
import { mismatchAfterEdit, mismatchOnPress } from "@/lib/onboarding/repeat-password";
import { onAccountChange } from "@/lib/session/account-change";
import { deviceLabel } from "@/lib/session/device-label";
import { useInstalledApp } from "@/lib/session/installed-app";
import { useAuthPhase, useTokenStore } from "@/lib/session/provider";
import { FormPasswordField, FormTextField } from "@/lib/ui2/form-fields";
import { HelpDot } from "@/lib/ui2/help-dot";
import { LegalDoors } from "@/lib/ui2/legal-doors";
import { MonogramAvatar } from "@/lib/ui2/monogram-avatar";
import { carrySnackbar, carrySnackbarAcrossLoads } from "@/lib/ui/carried-snackbar";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { ENTRY_QUIET, EntryHeadQuiet } from "@/lib/ui/entry-head";
import { answeredFaultLine } from "@/lib/ui/error-messages";
import { useReturnBeneath } from "@/lib/ui/link-return";
import { NameInText } from "@/lib/ui/names";
import { NO_ANSWER, NOT_A_RETRY_LIMIT_LINE, NOT_THROUGH, TaskPage } from "@/lib/ui2/task-page";
import { useSlowAnswer, WaitingCommit } from "@/lib/ui2/waiting-commit";
import { buttonClassName } from "@/lib/ui/button";
import { TransportError } from "@/lib/ui/transport-error";

import { INVITE_DOOR, InviteEntry } from "../invite-entry";
import { birthDateWire, NO_BIRTH_DATE, type BirthDate } from "./birth-date";
import { BirthDateFields } from "./birth-date-fields";
import { watchTrip } from "./trip";

// The board's registered nodes (nodes.json `join`, round 28, with Repeat
// password's `confirm` from round 38): the header and its "?", the inviter's
// face, the heading that names them and the line under it, the fields, the
// legal lines, the commit and the account switch.
const JOIN: DataNode = { path: "join" };
const JOIN_HELP = part(part(JOIN, "header"), "help");
const JOIN_AVATAR = part(JOIN, "avatar");
const JOIN_TITLE = part(JOIN, "title");
const JOIN_BODY = part(JOIN, "body");
const JOIN_TERMS = part(JOIN, "terms");
const JOIN_PRIVACY = part(JOIN, "privacy");

/** The one word for every dead link: expired, used up, revoked or resolving to nothing. */
const DEAD_LINK = "This invite link has expired.";
const HANDLE_SHAPE = "A handle is 3–30 characters: a–z, 0–9, _.";
const EMAIL_SHAPE = "That doesn't look like an email address.";
const LENGTH_LINES = {
  short: "A password is at least 12 characters.",
  long: "A password is at most 128 characters.",
} as const;
const HANDLE_TAKEN = "That handle is taken.";
const EMAIL_IN_USE = "That email already has an account.";
const BREACHED = "That password has turned up in a data breach — pick another one.";
// Neither line names an age or a date that would pass (Join.md).
const UNDERAGE = "You can't create an account.";
const NO_SUCH_DATE = "That date doesn't exist.";

/** The form's handle and email, kept across a way out within the session. */
const typed = { handle: "", email: "" };

type Unkept = { readonly password: string; readonly repeat: string; readonly birth: BirthDate };

/** The passwords and date of birth of a form whose reader is on a page it opened, and whose form it is. */
let onTrip: (Unkept & { readonly inviteId: string; readonly origin: JoinOrigin }) | null = null;
let stopWatching = () => {};

/**
 * What the form `inviteId` left behind for the page it opened, or empty fields.
 * The page's Back keeps the form's origin, so another one is another opening.
 */
function leftBehind(inviteId: string | null, origin: JoinOrigin): Unkept {
  return onTrip !== null && onTrip.inviteId === inviteId && onTrip.origin === origin
    ? onTrip
    : { password: "", repeat: "", birth: NO_BIRTH_DATE };
}

function leaveForPage(inviteId: string, origin: JoinOrigin, { password, repeat, birth }: Unkept) {
  endTrip();
  onTrip = { inviteId, origin, password, repeat, birth };
  stopWatching = watchTrip(joinHref(inviteId, origin), endTrip);
}

function endTrip() {
  onTrip = null;
  stopWatching();
}

onAccountChange(endTrip);

/** Drops what the form kept — on an account made, and between tests. */
export function forgetTyped() {
  typed.handle = "";
  typed.email = "";
  endTrip();
}

type CheckState =
  | { status: "checking" }
  | { status: "found"; check: InviteCheck }
  | { status: "notFound" }
  | { status: "transportFailed" };

/** A legal page's address from this form: it names the form's link, as the "?" does, so its Back finds the form. */
const legalHrefFrom = (inviteId: string, origin: JoinOrigin) => (page: LegalPage) =>
  `/${page}?from=join&invite=${inviteId}${origin === "door" ? "&door=1" : ""}`;

export function JoinView({ linkId, origin = "arrival" }: { linkId: string; origin?: JoinOrigin }) {
  const client = useApolloClient();
  const phase = useAuthPhase();
  const router = useRouter();
  const installed = useInstalledApp();

  const inviteId = extractInviteId(linkId);
  // The door's own way back stands (Join.md:17); only a link opens over a place.
  const toPlaceBeneath = useReturnBeneath({ kind: "invite", id: inviteId ?? "" });
  const returnBeneath = origin === "arrival" ? toPlaceBeneath : undefined;

  const [checkState, setCheckState] = useState<CheckState>({ status: "checking" });
  // A registration refused as INVITE_UNUSABLE turns the form into the door,
  // which a reader back from a legal page finds as it stood.
  const [spent, setSpent] = useState(() => returnsTo(INVITE_DOOR));
  // Held here, above the form, because the header's "?" takes them along too.
  const [unkept, setUnkept] = useState(() => leftBehind(inviteId, origin));
  // Reset during render when the route param changes — the App Router
  // reuses this component across /join/<id> navigations.
  const [checkedId, setCheckedId] = useState(inviteId);
  if (checkedId !== inviteId) {
    setCheckedId(inviteId);
    setCheckState({ status: "checking" });
    setSpent(false);
    setUnkept(leftBehind(inviteId, origin));
  }
  // Here and not in the form: an invite whose check fails never draws one.
  useEffect(endTrip, [inviteId]);
  const [registering, setRegistering] = useState(false);
  // Join.md:51: the ways out refuse a press from 200ms after the press until the answer.
  const exitsHeld = useSlowAnswer(registering);

  useEffect(() => {
    if (inviteId === null) return;
    let cancelled = false;
    void checkInviteLink(client, inviteId).then((outcome) => {
      if (cancelled) return;
      if (outcome.kind === "success") {
        setCheckState(outcome.value === null ? { status: "notFound" } : { status: "found", check: outcome.value });
      } else if (outcome.kind === "failed") {
        setCheckState({ status: "transportFailed" });
      } else {
        setCheckState({ status: "notFound" });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [client, inviteId]);

  const check = checkState.status === "found" ? checkState.check : null;
  const dead = inviteId === null || checkState.status === "notFound" || (check !== null && !check.usable);
  const deadArrival = dead && !spent && origin === "arrival";

  const leaveDeadLink = useEffectEvent(() => {
    // A place in another document takes its words across the page load.
    const say = (place: NavigationHistoryEntry) =>
      (place.sameDocument ? carrySnackbar : carrySnackbarAcrossLoads)(DEAD_LINK);
    if (phase === "signedIn" && toPlaceBeneath(say)) return;
    carrySnackbar(DEAD_LINK);
    router.replace(phase === "signedIn" || installed === true ? "/feed" : "/");
  });
  // A guest waits until the browser has said which it is: the two land apart.
  const leaving = deadArrival && (phase === "signedIn" || (phase === "signedOut" && installed !== null));
  useEffect(() => {
    if (leaving) leaveDeadLink();
  }, [leaving]);

  if (spent || (dead && !deadArrival)) return <InviteEntry invalid />;

  if (inviteId === null || check === null || deadArrival) {
    // The check in flight or unanswered, or a dead link being left — none is
    // drawn; the page stands bare under its header with the shared lines.
    return (
      <TaskPage backHref={joinBackHref(origin)} backLabel="Back" returnBeneath={returnBeneath}>
        {checkState.status === "transportFailed" ? (
          <TransportError testId="invite_transport_error" />
        ) : (
          <p role="status" data-testid="invite_progress" className="m-0 text-body-medium text-on-surface-variant">
            Checking the invite…
          </p>
        )}
        <LegalDoors
          node={part(JOIN, "legal")}
          hrefOf={inviteId === null ? undefined : legalHrefFrom(inviteId, origin)}
        />
      </TaskPage>
    );
  }

  return (
    <JoinPage
      inviteId={inviteId}
      inviter={inviterOf(check)}
      origin={origin}
      held={exitsHeld}
      returnBeneath={() => {
        endTrip();
        return returnBeneath?.() ?? false;
      }}
      onLeave={() => leaveForPage(inviteId, origin, unkept)}
    >
      {/* AN INVITE LINK IGNORES SIGN-IN (Join.md:7, auth.md "Application"):
          one person may hold several accounts, so a signed-in reader — an
          applicant, a member, a key elsewhere alike — gets the same form,
          a layer over the signed-in state. Only the hydration's first paint,
          when the phase is not yet known, stands bare. */}
      {phase !== "resolving" && (
        <ApplyForm
          inviteId={inviteId}
          origin={origin}
          overSignedIn={phase === "signedIn"}
          unkept={unkept}
          onUnkept={setUnkept}
          onSpent={() => setSpent(true)}
          busy={registering}
          onBusy={setRegistering}
          held={exitsHeld}
        />
      )}
      <LegalDoors
        node={part(JOIN, "legal")}
        held={exitsHeld}
        hrefOf={legalHrefFrom(inviteId, origin)}
        onLeave={() => leaveForPage(inviteId, origin, unkept)}
      />
    </JoinPage>
  );
}

/**
 * Who the heading and the face name (Join.md: "ALWAYS the face and the name
 * over the form are the link's inviter's"): the written name, else the handle
 * with its `@`. The face's monogram takes the handle bare, so it draws the
 * first letter and not the sign. The picture is theirs unless it was redacted
 * or never set, and the monogram stands in.
 */
export function inviterOf(check: InviteCheck): Inviter {
  const inviter = check.inviter;
  const handle = inviter?.handle ?? check.inviterHandle;
  const written = inviter?.displayName.value?.trim();
  const avatar = inviter !== null && inviter !== undefined && "avatar" in inviter ? inviter.avatar : null;
  return {
    name: written || `@${handle}`,
    monogramName: written || handle,
    handle,
    avatarUrl: avatar === null || avatar === undefined || avatar.status === "REDACTED" ? null : avatar.url,
  };
}

type Inviter = { name: string; monogramName: string; handle: string; avatarUrl: string | null };

/** The header with its "?", and the inviter's face and name over the form. */
function JoinPage({
  inviteId,
  inviter,
  origin,
  held,
  returnBeneath,
  onLeave,
  children,
}: {
  inviteId: string;
  inviter: Inviter;
  origin: JoinOrigin;
  /** The arrow and the "?" refuse a press. */
  held: boolean;
  /** Hears the arrow's press, and takes it when the link opened over a place in the app. */
  returnBeneath: () => boolean;
  /** The "?" was pressed: the form is left for the page it opens. */
  onLeave: () => void;
  children: React.ReactNode;
}) {
  const router = useRouter();
  return (
    <TaskPage
      node={JOIN}
      backHref={joinBackHref(origin)}
      backLabel="Back"
      backHeld={held}
      returnBeneath={returnBeneath}
      headerAction={
        <HelpDot
          ariaLabel="About CoGra"
          onOpen={() => {
            onLeave();
            router.push(`/about?from=join&invite=${inviteId}${origin === "door" ? "&door=1" : ""}`);
          }}
          held={held}
          node={JOIN_HELP}
        />
      }
    >
      <div className="relative isolate flex flex-col items-center text-center" style={{ paddingTop: ENTRY_QUIET.pick }}>
        <EntryHeadQuiet />
        <MonogramAvatar name={inviter.monogramName} src={inviter.avatarUrl} size={64} node={JOIN_AVATAR} />
        <h1 {...testAttributes(JOIN_TITLE)} className="m-0 mt-4 max-w-full text-headline-small">
          <NameInText text={`${inviter.name} invited you`} names={[inviter.name]} />
        </h1>
        <p {...testAttributes(JOIN_BODY)} className="m-0 mt-2 max-w-full text-body-medium text-on-surface-variant">
          <NameInText
            text={`CoGra is invite-only — a member vouches for you, and @${inviter.handle}'s approval brings you in.`}
          />
        </p>
      </div>
      {children}
    </TaskPage>
  );
}

type FieldLines = {
  handle: string | null;
  email: string | null;
  password: string | null;
  confirm: string | null;
  birth: string | null;
};
const NO_LINES: FieldLines = { handle: null, email: null, password: null, confirm: null, birth: null };

/** The local lines a press says, by field, each field on its own — null where a field passes. */
function shapeLines(handle: string, email: string, password: string, repeat: string, birth: BirthDate): FieldLines {
  const length = passwordLength(password);
  return {
    handle: handleValid(handle) ? null : HANDLE_SHAPE,
    email: emailValid(email) ? null : EMAIL_SHAPE,
    password: length === "ok" ? null : LENGTH_LINES[length],
    confirm: mismatchOnPress(password, repeat),
    birth: birthDateWire(birth) === null ? NO_SUCH_DATE : null,
  };
}

function refusalLine({
  code,
  field,
}: {
  code: ErrorCode;
  field?: readonly string[] | null;
}): { field: Exclude<keyof FieldLines, "confirm">; line: string } | { fault: string } | "spent" {
  switch (code) {
    case "UNDERAGE":
      return { field: "birth", line: UNDERAGE };
    case "BAD_INPUT":
      // At the date it means a date that is none; anywhere else it is the whole act's.
      return field?.[0] === "dateOfBirth" ? { field: "birth", line: NO_SUCH_DATE } : { fault: NOT_THROUGH };
    case "HANDLE_TAKEN":
      return { field: "handle", line: HANDLE_TAKEN };
    case "EMAIL_IN_USE":
      return { field: "email", line: EMAIL_IN_USE };
    case "WEAK_PASSWORD":
      return { field: "password", line: BREACHED };
    case "INVITE_UNUSABLE":
      return "spent";
    case "RATE_LIMITED":
      return { fault: NOT_A_RETRY_LIMIT_LINE };
    default:
      return { fault: NOT_THROUGH };
  }
}

function ApplyForm({
  inviteId,
  origin,
  overSignedIn,
  unkept,
  onUnkept,
  onSpent,
  busy,
  onBusy: setBusy,
  held,
}: {
  inviteId: string;
  origin: JoinOrigin;
  /** The form stands as a layer over a signed-in account (Join.md:7). */
  overSignedIn: boolean;
  unkept: Unkept;
  onUnkept: (next: Unkept) => void;
  onSpent: () => void;
  /** The registration is out — kept by the page, whose ways out hold on it. */
  busy: boolean;
  onBusy: (busy: boolean) => void;
  /** The form's own ways out refuse a press. */
  held: boolean;
}) {
  const client = useApolloClient();
  const store = useTokenStore();
  const router = useRouter();

  const [handle, setHandleState] = useState(typed.handle);
  const [email, setEmailState] = useState(typed.email);
  const { password, repeat, birth } = unkept;
  /** Lines a press's own check said — they re-check as the text changes. */
  const [local, setLocal] = useState<FieldLines>(NO_LINES);
  /** Lines the server answered — they stand until the next press. */
  const [answered, setAnswered] = useState<FieldLines>(NO_LINES);
  const [fault, setFault] = useState<string | null>(null);

  const setHandle = (value: string) => {
    const next = value.toLowerCase();
    typed.handle = next;
    setHandleState(next);
    if (local.handle !== null) setLocal({ ...local, handle: handleValid(next) ? null : HANDLE_SHAPE });
  };
  const setEmail = (value: string) => {
    typed.email = value;
    setEmailState(value);
    if (local.email !== null) setLocal({ ...local, email: emailValid(value) ? null : EMAIL_SHAPE });
  };
  const onPassword = (value: string) => {
    onUnkept({ password: value, repeat, birth });
    const length = passwordLength(value);
    setLocal({
      ...local,
      password: local.password === null || length === "ok" ? null : LENGTH_LINES[length],
      confirm: mismatchAfterEdit(local.confirm, value, repeat),
    });
  };
  const onRepeat = (value: string) => {
    onUnkept({ password, repeat: value, birth });
    setLocal({ ...local, confirm: mismatchAfterEdit(local.confirm, password, value) });
  };

  // The date's local line re-checks as the other local lines do; the server's stands.
  const onBirth = (next: BirthDate) => {
    onUnkept({ password, repeat, birth: next });
    if (local.birth !== null) setLocal({ ...local, birth: birthDateWire(next) === null ? NO_SUCH_DATE : null });
  };

  const empty = [handle, email, password, repeat, birth.day, birth.month, birth.year].includes("");

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || empty) return;
    setAnswered(NO_LINES);
    setFault(null);
    const lines = shapeLines(handle.trim(), email.trim(), password, repeat, birth);
    setLocal(lines);
    const dateOfBirth = birthDateWire(birth);
    if (dateOfBirth === null || Object.values(lines).some((line) => line !== null)) return;
    setBusy(true);
    const outcome = await register(client, {
      inviteLink: inviteId,
      handle: handle.trim(),
      email: email.trim(),
      password,
      deviceLabel: deviceLabel(),
      dateOfBirth,
    });
    setBusy(false);
    switch (outcome.kind) {
      case "success":
        forgetTyped();
        // THIS DEVICE SWITCHES TO THE NEW ACCOUNT (Join.md:59): its tokens
        // replace the stored pair and nothing is revoked, so the other
        // account's sessions stay valid wherever they are, and its key stays
        // in its own slot (auth.md "Multi-account device custody"). The cache
        // holds the reader the page was read as — the other account, or the
        // guest — so it is emptied before the new account renders (Apollo's
        // documented reset on a change of user: `clearStore`).
        await client.clearStore();
        store.save(outcome.value);
        router.replace("/");
        return;
      case "refused": {
        const refusal = refusalLine(outcome.errors[0]);
        if (refusal === "spent") onSpent();
        else if ("fault" in refusal) setFault(refusal.fault);
        else setAnswered({ ...NO_LINES, [refusal.field]: refusal.line });
        return;
      }
      case "failed":
        // Join.md:83 / :85 — an INTERNAL on the errors array was answered.
        setFault(answeredFaultLine(outcome.cause) ?? NO_ANSWER);
        return;
    }
  };

  const legalDoor = {
    inviteId,
    origin,
    held,
    onLeave: () => leaveForPage(inviteId, origin, unkept),
  };

  return (
    <form onSubmit={onSubmit} className="flex flex-col" noValidate>
      <div className="mt-8 flex flex-col gap-4">
        <FormTextField
          label="Handle"
          kind="handle"
          value={handle}
          onChange={setHandle}
          hint="3–30 characters: a–z, 0–9, _"
          error={answered.handle ?? local.handle}
          node={part(JOIN, "handle")}
        />
        <FormTextField
          label="Email"
          kind="email"
          autoComplete="username"
          value={email}
          onChange={setEmail}
          error={answered.email ?? local.email}
          node={part(JOIN, "email")}
        />
        <FormPasswordField
          label="Password"
          value={password}
          onChange={onPassword}
          autoComplete="new-password"
          enterKeyHint="next"
          hint="At least 12 characters."
          error={answered.password ?? local.password}
          node={part(JOIN, "password")}
        />
        <FormPasswordField
          label="Repeat password"
          value={repeat}
          onChange={onRepeat}
          autoComplete="new-password"
          enterKeyHint="next"
          error={local.confirm}
          node={part(JOIN, "confirm")}
        />
        <BirthDateFields
          value={birth}
          onChange={onBirth}
          error={answered.birth ?? local.birth}
          node={part(JOIN, "birthDate")}
        />
      </div>
      <div className="mt-6 flex flex-col gap-2">
        {fault !== null && (
          <p role="alert" data-testid="apply_error" className="m-0 text-body-medium text-error">
            {fault}
          </p>
        )}
        {/* SAID BEFORE THE ACCOUNT EXISTS (Join.md): under the failure line
            when one stands, directly above the Terms line. */}
        <p className="m-0 text-center text-body-small text-on-surface-variant" {...testAttributes(part(JOIN, "public"))}>
          Everything you put on CoGra is public, to everyone.
        </p>
        {/* THE TERMS ARE ACCEPTED BY THE PRESS (Join.md: no checkbox): the
            line stands directly above Create account. */}
        <p className="m-0 text-center text-body-small text-on-surface-variant" {...testAttributes(JOIN_TERMS)}>
          By creating your account you accept the{" "}
          <LegalDoor page="terms" {...legalDoor} node={part(JOIN_TERMS, "open")}>
            Terms
          </LegalDoor>
          .
        </p>
        <WaitingCommit
          label="Create account"
          busyLabel="Creating account…"
          reason="Waiting for a handle, your email, a password and your date of birth"
          waiting={empty}
          busy={busy}
          node={part(JOIN, "commit")}
        />
        <Link
          href={overSignedIn ? signInOverJoinHref(inviteId, origin) : "/login"}
          aria-disabled={held || undefined}
          onClick={held ? (event) => event.preventDefault() : undefined}
          onNavigate={endTrip}
          className={`${buttonClassName({ variant: "text" })} w-full`}
          {...testAttributes(part(JOIN, "signInDoor"))}
        >
          Already have an account? Sign in
        </Link>
        <p className="m-0 text-center text-body-small text-on-surface-variant" {...testAttributes(JOIN_PRIVACY)}>
          How CoGra handles your data: the{" "}
          <LegalDoor page="privacy" {...legalDoor} node={part(JOIN_PRIVACY, "open")}>
            Privacy Policy
          </LegalDoor>
          .
        </p>
      </div>
    </form>
  );
}

/**
 * A legal page's door in the form's running text. It holds with the page's other
 * ways out.
 */
function LegalDoor({
  page,
  inviteId,
  origin,
  held,
  onLeave,
  node,
  children,
}: {
  page: "terms" | "privacy";
  inviteId: string;
  origin: JoinOrigin;
  held: boolean;
  /** A press that leaves the form — never one that opens a second tab. */
  onLeave: () => void;
  node: DataNode;
  children: string;
}) {
  return (
    <Link
      href={legalHrefFrom(inviteId, origin)(page)}
      aria-disabled={held || undefined}
      onClick={held ? (event) => event.preventDefault() : undefined}
      onNavigate={onLeave}
      className="cg-focus text-primary underline"
      {...testAttributes(node)}
    >
      {children}
    </Link>
  );
}
