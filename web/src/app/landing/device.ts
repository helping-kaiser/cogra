// WHICH PHONE THE LANDING ANSWERS (Landing.md: decided from what the browser
// reports, on the server, and the reader is never asked). The user agent is
// the one hint every browser sends with the first request. An iPad reports a
// Mac, and a phone asking for the desktop site hides its kind: both read as
// `any`, which draws every way.

export type LandingDevice = "iphone" | "android" | "any";

export function landingDevice(userAgent: string | null): LandingDevice {
  if (userAgent === null) return "any";
  if (/\biPhone\b/.test(userAgent)) return "iphone";
  if (/\bAndroid\b/.test(userAgent)) return "android";
  return "any";
}
