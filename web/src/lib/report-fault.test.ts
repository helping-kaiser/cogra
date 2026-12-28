import { CombinedGraphQLErrors } from "@apollo/client/errors";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { bestEffort, reportFault } from "./report-fault";

const SECRET = "eyJhbGciOiJFZERTQSJ9-secret";

const said: unknown[][] = [];
beforeEach(() => {
  said.length = 0;
  vi.spyOn(console, "warn").mockImplementation((...args) => void said.push(args));
});
afterEach(() => vi.restoreAllMocks());

describe("reportFault", () => {
  it("names the place and the error's class", () => {
    reportFault("an API call", new TypeError("Failed to fetch"));
    expect(said).toEqual([["cogra: an API call failed (TypeError)"]]);
  });

  it("names the API's error codes, each once", () => {
    const error = (code: string) => ({ message: "refused", extensions: { code } });
    reportFault(
      "an API call",
      new CombinedGraphQLErrors({ errors: [error("INTERNAL"), error("INTERNAL"), error("ACCOUNT_FROZEN")] }),
    );
    expect(said).toEqual([["cogra: an API call failed (CombinedGraphQLErrors INTERNAL ACCOUNT_FROZEN)"]]);
  });

  it("prints nothing a fault carries, wherever it carries it", () => {
    let unreadable: unknown;
    try {
      JSON.parse(SECRET);
    } catch (cause) {
      unreadable = cause;
    }
    const renamed = Object.assign(new Error(SECRET, { cause: SECRET }), { name: SECRET, token: SECRET });
    const answered = new CombinedGraphQLErrors({
      data: { token: SECRET },
      errors: [{ message: SECRET, path: [SECRET], extensions: { code: SECRET, detail: SECRET } }],
    });
    for (const cause of [new Error(SECRET), unreadable, renamed, answered, SECRET, { token: SECRET }, undefined]) {
      reportFault("a step", cause);
    }
    expect(said).toEqual(
      ["Error", "SyntaxError", "Error", "CombinedGraphQLErrors", "string", "object", "undefined"].map((kind) => [
        `cogra: a step failed (${kind})`,
      ]),
    );
  });
});

describe("bestEffort", () => {
  it("says nothing of a step that went through", async () => {
    await bestEffort("a step", async () => "done");
    expect(said).toEqual([]);
  });

  it("goes on past a step that rejects and one that throws, and names each", async () => {
    await bestEffort("the first", () => Promise.reject(new DOMException(SECRET, "AbortError")));
    await bestEffort("the second", () => {
      throw new RangeError(SECRET);
    });
    expect(said).toEqual([
      ["cogra: the first failed (AbortError)"],
      ["cogra: the second failed (RangeError)"],
    ]);
  });
});
