// The resumable upload path (api-spec.md "Resuming a large upload"): begin,
// then one PUT per part, then complete — so a dropped connection costs one
// part rather than the file. Android's `ChunkedUpload.kt` is the reference and
// this is deliberately its twin.
//
// **The whole point is that a part is the unit of failure.** A ninety
// megabyte video used to ride one long POST, so a connection that blinked
// anywhere in it lost everything and the retry started from zero. Here a part
// number names a position rather than an attempt — "re-sending a part replaces
// it" — so a blip costs one part and the upload carries on without the author
// being told anything happened.
//
// **On `fetch` rather than the Apollo link.** The parts are not a GraphQL
// operation: they are a plain authenticated PUT whose body is the bytes, and
// the API serves that route beside `/graphql` for exactly that reason
// (crates/api/src/lib.rs, "Why this is a route and not a mutation"). `fetch`
// is what the platform documents for it, and a `Blob` body needs no
// intermediate copy — `Blob.slice()` "returns a new Blob object which contains
// data from a subset of the blob it's called from"
// (https://developer.mozilla.org/en-US/docs/Web/API/Blob/slice), so a 90 MiB
// video is never held twice.

import { ACCOUNT_FROZEN } from "@/lib/session/account-freeze";
import type { Standing } from "@/lib/session/as-owner";

import { boundedFetch } from "./bounded-fetch";
import { delayMs, retryable } from "./upload-retry";

/**
 * The part route's own vocabulary — null on success, a failure on failure: its
 * sentence, and whether it was the rate limit, told by a field, never by
 * comparing the sentence (`uploads.ts` reads it as a limited upload).
 */
export type PartsFailure = { readonly message: string; readonly limited: boolean };

const said = (message: string): PartsFailure => ({ message, limited: false });

const OCTET_STREAM = "application/octet-stream";

const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const TOO_MANY_REQUESTS = 429;
const SERVER_ERROR = 500;

const TRANSPORT = said("The upload could not reach the server.");
const REFUSED = said("The server would not take that video.");
const MALFORMED = said("That file could not be read as a video.");
/** The parts run that gave up on the rate limit. */
const LIMITED: PartsFailure = { message: "The upload kept meeting the rate limit.", limited: true };
const CANCELED = said("The upload was canceled.");

/**
 * A parts run that spent its budget or was refused.
 *
 * It lands in the `failed` tier because that is the tier the composer's
 * retry button reads, but it carries a sentence of its own: "couldn't reach
 * the server" is the wrong thing to print when the server answered and said
 * no. `limited` says the run gave up on the rate limit.
 */
export class UploadPartsError extends Error {
  readonly limited: boolean;

  constructor(failure: PartsFailure) {
    super(failure.message);
    this.name = "UploadPartsError";
    this.limited = failure.limited;
  }
}

/**
 * The longest `Retry-After` the uploader waits out. A part is the unit of
 * failure, and a wait longer than the whole retry budget (`upload-retry.ts`,
 * 15 to 31 seconds) is not a blip: the author would rather be told than watch
 * a frozen bar. The part route sends none today (api-spec.md "Every operation
 * is charged an attempt first": "Neither carries a waiting time").
 */
export const MAX_RETRY_AFTER_MS = 30_000;

/**
 * A `Retry-After` value as milliseconds from `now` (RFC 9110 §10.2.3: either
 * `delay-seconds` or an `HTTP-date`), or null when absent or unreadable.
 */
export function retryAfterMs(value: string | null, now: number): number | null {
  if (value === null) return null;
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text) * 1_000;
  const at = Date.parse(text);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

type PartResult =
  | "sent"
  | "refused"
  | "transient"
  | "unauthorized"
  | "canceled"
  /** HTTP 429 (RFC 6585 §4): the account's attempt rate limit; `wait` from `Retry-After`. */
  | { readonly limited: number | null };

export type PartUploader = {
  /**
   * Sends every part of `blob` for `uploadId`.
   *
   * Answers null on success, or the message to surface when a part has
   * exhausted its attempts.
   */
  sendAll(
    uploadId: string,
    blob: Blob,
    partSizeBytes: number,
    partCount: number,
    /** Ends the upload where it stands, a wait for the rate limit included. */
    signal?: AbortSignal,
  ): Promise<PartsFailure | null>;
};

/**
 * Where the part route lives, derived from the GraphQL endpoint rather than
 * configured separately: the parts are served by the same Axum app, so a
 * second setting could only ever disagree with the first — and in the browser
 * both go through the one origin whose certificate the device trusts
 * (next.config.ts, the `/media/uploads/:path*` rewrite).
 *
 * A relative endpoint ("/graphql", which is what the browser uses) answers
 * with the empty string, so the part path stays same-origin too.
 */
export function uploadsOrigin(graphqlUri: string): string {
  try {
    return new URL(graphqlUri).origin;
  } catch {
    return "";
  }
}

/** A wait that ends early, resolved, when `signal` aborts; the caller then sees it aborted. */
function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    }
    signal?.addEventListener("abort", done, { once: true });
  });
}

export function createPartUploader(deps: {
  /** From `uploadsOrigin`; "" means same-origin. */
  origin: string;
  /** This tab's access token, read per attempt so a refresh mid-upload lands. */
  accessToken: () => string | null;
  /**
   * Rotates the session once; true when the caller should send again. This is
   * the app's own refresh — the guard's, so one single-flight domain rotates
   * the pair — handed the token that was refused so a rotation another caller
   * already made is not spent twice (`session/refresher.ts`).
   */
  refresh: (staleAccess: string | null) => Promise<boolean>;
  /**
   * Asked before every send, on whether the session the upload began in can
   * send it (`session/as-owner.ts`): the token in hand is refreshed where it
   * is past its life. Without a token that holds the part waits as it does for
   * a dropped link; once another account stands, or none, the upload ends.
   * Omitted, a part goes with whatever token is in hand.
   */
  settle?: () => Promise<Standing>;
  /**
   * Called as each part leaves; what it answers hears a 403 that names a
   * freeze. The route speaks no GraphQL, so this is its half of
   * `apollo-link.ts`'s witness. The part is refused either way.
   */
  watchFreeze?: () => (kind: unknown) => void;
  /** Injected so the suites drive the backoff on a virtual clock; it honours `signal`. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Injected so a test can pin `Retry-After`'s HTTP-date. */
  now?: () => number;
  /** Injected so a test can pin the schedule. */
  random?: () => number;
  /** Injected so a test needs no server. */
  fetchImpl?: typeof fetch;
}): PartUploader {
  const sleep = deps.sleep ?? abortableSleep;
  const now = deps.now ?? Date.now;
  const random = deps.random ?? Math.random;
  const doFetch = deps.fetchImpl ?? boundedFetch();

  const partUrl = (uploadId: string, partNumber: number) =>
    `${deps.origin}/media/uploads/${uploadId}/parts/${partNumber}`;

  /**
   * One PUT.
   *
   * A transport fault is worth trying again, and so is the rate limit's 429;
   * any other refusal is an answer and is not. The route speaks the same vocabulary here as it does over GraphQL, so
   * a 4xx that is not an expired token means the request was wrong and
   * repeating it would only be slower — the codes it actually answers with
   * (NOT_FOUND, BAD_INPUT, FORBIDDEN) are all in the same terminal set the
   * write signer clears material on.
   *
   * THE BOUND IS IDLE, like android's `HttpURLConnection.readTimeout`: the
   * default transport is `boundedFetch`, which cuts a part only when nothing
   * has moved for the idle bound, so eight mebibytes over a poor link that
   * keeps moving go through. A cut part rejects like a dead connection, which
   * is a transient fault here.
   */
  async function attemptPart(
    uploadId: string,
    partNumber: number,
    chunk: Blob,
    token: string | null,
    signal: AbortSignal | undefined,
  ): Promise<PartResult> {
    const frozen = deps.watchFreeze?.();
    let response: Response;
    try {
      response = await doFetch(partUrl(uploadId, partNumber), {
        method: "PUT",
        signal,
        headers: {
          ...(token === null ? {} : { authorization: `Bearer ${token}` }),
          "content-type": OCTET_STREAM,
        },
        body: chunk,
      });
    } catch {
      // The case this exists for: the connection went away. `fetch` rejects
      // on a network fault, and on the caller's own abort.
      return signal?.aborted === true ? "canceled" : "transient";
    }
    if (response.ok) return "sent";
    if (response.status === UNAUTHORIZED) return "unauthorized";
    // THE ACCOUNT'S ATTEMPT RATE LIMIT (api-spec.md "Every operation is
    // charged an attempt first"): the route charged the part before reading
    // it and stored nothing, so the same part number is sent again — a part
    // number names a position, and re-sending one replaces it. RFC 6585 §4:
    // the answer "MAY include a Retry-After header indicating how long to wait
    // before making a new request"; it is honoured when present.
    if (response.status === TOO_MANY_REQUESTS) {
      return { limited: retryAfterMs(response.headers.get("retry-after"), now()) };
    }
    if (response.status === FORBIDDEN && frozen !== undefined) {
      const said = (await response.json().catch(() => null)) as {
        code?: unknown;
        accountFreeze?: unknown;
      } | null;
      if (said?.code === ACCOUNT_FROZEN) frozen(said.accountFreeze);
    }
    if (response.status < SERVER_ERROR) return "refused";
    return "transient";
  }

  /** One part, retried until it lands or the budget runs out. */
  async function sendOne(
    uploadId: string,
    partNumber: number,
    chunk: Blob,
    signal: AbortSignal | undefined,
  ): Promise<PartsFailure | null> {
    let attempt = 1;
    /** The wait a 429's `Retry-After` named, in place of the schedule's next one. */
    let told: number | null = null;
    // One refresh per part. The guard refreshes around begin and complete, but
    // the parts of a long upload outlive the access token between them, and a
    // 401 that survives a refresh is the server saying no rather than a stale
    // header — retrying it would only be slower.
    let refreshed = false;
    // The send right after a refresh is the same attempt on a new token, not a
    // retry against a failing link, so it neither waits nor spends the budget.
    let afterRefresh = false;
    // Asked anew after each wait: the upload can be canceled during any of them.
    const canceled = () => signal?.aborted === true;
    for (;;) {
      const wait = afterRefresh ? 0 : (told ?? delayMs(attempt, random()));
      afterRefresh = false;
      told = null;
      if (wait > 0) await sleep(wait, signal);
      if (canceled()) return CANCELED;

      const standing = (await deps.settle?.()) ?? "ready";
      if (canceled()) return CANCELED;
      if (standing === "gone") return TRANSPORT;
      if (standing === "unsettled") {
        if (!retryable(attempt)) return TRANSPORT;
        attempt += 1;
        continue;
      }

      const token = deps.accessToken();
      const result = await attemptPart(uploadId, partNumber, chunk, token, signal);
      if (result === "sent") return null;
      if (result === "canceled") return CANCELED;
      // A 429 SPENDS THE SAME BUDGET AS A DROPPED LINK: six sends of the part
      // at most, on the same backoff unless the server named its wait. The
      // write class refills a unit every 200 ms (300 a minute; 5,000 an hour
      // is one every 720 ms, auth.md "Rate limiting"), so the first backoff of
      // one to two seconds already outwaits a burst; a limit still standing
      // after 15 to 31 seconds is not a blip, and the upload gives up.
      if (typeof result === "object") {
        if (result.limited !== null && result.limited > MAX_RETRY_AFTER_MS) return LIMITED;
        if (!retryable(attempt)) return LIMITED;
        told = result.limited;
        attempt += 1;
        continue;
      }
      if (result === "refused") return REFUSED;
      if (result === "unauthorized") {
        if (refreshed || !(await deps.refresh(token))) return REFUSED;
        refreshed = true;
        afterRefresh = true;
        continue;
      }
      if (!retryable(attempt)) return TRANSPORT;
      attempt += 1;
    }
  }

  return {
    /**
     * Parts go one at a time. The contract allows two or three at once and it
     * would be faster, but the failure this exists to fix is a network that
     * went away — where concurrency multiplies the attempts spent against a
     * dead link rather than the bytes moved.
     */
    async sendAll(uploadId, blob, partSizeBytes, partCount, signal) {
      for (let partNumber = 1; partNumber <= partCount; partNumber += 1) {
        const offset = (partNumber - 1) * partSizeBytes;
        // Every part but the last is exactly the dictated size; the last is
        // whatever remains. A part of any other size is refused at the route,
        // not discovered at assembly.
        const end = Math.min(offset + partSizeBytes, blob.size);
        if (end <= offset) return MALFORMED;
        const failure = await sendOne(uploadId, partNumber, blob.slice(offset, end), signal);
        if (failure !== null) return failure;
      }
      return null;
    },
  };
}
