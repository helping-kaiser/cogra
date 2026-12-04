// "Key here" is the slot's key compared with the account's attached key
// (`keyUsable`; auth.md "Multi-account device custody"; Android's
// `holdsAccountKey`, #794): a slot key the account does not run on reads as
// not here. An attached key that cannot be read leaves the answer at "here"
// (the orchestrator's ruling, pending design's law (seam 575 point 6)).

import { screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { describe, expect, it } from "vitest";

import { toBase64 } from "@/lib/crypto/bytes";
import { createTokenStore } from "@/lib/session/token-store";
import type { IdentityStore } from "@/lib/identity/store";
import { FAKE_SLOT_PUBLIC_KEY, OTHER_DEVICE_PUBLIC_KEY, fakeIdentityStore } from "@/test/identity";
import { meHandler } from "@/test/invites";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { useKeyOnDevice, useKeyOnDeviceState } from "./use-key-on-device";

const server = startMswServer();

function Probe({ store }: { store: IdentityStore }) {
  const state = useKeyOnDeviceState(store);
  const here = useKeyOnDevice(store);
  return (
    <p data-testid="probe" data-here={String(here)}>
      {state}
    </p>
  );
}

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return store;
}

async function answer(store: IdentityStore) {
  renderWithProviders(<Probe store={store} />, { store: signedInStore() });
  await waitFor(() => expect(screen.getByTestId("probe").dataset.here).not.toBe("null"));
  const probe = screen.getByTestId("probe");
  return { state: probe.textContent, here: probe.dataset.here };
}

describe("useKeyOnDevice compares the slot's key with the attached one", () => {
  it("an empty slot is absent, without asking the account", async () => {
    let asked = 0;
    server.use(
      gqlLink.query("Me", () => {
        asked += 1;
        return HttpResponse.error();
      }),
    );
    expect(await answer(fakeIdentityStore({ keyOnDevice: false }))).toEqual({ state: "absent", here: "false" });
    expect(asked).toBe(0);
  });

  it("the slot's key IS the attached key: present", async () => {
    server.use(meHandler("MEMBER", "u1", "ada", toBase64(FAKE_SLOT_PUBLIC_KEY)));
    expect(await answer(fakeIdentityStore({ keyOnDevice: true }))).toEqual({ state: "present", here: "true" });
  });

  it("a slot key the account has NOT attached (its key is on another device): not here, though the slot alone reads present", async () => {
    server.use(meHandler("MEMBER", "u1", "ada", toBase64(OTHER_DEVICE_PUBLIC_KEY)));
    expect(await answer(fakeIdentityStore({ keyOnDevice: true }))).toEqual({ state: "present", here: "false" });
  });

  it("no key attached yet (the pre-attach window): the slot's key counts", async () => {
    server.use(meHandler("APPLICANT", "u1", "ada", null));
    expect(await answer(fakeIdentityStore({ keyOnDevice: true }))).toEqual({ state: "present", here: "true" });
  });

  it("an attached key that cannot be read leaves the answer at present", async () => {
    server.use(gqlLink.query("Me", () => HttpResponse.error()));
    expect(await answer(fakeIdentityStore({ keyOnDevice: true }))).toEqual({ state: "present", here: "true" });
  });

  it("custody that cannot be reached is unavailable", async () => {
    const store = { ...fakeIdentityStore(), actorKey: () => Promise.reject(new Error("blocked")) } as IdentityStore;
    expect(await answer(store)).toEqual({ state: "unavailable", here: "false" });
  });
});
