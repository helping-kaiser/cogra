import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CLIENT_LANGUAGE, legalTexts } from "./language";

const text = (language: string) => ({ language, body: `body-${language}` });

describe("the languages of a legal text", () => {
  it("are the English and the German one, whatever else is published", () => {
    expect(legalTexts([text("de"), text("tr"), text("en")])).toEqual({ en: text("en"), de: text("de") });
  });

  it("take the exact tag before another of its language", () => {
    expect(legalTexts([text("en-GB"), text("en"), text("de-AT")])).toEqual({ en: text("en"), de: text("de-AT") });
    expect(legalTexts([text("EN-gb")])).toEqual({ en: text("EN-gb"), de: null });
  });

  it("are none without the language the pages open in", () => {
    expect(legalTexts([text("de")])).toBeNull();
    expect(legalTexts([])).toBeNull();
  });

  // One constant, two places: a client that learns a language moves both.
  it("open in the language the page itself declares", () => {
    const layout = readFileSync(join(process.cwd(), "src/app/layout.tsx"), "utf8");
    expect(layout).toContain(`lang="${CLIENT_LANGUAGE}"`);
  });
});
