// @vitest-environment node
// Landing.md: the device is decided from what the browser reports, never asked.

import { describe, expect, it } from "vitest";

import { landingDevice } from "./device";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
const MAC_OR_IPAD =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

describe("the landing's device", () => {
  it.each([
    ["an iPhone", IPHONE, "iphone"],
    ["an Android phone", ANDROID, "android"],
    ["a Mac, and an iPad that reports one", MAC_OR_IPAD, "any"],
    ["a Windows computer", WINDOWS, "any"],
    ["an empty header", "", "any"],
    ["no header", null, "any"],
  ] as const)("reads %s", (_name, userAgent, device) => {
    expect(landingDevice(userAgent)).toBe(device);
  });
});
