// @vitest-environment node
//
// The request bound (r86 item 17; NetworkError.md): a request with nothing
// moving for the idle bound ends as no answer — aborted, never re-sent — and a
// request that keeps moving is never cut, however long it takes.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeXhr } from "@/test/fake-xhr";
import {
  MAIL_WAITING_OPERATIONS,
  MAIL_WAIT_BOUND_MS,
  REQUEST_IDLE_BOUND_MS,
  UPLOAD_FLOOR_BYTES_PER_SECOND,
  UPLOAD_IN_FLIGHT_CAP_BYTES,
  answerWaitAfterSendMs,
  bodyBytes,
  boundedFetch,
  boundForBody,
} from "./bounded-fetch";

const JSON_BODY = JSON.stringify({ operationName: "Feed", variables: {} });

/** A fetch that answers only when told to, and rejects with the abort reason. */
function scriptedFetch() {
  const seen: { signal: AbortSignal; answer: (r: Response) => void }[] = [];
  const impl = vi.fn(
    (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        const signal = init!.signal!;
        seen.push({ signal, answer: resolve });
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      }),
  );
  return { impl: impl as unknown as typeof fetch, calls: impl, seen };
}

/** Tracks a promise's settlement without awaiting it. */
function track<T>(promise: Promise<T>) {
  const state: { settled: boolean; value?: T; error?: unknown } = { settled: false };
  promise.then(
    (value) => Object.assign(state, { settled: true, value }),
    (error: unknown) => Object.assign(state, { settled: true, error }),
  );
  return state;
}

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  FakeXhr.reset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the figures", () => {
  it("is an idle bound of 30 s", () => {
    expect(REQUEST_IDLE_BOUND_MS).toBe(30_000);
  });

  it("gives an upload's tail the time it takes at the floor rate, capped at the buffer", () => {
    expect(answerWaitAfterSendMs(0)).toBe(REQUEST_IDLE_BOUND_MS);
    expect(answerWaitAfterSendMs(109_088)).toBe(
      REQUEST_IDLE_BOUND_MS + (109_088 / UPLOAD_FLOOR_BYTES_PER_SECOND) * 1000,
    );
    expect(answerWaitAfterSendMs(50 * 1024 * 1024)).toBe(
      answerWaitAfterSendMs(UPLOAD_IN_FLIGHT_CAP_BYTES),
    );
  });

  it("pins the figures: a 1000 B/s floor and a 256 KiB tail, so no wait after the body passes five minutes", () => {
    expect(UPLOAD_FLOOR_BYTES_PER_SECOND).toBe(1_000);
    expect(UPLOAD_IN_FLIGHT_CAP_BYTES).toBe(262_144);
    // jakob's 109,088-byte avatar keeps its whole tail: 139 s.
    expect(answerWaitAfterSendMs(109_088)).toBe(139_088);
    // An 8 MiB resumable part, or any body past the cap: about 4.9 minutes.
    expect(answerWaitAfterSendMs(8 * 1024 * 1024)).toBe(30_000 + 262_144);
    expect(answerWaitAfterSendMs(100 * 1024 * 1024)).toBeLessThan(5 * 60_000);
  });

  it("gives an operation that waits on outbound mail the mail bound", () => {
    expect(boundForBody(JSON.stringify({ operationName: "Register" }))).toBe(MAIL_WAIT_BOUND_MS);
    expect(boundForBody(JSON.stringify({ operationName: "RequestEmailChange" }))).toBe(
      MAIL_WAIT_BOUND_MS,
    );
    expect(boundForBody(JSON_BODY)).toBe(REQUEST_IDLE_BOUND_MS);
    expect(boundForBody("not json")).toBe(REQUEST_IDLE_BOUND_MS);
  });

  it("names every operation whose resolver sends mail before answering, and only those", () => {
    // Read off the server: a mutation resolver that takes the `Mailer` awaits
    // its send inside the request, so its client operation gets the mail bound.
    const source = readFileSync(
      fileURLToPath(new URL("../../../../crates/api/src/schema/mutation.rs", import.meta.url)),
      "utf8",
    );
    const resolvers = source.split(/\n\s*async fn /).slice(1);
    const mailing = resolvers
      .filter((body) => body.includes("Arc<dyn Mailer>"))
      .map((body) => body.slice(0, body.indexOf("(")))
      .map((name) => name.replace(/(^|_)([a-z])/g, (_m, _u, c: string) => c.toUpperCase()));
    expect(mailing.length).toBeGreaterThanOrEqual(8);
    expect(new Set(mailing)).toEqual(MAIL_WAITING_OPERATIONS);
    for (const name of MAIL_WAITING_OPERATIONS) {
      expect(boundForBody(JSON.stringify({ operationName: name }))).toBe(MAIL_WAIT_BOUND_MS);
    }
  });

  it("counts a multipart body's bytes", () => {
    const form = new FormData();
    form.append("operations", "abc");
    form.append("1", new Blob([new Uint8Array(1000)]), "upload.webp");
    expect(bodyBytes(form)).toBe(1003);
    expect(bodyBytes(new Blob([new Uint8Array(7)]))).toBe(7);
  });
});

describe("a GraphQL operation", () => {
  it("that never answers ends as no answer at the bound, and the request is aborted", async () => {
    const net = scriptedFetch();
    const call = track(boundedFetch({ fetchImpl: net.impl })("/graphql", { method: "POST", body: JSON_BODY }));
    await vi.advanceTimersByTimeAsync(REQUEST_IDLE_BOUND_MS - 1);
    expect(call.settled).toBe(false);
    expect(net.seen[0]!.signal.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(call.settled).toBe(true);
    expect((call.error as DOMException).name).toBe("TimeoutError");
    expect(net.seen[0]!.signal.aborted).toBe(true);
    expect(net.calls).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10 * REQUEST_IDLE_BOUND_MS);
    expect(net.calls).toHaveBeenCalledTimes(1);
  });

  it("answered at 29 s is read whole and never cut afterwards", async () => {
    const net = scriptedFetch();
    const call = track(boundedFetch({ fetchImpl: net.impl })("/graphql", { method: "POST", body: JSON_BODY }));
    await vi.advanceTimersByTimeAsync(29_000);
    net.seen[0]!.answer(new Response(JSON.stringify({ data: { ok: true } }), { status: 200 }));
    await flush();
    expect(call.settled).toBe(true);
    expect(await (call.value as Response).json()).toEqual({ data: { ok: true } });
    await vi.advanceTimersByTimeAsync(10 * REQUEST_IDLE_BOUND_MS);
    expect(net.seen[0]!.signal.aborted).toBe(false);
  });

  it("whose answer starts and then stalls ends as no answer one bound after its last byte", async () => {
    const net = scriptedFetch();
    let push!: ReadableStreamDefaultController<Uint8Array>;
    const stalled = new ReadableStream<Uint8Array>({
      start(controller) {
        push = controller;
      },
    });
    const call = track(boundedFetch({ fetchImpl: net.impl })("/graphql", { method: "POST", body: JSON_BODY }));
    net.seen[0]!.answer(new Response(stalled, { status: 200 }));
    await flush();
    const read = track((call.value as Response).text());
    net.seen[0]!.signal.addEventListener("abort", () => push.error(net.seen[0]!.signal.reason));

    await vi.advanceTimersByTimeAsync(20_000);
    push.enqueue(new TextEncoder().encode('{"da'));
    await vi.advanceTimersByTimeAsync(REQUEST_IDLE_BOUND_MS - 1);
    expect(read.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(read.settled).toBe(true);
    expect((read.error as DOMException).name).toBe("TimeoutError");
  });

  it("whose answer keeps arriving slowly is never cut", async () => {
    const net = scriptedFetch();
    let push!: ReadableStreamDefaultController<Uint8Array>;
    const slow = new ReadableStream<Uint8Array>({
      start(controller) {
        push = controller;
      },
    });
    const call = track(boundedFetch({ fetchImpl: net.impl })("/graphql", { method: "POST", body: JSON_BODY }));
    net.seen[0]!.answer(new Response(slow, { status: 200 }));
    await flush();
    const read = track((call.value as Response).text());
    for (let i = 0; i < 10; i += 1) {
      await vi.advanceTimersByTimeAsync(25_000);
      push.enqueue(new TextEncoder().encode("x"));
    }
    push.close();
    await flush();
    expect(read.value).toBe("xxxxxxxxxx");
    expect(net.seen[0]!.signal.aborted).toBe(false);
  });

  it("that waits on outbound mail is given the mail bound", async () => {
    const net = scriptedFetch();
    const body = JSON.stringify({ operationName: "Register", variables: {} });
    const call = track(boundedFetch({ fetchImpl: net.impl })("/graphql", { method: "POST", body }));
    await vi.advanceTimersByTimeAsync(MAIL_WAIT_BOUND_MS - 1);
    expect(call.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((call.error as DOMException).name).toBe("TimeoutError");
  });

  it("still ends the way its caller aborts it", async () => {
    const net = scriptedFetch();
    const own = new AbortController();
    const call = track(
      boundedFetch({ fetchImpl: net.impl })("/graphql", { method: "POST", body: JSON_BODY, signal: own.signal }),
    );
    own.abort(new DOMException("gone", "AbortError"));
    await flush();
    expect((call.error as DOMException).name).toBe("AbortError");
    expect(net.seen[0]!.signal.aborted).toBe(true);
  });
});

describe("an upload", () => {
  const send = (body: BodyInit, init: RequestInit = {}) =>
    track(
      boundedFetch({ makeXhr: () => new FakeXhr() as unknown as XMLHttpRequest })("/graphql", {
        method: "POST",
        body,
        ...init,
      }),
    );

  it("that never moves ends as no answer at the bound, and the request is aborted", async () => {
    const call = send(new Blob([new Uint8Array(100)]));
    const xhr = FakeXhr.made[0]!;
    await vi.advanceTimersByTimeAsync(REQUEST_IDLE_BOUND_MS - 1);
    expect(call.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((call.error as DOMException).name).toBe("TimeoutError");
    expect(xhr.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(10 * REQUEST_IDLE_BOUND_MS);
    expect(FakeXhr.made).toHaveLength(1);
    expect(xhr.sends).toBe(1);
  });

  it("that keeps moving slowly for minutes is never cut", async () => {
    const call = send(new Blob([new Uint8Array(109_088)]));
    const xhr = FakeXhr.made[0]!;
    for (let i = 0; i < 12; i += 1) {
      await vi.advanceTimersByTimeAsync(25_000);
      xhr.progressUp();
    }
    xhr.bodySent();
    await vi.advanceTimersByTimeAsync(20_000);
    xhr.answer(200, JSON.stringify({ data: { ok: 1 } }));
    await flush();
    expect(call.settled).toBe(true);
    expect(await (call.value as Response).json()).toEqual({ data: { ok: 1 } });
    expect(xhr.aborted).toBe(false);
  });

  it("whose body has gone waits the bound plus its tail's drain, then ends as no answer", async () => {
    const bytes = 109_088;
    const call = send(new Blob([new Uint8Array(bytes)]));
    const xhr = FakeXhr.made[0]!;
    xhr.bodySent();
    await vi.advanceTimersByTimeAsync(answerWaitAfterSendMs(bytes) - 1);
    expect(call.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((call.error as DOMException).name).toBe("TimeoutError");
    expect(xhr.aborted).toBe(true);
  });

  it("answered 29 s after its body went is read", async () => {
    const call = send(new Blob([new Uint8Array(10)]));
    const xhr = FakeXhr.made[0]!;
    xhr.bodySent();
    await vi.advanceTimersByTimeAsync(29_000);
    xhr.answer(200, "{}");
    await flush();
    expect((call.value as Response).status).toBe(200);
  });

  it("whose connection drops rejects the way fetch does", async () => {
    const call = send(new Blob([new Uint8Array(10)]));
    FakeXhr.made[0]!.fail();
    await flush();
    expect(call.error).toBeInstanceOf(TypeError);
  });

  it("carries the method, headers and body it was given", async () => {
    const form = new FormData();
    form.append("operations", "{}");
    send(form, { headers: { authorization: "Bearer t" } });
    const xhr = FakeXhr.made[0]!;
    expect(xhr.method).toBe("POST");
    expect(xhr.url).toBe("/graphql");
    expect(xhr.headers.get("authorization")).toBe("Bearer t");
    expect(xhr.body).toBe(form);
  });

  it("is aborted when its caller aborts", async () => {
    const own = new AbortController();
    const call = send(new Blob([new Uint8Array(10)]), { signal: own.signal });
    own.abort(new DOMException("gone", "AbortError"));
    await flush();
    expect((call.error as DOMException).name).toBe("AbortError");
    expect(FakeXhr.made[0]!.aborted).toBe(true);
  });
});
