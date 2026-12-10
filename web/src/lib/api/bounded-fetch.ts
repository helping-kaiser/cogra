// The request bound: a request that gets no answer within the client's set
// time ends as no answer at all (NetworkError.md, "a request that gets no
// answer within the client's set time reads as no answer at all"). It is
// aborted and rejects the way a dropped connection does, so every caller takes
// the failure path it already has — nothing here re-sends, and nothing here
// has words of its own.
//
// THE BOUND IS IDLE, NEVER TOTAL. A slow link that keeps moving is working: a
// picture over GPRS legitimately takes minutes, and a total-time budget large
// enough for it catches nothing. So the clock restarts whenever bytes move in
// either direction, and only a request with nothing moving for the bound is
// cut. `AbortSignal.timeout()` cannot be restarted — it "will automatically
// abort after a specified time" from its creation
// (https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static)
// — so the clock is a timer, and the cut is `AbortController.abort(reason)`
// (https://developer.mozilla.org/en-US/docs/Web/API/AbortController/abort),
// whose reason is the `TimeoutError` `AbortSignal.timeout` itself rejects with.
//
// A BODY OF BYTES RIDES XMLHttpRequest. `fetch` reports nothing while a
// request body is being sent, so it cannot tell a slow upload from a dead
// one; `XMLHttpRequest.upload` fires `progress` as the body goes and `load`
// when it has all gone
// (https://developer.mozilla.org/en-US/docs/Web/API/XMLHttpRequest/upload).
// Every other request — a GraphQL operation's JSON — stays on `fetch`, whose
// answer is watched as it streams in.
//
// THE TAIL OF AN UPLOAD IS GIVEN TIME TO DRAIN. The browser counts a byte as
// sent when it leaves for the network stack, not when it reaches the server,
// so `load` can fire while a slow link still carries the last buffered
// bytes. The wait for the answer after it is therefore the bound plus the
// time the tail could take at the slowest rate this app is built for.

/** No byte moving for this long, in either direction, ends the request. */
export const REQUEST_IDLE_BOUND_MS = 30_000;

/**
 * The bound for an operation whose answer waits on outbound mail. The server
 * sends that mail inside the request, each message bounded by
 * `SMTP_TIMEOUT_SECS` (30 s by default, `crates/api/src/mailer/config.rs`), and
 * `requestEmailChange` / `resendEmailChange` may send two — so a healthy
 * answer can take twice that, and the bound sits one idle bound above it.
 */
export const MAIL_WAIT_BOUND_MS = 90_000;

/**
 * The operations whose resolver sends mail before it answers: every resolver
 * in `schema/mutation.rs` that reads the `Mailer` and awaits its `send`.
 */
export const MAIL_WAITING_OPERATIONS: ReadonlySet<string> = new Set([
  "Register",
  "ResendVerificationEmail",
  "RequestPasswordReset",
  "RequestEmailChange",
  "ResendEmailChange",
  "SendReport",
  "UploadKeyBackup",
  "RequestAccountDeletion",
]);

/**
 * The slowest upload rate the drain allowance assumes: 8 kbit/s, below the
 * GPRS profile (about 20 kbit/s up) the app is hand-tested under.
 */
export const UPLOAD_FLOOR_BYTES_PER_SECOND = 1_000;

/**
 * The most of an upload's tail assumed to sit in buffers when the browser
 * calls the body sent: 256 KiB, an ESTIMATE. A TCP send buffer starts at
 * `tcp_wmem`'s default, 16 KiB, and only automatic tuning grows it toward its
 * max of 64 KiB to 4 MiB
 * (https://docs.kernel.org/networking/ip-sysctl.html, `tcp_wmem`). That ceiling
 * is reached on fast paths, not on the slow link the floor rate describes, so
 * the cap sits well below it: the wait after the last byte stays under five
 * minutes for any size.
 */
export const UPLOAD_IN_FLIGHT_CAP_BYTES = 256 * 1024;

/** The rejection of a request no answer reached: the platform's own timeout shape. */
export function noAnswer(): DOMException {
  return new DOMException("no answer reached the device", "TimeoutError");
}

/** How long to wait for the answer once the browser has sent all `bytes`. */
export function answerWaitAfterSendMs(bytes: number): number {
  const tail = Math.min(bytes, UPLOAD_IN_FLIGHT_CAP_BYTES);
  return REQUEST_IDLE_BOUND_MS + Math.ceil((tail / UPLOAD_FLOOR_BYTES_PER_SECOND) * 1000);
}

/** The idle bound a JSON operation gets, read off the body Apollo sends. */
export function boundForBody(body: string): number {
  let name: unknown;
  try {
    name = (JSON.parse(body) as { operationName?: unknown }).operationName;
  } catch {
    return REQUEST_IDLE_BOUND_MS;
  }
  return typeof name === "string" && MAIL_WAITING_OPERATIONS.has(name)
    ? MAIL_WAIT_BOUND_MS
    : REQUEST_IDLE_BOUND_MS;
}

export type BoundedFetchDeps = {
  /** The `fetch` a JSON request goes out on; the platform's by default. */
  fetchImpl?: typeof fetch;
  /** Makes the request a body of bytes goes out on; the platform's by default. */
  makeXhr?: () => XMLHttpRequest;
};

const platformXhr = () => new XMLHttpRequest();
let defaultXhr: () => XMLHttpRequest = platformXhr;

/**
 * The test environment's seam (`src/test/fetch-xhr.ts`): jsdom's XHR cannot
 * hand a multipart body to the suites' mock server, so the suites send bytes
 * through their own `fetch` instead. Null puts the platform's back.
 */
export function setDefaultXhrForTests(make: (() => XMLHttpRequest) | null): void {
  defaultXhr = make ?? platformXhr;
}

/**
 * A `fetch` that bounds every request it makes by the idle rule above — the
 * `fetch` option Apollo's terminating link and the part uploader both take.
 */
export function boundedFetch(deps: BoundedFetchDeps = {}): typeof fetch {
  const fetchImpl = deps.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const makeXhr = deps.makeXhr ?? (() => defaultXhr());
  return (input, init) => {
    const body = init?.body;
    if (body !== undefined && body !== null && typeof body !== "string") {
      return viaXhr(makeXhr, input, init ?? {});
    }
    const bound = typeof body === "string" ? boundForBody(body) : REQUEST_IDLE_BOUND_MS;
    return viaFetch(fetchImpl, input, init, bound);
  };
}

/** One restartable clock; `arm` restarts it, `disarm` stops it. */
function idleClock(onIdle: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    arm(ms: number) {
      clearTimeout(timer);
      timer = setTimeout(onIdle, ms);
    },
    disarm() {
      clearTimeout(timer);
    },
  };
}

function viaFetch(
  fetchImpl: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  bound: number,
): Promise<Response> {
  const controller = new AbortController();
  const clock = idleClock(() => controller.abort(noAnswer()));
  const caller = init?.signal;
  if (caller) {
    if (caller.aborted) controller.abort(caller.reason);
    else {
      caller.addEventListener(
        "abort",
        () => {
          clock.disarm();
          controller.abort(caller.reason);
        },
        { once: true },
      );
    }
  }
  clock.arm(bound);
  return fetchImpl(input, { ...init, signal: controller.signal }).then(
    (response) => {
      if (response.body === null) {
        clock.disarm();
        return response;
      }
      // The answer has started; from here each chunk of it restarts the clock.
      clock.arm(REQUEST_IDLE_BOUND_MS);
      const watched = response.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, out) {
            clock.arm(REQUEST_IDLE_BOUND_MS);
            out.enqueue(chunk);
          },
          flush() {
            clock.disarm();
          },
        }),
      );
      return new Response(watched, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    },
    (error: unknown) => {
      clock.disarm();
      throw error;
    },
  );
}

/** The bytes a request body carries, for the drain allowance. */
export function bodyBytes(body: BodyInit): number {
  if (body instanceof Blob) return body.size;
  if (body instanceof ArrayBuffer) return body.byteLength;
  if (ArrayBuffer.isView(body)) return body.byteLength;
  if (body instanceof FormData) {
    let total = 0;
    body.forEach((value) => {
      total += typeof value === "string" ? new TextEncoder().encode(value).byteLength : value.size;
    });
    return total;
  }
  return 0;
}

const NULL_BODY_STATUS = new Set([101, 204, 205, 304]);

/** `XMLHttpRequest.HEADERS_RECEIVED`, named here so the module loads where no XHR exists. */
const HEADERS_RECEIVED = 2;

function headersOf(raw: string): Headers {
  const headers = new Headers();
  for (const line of raw.trim().split(/[\r\n]+/)) {
    const at = line.indexOf(":");
    if (at > 0) headers.append(line.slice(0, at).trim(), line.slice(at + 1).trim());
  }
  return headers;
}

function viaXhr(
  makeXhr: () => XMLHttpRequest,
  input: RequestInfo | URL,
  init: RequestInit,
): Promise<Response> {
  const body = init.body as XMLHttpRequestBodyInit;
  const url = input instanceof Request ? input.url : String(input);
  const caller = init.signal;
  return new Promise<Response>((resolve, reject) => {
    const xhr = makeXhr();
    let settled = false;
    const settle = (finish: () => void) => {
      if (settled) return;
      settled = true;
      clock.disarm();
      caller?.removeEventListener("abort", onCallerAbort);
      finish();
    };
    const clock = idleClock(() => {
      settle(() => reject(noAnswer()));
      xhr.abort();
    });
    const onCallerAbort = () => {
      settle(() => reject(caller?.reason ?? new DOMException("aborted", "AbortError")));
      xhr.abort();
    };
    if (caller?.aborted) {
      reject(caller.reason ?? new DOMException("aborted", "AbortError"));
      return;
    }
    caller?.addEventListener("abort", onCallerAbort, { once: true });

    xhr.open(init.method ?? "GET", url);
    new Headers(init.headers).forEach((value, name) => xhr.setRequestHeader(name, value));
    xhr.withCredentials = init.credentials === "include";
    xhr.responseType = "text";

    // Upload listeners go on before `send`: the platform fires upload events
    // only for listeners registered by then (XHR standard, "upload listener flag").
    xhr.upload.addEventListener("progress", () => clock.arm(REQUEST_IDLE_BOUND_MS));
    xhr.upload.addEventListener("load", () => clock.arm(answerWaitAfterSendMs(bodyBytes(body))));
    xhr.addEventListener("readystatechange", () => {
      if (xhr.readyState >= HEADERS_RECEIVED) clock.arm(REQUEST_IDLE_BOUND_MS);
    });
    xhr.addEventListener("progress", () => clock.arm(REQUEST_IDLE_BOUND_MS));
    xhr.addEventListener("load", () => {
      if (xhr.status === 0) {
        settle(() => reject(new TypeError("Network request failed")));
        return;
      }
      const response = new Response(
        NULL_BODY_STATUS.has(xhr.status) ? null : String(xhr.response ?? ""),
        {
          status: xhr.status,
          statusText: xhr.statusText,
          headers: headersOf(xhr.getAllResponseHeaders()),
        },
      );
      settle(() => resolve(response));
    });
    xhr.addEventListener("error", () => settle(() => reject(new TypeError("Network request failed"))));

    clock.arm(REQUEST_IDLE_BOUND_MS);
    xhr.send(body);
  });
}
