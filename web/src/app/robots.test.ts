// @vitest-environment node
// The crawler rule: every user agent is disallowed from the whole site, with
// no allow carve-out, no sitemap and no host (Next docs, `robots.txt` file
// convention).

import { describe, expect, it } from "vitest";

import robots from "./robots";

describe("robots", () => {
  it("disallows every user agent from the whole site", () => {
    expect(robots()).toStrictEqual({ rules: { userAgent: "*", disallow: "/" } });
  });

  it("names no allow, sitemap or host", () => {
    const result = robots();
    expect(result).not.toHaveProperty("sitemap");
    expect(result).not.toHaveProperty("host");
    expect(result.rules).not.toHaveProperty("allow");
  });
});
