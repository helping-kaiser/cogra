// @vitest-environment jsdom
//
// The wire shape of an upload, asserted rather than assumed. `uploadMedia` is
// the app's only operation that carries bytes, and it rides the GraphQL
// multipart request spec — so what this file proves is that a mutation holding a
// `File` leaves as `multipart/form-data` with the spec's three parts, and that
// every other operation still leaves as the plain JSON POST it was before the
// terminating link changed.

import { ApolloClient, InMemoryCache } from "@apollo/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LogInDocument, UploadMediaDocument } from "@/__generated__/graphql";
import { setDefaultXhrForTests } from "./api/bounded-fetch";
import { uploadMedia } from "./api/media-api";
import { authorizedLink } from "./apollo-link";
import type { TokenStore } from "@/lib/session/token-store";
import { FakeXhr } from "@/test/fake-xhr";

function store(token: string | null): TokenStore {
  return { accessToken: () => token } as TokenStore;
}

/** Captures the one request the link makes, and answers it with an empty body. */
function captureFetch() {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchStub = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ data: null }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchStub);
  return calls;
}

function clientWith(token: string | null, ready: () => Promise<void> = async () => {}) {
  return new ApolloClient({
    cache: new InMemoryCache(),
    link: authorizedLink(store(token), "/graphql", ready),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the terminating link", () => {
  it("sends a file as a GraphQL multipart request", async () => {
    // A body of bytes rides XMLHttpRequest, whose upload progress the request
    // bound reads (`api/bounded-fetch.ts`).
    FakeXhr.reset();
    setDefaultXhrForTests(() => new FakeXhr() as unknown as XMLHttpRequest);
    const file = new File([new Uint8Array([1, 2, 3]) as BlobPart], "shot.webp", {
      type: "image/webp",
    });

    const sent = clientWith("t0ken").mutate({
      mutation: UploadMediaDocument,
      variables: { input: { file } },
    });
    await vi.waitFor(() => expect(FakeXhr.made[0]?.sends).toBe(1));
    const xhr = FakeXhr.made[0]!;
    xhr.answer(200, JSON.stringify({ data: null }));
    await sent.catch(() => {});

    expect(xhr.method).toBe("POST");
    expect(xhr.url).toBe("/graphql");
    const body = xhr.body;
    expect(body).toBeInstanceOf(FormData);
    const form = body as FormData;

    // The spec's three parts, in its own vocabulary.
    const operations = JSON.parse(form.get("operations") as string);
    expect(operations.variables.input.file).toBeNull();

    const map = JSON.parse(form.get("map") as string);
    expect(Object.values(map)).toEqual([["variables.input.file"]]);

    // …and the file itself, under the field name the map points at.
    // FormData copies what it is given, so the part is compared by what a server
    // reads off it rather than by identity.
    const fieldName = Object.keys(map)[0]!;
    const part = form.get(fieldName) as File;
    expect(part.name).toBe("shot.webp");
    expect(part.type).toBe("image/webp");
    expect(part.size).toBe(3);

    // The auth link still runs ahead of it: an upload is an authored act.
    expect(xhr.headers.get("authorization")).toBe("Bearer t0ken");
    // The boundary is the browser's to choose, so the link must NOT have set a
    // content type of its own — a hand-set one would break the parse.
    expect(xhr.headers.has("content-type")).toBe(false);
  });

  it("ends an upload's own request when its signal aborts", async () => {
    FakeXhr.reset();
    setDefaultXhrForTests(() => new FakeXhr() as unknown as XMLHttpRequest);
    const abort = new AbortController();
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" });

    const upload = uploadMedia(clientWith("t0ken"), { blob }, abort.signal);
    await vi.waitFor(() => expect(FakeXhr.made[0]?.sends).toBe(1));
    expect(FakeXhr.made[0]!.aborted).toBe(false);
    abort.abort();

    expect(FakeXhr.made[0]!.aborted).toBe(true);
    expect((await upload).kind).toBe("failed");
  });

  it("never sends an upload whose signal has already aborted", async () => {
    FakeXhr.reset();
    setDefaultXhrForTests(() => new FakeXhr() as unknown as XMLHttpRequest);
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" });

    const upload = await uploadMedia(clientWith("t0ken"), { blob }, AbortSignal.abort());

    expect(upload.kind).toBe("failed");
    expect(FakeXhr.made.reduce((sends, xhr) => sends + xhr.sends, 0)).toBe(0);
  });

  it("leaves every fileless operation on the plain JSON POST", async () => {
    const calls = captureFetch();

    await clientWith(null).mutate({
      mutation: LogInDocument,
      variables: { input: { email: "ada@example.test", password: "secret" } },
    });

    const { init } = calls[0]!;
    expect(init.body).toBeTypeOf("string");
    expect(JSON.parse(init.body as string).variables.input.email).toBe("ada@example.test");
    const headers = init.headers as Record<string, string>;
    expect(headers["content-type"]).toContain("application/json");
    // No token in this tab: the request goes out anonymous rather than with an
    // empty bearer.
    expect(headers.authorization).toBeUndefined();
  });
});
