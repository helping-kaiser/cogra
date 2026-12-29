import { describe, expect, it, vi } from "vitest";

import { createPartUploader, MAX_RETRY_AFTER_MS, retryAfterMs, uploadsOrigin } from "./part-uploader";
import { MAX_ATTEMPTS, delayMs } from "./upload-retry";

// The clock is a list rather than a timer: every wait is recorded and returns
// immediately, so a suite that exercises a whole 31-second retry budget costs
// nothing and the schedule itself can be asserted. `random` is pinned too, so
// the jitter is a fixed roll rather than a source of flake.
function harness(
  responses: readonly (Response | Error)[],
  options: {
    random?: number;
    blob?: Blob;
    partSize?: number;
    partCount?: number;
    /** What the session refresh answers; it also rotates the token when true. */
    refreshes?: boolean;
    /** Called on each wait, with its length. */
    onSleep?: (ms: number) => void;
    signal?: AbortSignal;
    now?: number;
  } = {},
) {
  const waits: number[] = [];
  const requests: { url: string; init: RequestInit }[] = [];
  let call = 0;
  let token = "tok";
  const refresh = vi.fn<(stale: string | null) => Promise<boolean>>(async () => {
    if (options.refreshes === false) return false;
    token = "rotated";
    return true;
  });
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), init: init ?? {} });
    const next = responses[Math.min(call, responses.length - 1)];
    call += 1;
    if (next instanceof Error) throw next;
    return next as Response;
  }) as unknown as typeof fetch;

  const uploader = createPartUploader({
    origin: "https://api.example",
    accessToken: () => token,
    refresh,
    sleep: async (ms) => {
      waits.push(ms);
      options.onSleep?.(ms);
    },
    now: () => options.now ?? 0,
    random: () => options.random ?? 0,
    fetchImpl,
  });

  const size = 10;
  const blob = options.blob ?? new Blob([new Uint8Array(size) as BlobPart]);
  return {
    waits,
    requests,
    fetchImpl,
    refresh,
    /** The run's failure as its sentence, null on success. */
    run: async () =>
      (await uploader.sendAll("up-1", blob, options.partSize ?? 4, options.partCount ?? 3, options.signal))?.message ??
      null,
    /** The run's failure whole: its sentence and whether it was the rate limit. */
    failure: () => uploader.sendAll("up-1", blob, options.partSize ?? 4, options.partCount ?? 3, options.signal),
  };
}

const ok = () => new Response(null, { status: 200 });
const status = (code: number) => new Response(null, { status: code });

describe("uploadsOrigin", () => {
  it("takes the origin of an absolute endpoint", () => {
    expect(uploadsOrigin("https://api.example:8443/graphql")).toBe("https://api.example:8443");
  });

  it("stays same-origin for the browser's relative endpoint", () => {
    // The browser talks to `/graphql` through the rewrite; the part route has
    // to go through the same origin or the phone's one trusted certificate
    // does not cover it.
    expect(uploadsOrigin("/graphql")).toBe("");
  });
});

describe("a part refused to a frozen account", () => {
  function refusedWith(answer: Response) {
    const heard: unknown[] = [];
    const uploader = createPartUploader({
      origin: "",
      accessToken: () => "tok",
      refresh: async () => false,
      watchFreeze: () => (kind) => heard.push(kind),
      fetchImpl: (async () => answer) as unknown as typeof fetch,
    });
    const run = uploader.sendAll("up-1", new Blob([new Uint8Array(4) as BlobPart]), 4, 1);
    return { heard, run };
  }

  it("hands the kind on and ends the upload as any refusal does", async () => {
    const body = { code: "ACCOUNT_FROZEN", message: "frozen", field: null, accountFreeze: "HOLD" };
    const { heard, run } = refusedWith(new Response(JSON.stringify(body), { status: 403 }));
    expect((await run)?.message).toBe("The server would not take that video.");
    expect(heard).toEqual(["HOLD"]);
  });

  it.each([
    ["another code", new Response(JSON.stringify({ code: "FORBIDDEN" }), { status: 403 })],
    ["no body it can read", new Response("no", { status: 403 })],
  ])("hears nothing in a 403 with %s", async (_name, answer) => {
    const { heard, run } = refusedWith(answer);
    expect(await run).not.toBeNull();
    expect(heard).toEqual([]);
  });
});

describe("sendAll", () => {
  it("sends every part in order, sequentially, at the dictated cut", async () => {
    const h = harness([ok()]);
    expect(await h.run()).toBeNull();

    expect(h.requests.map((r) => r.url)).toEqual([
      "https://api.example/media/uploads/up-1/parts/1",
      "https://api.example/media/uploads/up-1/parts/2",
      "https://api.example/media/uploads/up-1/parts/3",
    ]);
    // Every part but the last is exactly the dictated size; the last is what
    // remains. Any other size is refused at the route.
    const sizes = await Promise.all(
      h.requests.map((r) => (r.init.body as Blob).size),
    );
    expect(sizes).toEqual([4, 4, 2]);
    // Nothing waited: the first attempt of each part is immediate.
    expect(h.waits).toEqual([]);
  });

  it("carries the bearer token and raw bytes", async () => {
    const h = harness([ok()]);
    await h.run();

    const first = h.requests[0]!;
    expect(first.init.method).toBe("PUT");
    expect(first.init.headers).toEqual({
      authorization: "Bearer tok",
      "content-type": "application/octet-stream",
    });
    expect(first.init.body).toBeInstanceOf(Blob);
  });

  it("re-reads the token per attempt, so a refresh mid-upload lands", async () => {
    const tokens = ["stale", "fresh", "fresh"];
    let read = 0;
    const uploader = createPartUploader({
      origin: "",
      accessToken: () => tokens[Math.min(read++, tokens.length - 1)]!,
      refresh: async () => true,
      sleep: async () => {},
      random: () => 0,
      fetchImpl: vi.fn(async () => status(200)) as unknown as typeof fetch,
    });
    await uploader.sendAll("up-1", new Blob([new Uint8Array(2) as BlobPart]), 1, 2);
    expect(read).toBe(2);
  });
});

// The parts of a long upload outlive the token, and a tab can change accounts
// under them: each is asked about before it leaves.
describe("the session a part leaves in", () => {
  type Standing = "ready" | "unsettled" | "gone";
  function under(standings: readonly Standing[], onSettle: () => void = () => {}) {
    const sent: string[] = [];
    const waits: number[] = [];
    let asked = 0;
    const uploader = createPartUploader({
      origin: "",
      accessToken: () => "tok",
      refresh: async () => true,
      settle: async () => {
        onSettle();
        const next = standings[Math.min(asked, standings.length - 1)]!;
        asked += 1;
        return next;
      },
      sleep: async (ms) => {
        waits.push(ms);
      },
      random: () => 0,
      fetchImpl: (async (url: string) => {
        sent.push(url);
        return ok();
      }) as unknown as typeof fetch,
    });
    const run = (signal?: AbortSignal) => uploader.sendAll("up-1", new Blob([new Uint8Array(8) as BlobPart]), 4, 2, signal);
    return { sent, waits, run };
  }

  it("waits out a token that could not be replaced, on the budget a dropped link has", async () => {
    const h = under(["unsettled", "unsettled", "ready"]);
    expect(await h.run()).toBeNull();
    expect(h.sent).toEqual(["/media/uploads/up-1/parts/1", "/media/uploads/up-1/parts/2"]);
    expect(h.waits).toEqual([delayMs(2, 0), delayMs(3, 0)]);
  });

  it("gives up once that budget is spent, with no part sent", async () => {
    const h = under(["unsettled"]);
    expect((await h.run())?.message).toBe("The upload could not reach the server.");
    expect(h.sent).toEqual([]);
    expect(h.waits).toHaveLength(MAX_ATTEMPTS - 1);
  });

  it("stops at once where the account that began it is gone", async () => {
    const h = under(["ready", "gone"]);
    expect(await h.run()).not.toBeNull();
    expect(h.sent).toEqual(["/media/uploads/up-1/parts/1"]);
    expect(h.waits).toEqual([]);
  });

  it("sends nothing where it was canceled while the session settled", async () => {
    const cancel = new AbortController();
    const h = under(["ready"], () => cancel.abort());
    expect((await h.run(cancel.signal))?.message).toBe("The upload was canceled.");
    expect(h.sent).toEqual([]);
  });
});

describe("retry", () => {
  it("retries a transport fault on the equal-jitter schedule and succeeds", async () => {
    // Two network faults, then the part lands.
    const h = harness([new TypeError("network"), new TypeError("network"), ok()], {
      partCount: 1,
      partSize: 10,
      random: 0,
    });
    expect(await h.run()).toBeNull();
    // Attempt 1 waits nothing; attempts 2 and 3 wait the floor of their window.
    expect(h.waits).toEqual([delayMs(2, 0), delayMs(3, 0)]);
    expect(h.requests).toHaveLength(3);
  });

  it("randomises the second half of each wait", async () => {
    const h = harness([new TypeError("network"), ok()], {
      partCount: 1,
      partSize: 10,
      random: 1,
    });
    await h.run();
    expect(h.waits).toEqual([delayMs(2, 1)]);
  });

  it("spends exactly the budget on a link that never comes back, then gives up", async () => {
    const h = harness([new TypeError("network")], { partCount: 1, partSize: 10 });
    expect(await h.failure()).toEqual({ message: "The upload could not reach the server.", limited: false });
    expect(h.requests).toHaveLength(MAX_ATTEMPTS);
    expect(h.waits).toHaveLength(MAX_ATTEMPTS - 1);
    expect(h.waits.reduce((a, b) => a + b, 0)).toBe(15_500);
  });

  it("retries a 5xx, because the server may yet answer", async () => {
    const h = harness([status(503), status(500), ok()], { partCount: 1, partSize: 10 });
    expect(await h.run()).toBeNull();
    expect(h.requests).toHaveLength(3);
  });

  it("refreshes the session on a 401 and lands the part with the rotated token", async () => {
    // A long upload outlives the access token; nothing around the part loop
    // refreshes it, so the uploader has to.
    const h = harness([status(401), ok()], { partCount: 1, partSize: 10 });
    expect(await h.run()).toBeNull();
    expect(h.refresh).toHaveBeenCalledTimes(1);
    // The refresh is told which token went stale, so a rotation another caller
    // already made is not spent twice.
    expect(h.refresh).toHaveBeenCalledWith("tok");
    expect(h.requests).toHaveLength(2);
    expect((h.requests[0]!.init.headers as Record<string, string>).authorization).toBe(
      "Bearer tok",
    );
    expect((h.requests[1]!.init.headers as Record<string, string>).authorization).toBe(
      "Bearer rotated",
    );
  });

  it("fails distinctly on a 401 that persists after a refresh, without burning the budget", async () => {
    const h = harness([status(401)], { partCount: 3, partSize: 4 });
    expect(await h.run()).toBe("The server would not take that video.");
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(h.requests).toHaveLength(2);
  });

  it("fails the same way when the refresh itself finds no session", async () => {
    const h = harness([status(401)], { partCount: 1, partSize: 10, refreshes: false });
    expect(await h.run()).toBe("The server would not take that video.");
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(h.requests).toHaveLength(1);
  });

  it("refreshes per part: a token that expires twice in one upload is rotated twice", async () => {
    const h = harness([status(401), ok(), status(401), ok()], { partCount: 2, partSize: 5 });
    expect(await h.run()).toBeNull();
    expect(h.refresh).toHaveBeenCalledTimes(2);
  });

  it("does not refresh when nothing was refused", async () => {
    const h = harness([ok()]);
    await h.run();
    expect(h.refresh).not.toHaveBeenCalled();
  });

  it("stops at the first part that gives up, rather than burning the budget on the rest", async () => {
    const h = harness([new TypeError("network")], { partCount: 3, partSize: 4 });
    await h.run();
    // Six attempts, all on part 1.
    expect(h.requests).toHaveLength(MAX_ATTEMPTS);
    expect(new Set(h.requests.map((r) => r.url)).size).toBe(1);
  });
});

// Since PR 917 every part spends one unit of the account's attempt rate limit,
// and a part past it is answered HTTP 429, code RATE_LIMITED, before it is
// read or stored (api-spec.md "Every operation is charged an attempt first").
// RFC 6585 §4: a 429 "MAY include a Retry-After header indicating how long to
// wait before making a new request" (RFC 9110 §10.2.3).
describe("the attempt rate limit (429)", () => {
  const limited = (retryAfter?: string) =>
    new Response(JSON.stringify({ code: "RATE_LIMITED", message: "slow down", field: [] }), {
      status: 429,
      headers: retryAfter === undefined ? {} : { "retry-after": retryAfter },
    });

  it("sends the same part again after the backoff, and the upload goes on", async () => {
    const h = harness([limited(), limited(), ok()], { partCount: 1, partSize: 10, random: 0 });
    expect(await h.run()).toBeNull();
    expect(h.waits).toEqual([delayMs(2, 0), delayMs(3, 0)]);
    expect(h.requests.map((r) => r.url)).toEqual(Array(3).fill("https://api.example/media/uploads/up-1/parts/1"));
  });

  it("waits as Retry-After says, in seconds or as an HTTP-date", async () => {
    const seconds = harness([limited("3"), ok()], { partCount: 1, partSize: 10 });
    expect(await seconds.run()).toBeNull();
    expect(seconds.waits).toEqual([3_000]);
    const date = harness([limited("Wed, 16 Dec 2026 12:00:05 GMT"), ok()], {
      partCount: 1,
      partSize: 10,
      now: Date.parse("Wed, 16 Dec 2026 12:00:00 GMT"),
    });
    expect(await date.run()).toBeNull();
    expect(date.waits).toEqual([5_000]);
  });

  it("gives up after the same budget a dropped link has, and never moves to the next part", async () => {
    const h = harness([limited()], { partCount: 3, partSize: 4 });
    // Told by its field: `uploads.ts` reads the limit off it, never off the words.
    expect(await h.failure()).toEqual({ message: "The upload kept meeting the rate limit.", limited: true });
    expect(h.requests).toHaveLength(MAX_ATTEMPTS);
    expect(h.waits).toHaveLength(MAX_ATTEMPTS - 1);
    expect(h.requests.every((r) => r.url.endsWith("/parts/1"))).toBe(true);
  });

  it("gives up at once on a Retry-After longer than it waits out", async () => {
    const h = harness([limited(String(MAX_RETRY_AFTER_MS / 1_000 + 1))], { partCount: 1, partSize: 10 });
    expect(await h.failure()).toEqual({ message: "The upload kept meeting the rate limit.", limited: true });
    expect(h.requests).toHaveLength(1);
    expect(h.waits).toEqual([]);
  });

  it("is canceled during its wait: no further send", async () => {
    const controller = new AbortController();
    const h = harness([limited(), ok()], {
      partCount: 1,
      partSize: 10,
      signal: controller.signal,
      onSleep: () => controller.abort(),
    });
    expect(await h.run()).toBe("The upload was canceled.");
    expect(h.requests).toHaveLength(1);
  });

  it("leaves every other refusal final, as before", async () => {
    const h = harness([status(403)], { partCount: 1, partSize: 10 });
    expect(await h.run()).toBe("The server would not take that video.");
    expect(h.requests).toHaveLength(1);
    expect(h.waits).toEqual([]);
  });

  it("reads Retry-After by RFC 9110: delay-seconds, an HTTP-date, else nothing", () => {
    expect(retryAfterMs(null, 0)).toBeNull();
    expect(retryAfterMs(" 2 ", 0)).toBe(2_000);
    expect(retryAfterMs("Thu, 01 Jan 1970 00:00:10 GMT", 4_000)).toBe(6_000);
    expect(retryAfterMs("Thu, 01 Jan 1970 00:00:01 GMT", 4_000)).toBe(0);
    expect(retryAfterMs("soon", 0)).toBeNull();
  });
});

describe("refusals", () => {
  // The route answers 4xx with a `UserError`-shaped body, and the codes it
  // can carry — NOT_FOUND, BAD_INPUT, FORBIDDEN — are all terminal: the
  // request was wrong, and repeating it changes nothing but the clock.
  it.each([
    ["a session that does not exist", 404],
    ["a part of the wrong size", 400],
    ["an account that may not upload", 403],
  ])("aborts on %s without a single retry", async (_name, code) => {
    const h = harness([status(code)], { partCount: 3, partSize: 4 });
    expect(await h.run()).toBe("The server would not take that video.");
    expect(h.requests).toHaveLength(1);
    expect(h.waits).toEqual([]);
  });

  it("treats anything below 500 as an answer rather than a fault", async () => {
    const h = harness([status(302)], { partCount: 1, partSize: 10 });
    expect(await h.run()).toBe("The server would not take that video.");
    expect(h.requests).toHaveLength(1);
  });

  it("refuses a plan the bytes cannot fill instead of sending an empty part", async () => {
    // A part count larger than the blob divides into: the route would refuse
    // the zero-length part, but there is nothing to learn from asking.
    const h = harness([ok()], { partCount: 4, partSize: 4 });
    expect(await h.run()).toBe("That file could not be read as a video.");
    expect(h.requests).toHaveLength(3);
  });
});
