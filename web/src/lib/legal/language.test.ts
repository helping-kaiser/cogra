import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CLIENT_LANGUAGE, textForReader } from "./language";

const text = (language: string) => ({ language, body: language });

describe("the language of a legal text", () => {
  it("is the client's when the version is published in it", () => {
    expect(textForReader([text("en"), text("de")], "de")).toEqual(text("de"));
  });

  it("is English when the client's is not published, wherever English stands in the list", () => {
    expect(textForReader([text("de"), text("en")], "tr")).toEqual(text("en"));
  });

  it("meets a regional tag by its language, the exact tag first", () => {
    expect(textForReader([text("en"), text("de")], "de-AT")).toEqual(text("de"));
    expect(textForReader([text("de"), text("de-AT")], "de-at")).toEqual(text("de-AT"));
    expect(textForReader([text("de"), text("en-GB")], "tr")).toEqual(text("en-GB"));
  });

  it("is none when neither is published", () => {
    expect(textForReader([text("de")], "tr")).toBeNull();
    expect(textForReader([])).toBeNull();
  });

  it("reads English on this client, the language its pages declare", () => {
    const layout = readFileSync(join(process.cwd(), "src/app/layout.tsx"), "utf8");
    expect(layout).toContain(`lang="${CLIENT_LANGUAGE}"`);
    expect(textForReader([text("de"), text("en")])).toEqual(text("en"));
  });
});
