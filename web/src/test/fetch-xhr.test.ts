// The suites' fetch-backed XHR (fetch-xhr.ts): it reports what a live page's
// request did, and a request that outlives its page fires nothing — never a
// wrong-realm TypeError into a torn-down environment (PR 942).

import { HttpResponse, http } from "msw/http";
import { afterEach, describe, expect, it, vi } from "vitest";

import { beginPageForTests, endPageForTests, FetchBackedXhr } from "./fetch-xhr";
import { startMswServer } from "./msw";

const OK = "http://localhost/ok";
const BROKEN = "http://localhost/broken";
const HELD = "http://localhost/held";

const held: (() => void)[] = [];
const reached = { held: 0 };

startMswServer(
  http.post(OK, () => HttpResponse.text("fine")),
  http.post(BROKEN, () => HttpResponse.error()),
  http.post(HELD, async () => {
    reached.held += 1;
    await new Promise<void>((resolve) => held.push(resolve));
    return HttpResponse.text("late");
  }),
);

afterEach(() => {
  for (const release of held.splice(0)) release();
  reached.held = 0;
  vi.unstubAllGlobals();
  beginPageForTests();
});

/** Every event the request fires, by type, until `until` fires or `ms` pass. */
function watch(xhr: FetchBackedXhr, until: string, ms = 1000): Promise<string[]> {
  const seen: string[] = [];
  return new Promise((resolve) => {
    for (const type of ["readystatechange", "load", "error"]) {
      xhr.addEventListener(type, () => {
        seen.push(type);
        if (type === until) resolve(seen);
      });
    }
    setTimeout(() => resolve(seen), ms);
  });
}

function post(url: string): FetchBackedXhr {
  const xhr = new FetchBackedXhr();
  xhr.open("POST", url);
  xhr.send("body");
  return xhr;
}

describe("a request in a live page", () => {
  it("answers with load and the response", async () => {
    const xhr = new FetchBackedXhr();
    const seen = watch(xhr, "load");
    xhr.open("POST", OK);
    xhr.send("body");
    expect(await seen).toEqual(["readystatechange", "load"]);
    expect(xhr.status).toBe(200);
    expect(xhr.response).toBe("fine");
  });

  it("reaches its error listener on a network failure: nothing is swallowed", async () => {
    const xhr = new FetchBackedXhr();
    const seen = watch(xhr, "error");
    xhr.open("POST", BROKEN);
    xhr.send("body");
    expect(await seen).toEqual(["error"]);
    expect(xhr.readyState).toBe(4);
  });

  it("builds its events in its own realm, whatever Event the global names", async () => {
    // As after Vitest's jsdom teardown, which hands the global `Event` back
    // to Node's: jsdom refuses any other realm's event with a TypeError.
    class OtherRealmEvent {
      constructor(readonly type: string) {}
    }
    const xhr = new FetchBackedXhr();
    const seen = watch(xhr, "error");
    vi.stubGlobal("Event", OtherRealmEvent);
    xhr.open("POST", BROKEN);
    xhr.send("body");
    expect(await seen).toEqual(["error"]);
  });

  it("fires nothing once aborted", async () => {
    const xhr = post(HELD);
    const seen = watch(xhr, "never", 200);
    await vi.waitFor(() => expect(reached.held).toBe(1));
    xhr.abort();
    held.splice(0).forEach((release) => release());
    expect(await seen).toEqual([]);
  });
});

describe("a request that outlives its page", () => {
  it("ends with the page, firing nothing when its answer comes", async () => {
    const xhr = post(HELD);
    const seen = watch(xhr, "never", 200);
    await vi.waitFor(() => expect(reached.held).toBe(1));
    endPageForTests();
    held.splice(0).forEach((release) => release());
    expect(await seen).toEqual([]);
  });

  it("is never sent once the page has ended", async () => {
    endPageForTests();
    const xhr = new FetchBackedXhr();
    const seen = watch(xhr, "never", 200);
    xhr.open("POST", HELD);
    xhr.send("body");
    expect(await seen).toEqual([]);
    expect(reached.held).toBe(0);
  });
});
