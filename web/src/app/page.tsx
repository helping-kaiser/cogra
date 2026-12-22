import { headers } from "next/headers";

import { landingDevice } from "./landing/device";
import { Landing } from "./landing/landing";
import { RootView } from "./root-view";

/**
 * "/" (web.md, Routes). The device is read here, on the server, from the
 * request (Landing.md), which makes the route dynamic; the session and whether
 * this is the installed app are the browser's to say, so `RootView` decides
 * who sees the landing.
 */
export default async function RootPage() {
  const device = landingDevice((await headers()).get("user-agent"));
  return <RootView landing={<Landing device={device} />} />;
}
