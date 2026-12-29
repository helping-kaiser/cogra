// THE PICTURE'S OWN FLOW ABORTS AN UPLOAD NOTHING WAITS ON (jakob 2026-12-22:
// the profile edit's rule, ProfileEdit.md:119, "there too"): leaving the flow,
// or a newer framed picture, ends the request itself, and no late answer of it
// reaches the screen. A pressed change is the exception: it goes on when its
// seal closes (AvatarSeal.md:73), and its upload with it.
//
// The requests are scripted (`fake-xhr.ts`), so a test says when an upload
// answers and reads whether it was aborted.

import { createHash } from "node:crypto";

import type { ComponentProps } from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { usePathname } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccountFrozenGate } from "@/app/account-frozen-gate";
import { setDefaultXhrForTests } from "@/lib/api/bounded-fetch";
import { listDidntSignRows } from "@/lib/didnt-sign/rows";
import type { IdentityStore } from "@/lib/identity/store";
import { holdPicture, releaseHeldPicture } from "@/lib/profile/held-picture";
import { resetProfileChangeForTests } from "@/lib/profile/profile-change";
import { resetSignedProfileForTests } from "@/lib/profile/signed-profile";
import { readerState } from "@/lib/session/reader-state";
import { createTokenStore, tokenStore } from "@/lib/session/token-store";
import { AccountPreferencesSync } from "@/lib/settings/account-preferences-sync";
import { accountRead } from "@/test/account-read";
import { FakeXhr } from "@/test/fake-xhr";
import { fakeIdentityStore, holdKeyRead } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";

import { AvatarFlowScreen } from "./avatar-flow-screen";

const { push, replace } = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const place = vi.hoisted(() => ({ path: "/profile/picture", listeners: new Set<() => void>() }));
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    place.listeners.add(listener);
    return () => void place.listeners.delete(listener);
  };
  return {
    useRouter: () => ({ push, replace }),
    useSearchParams: () => new URLSearchParams(),
    usePathname: () =>
      useSyncExternalStore(
        subscribe,
        () => place.path,
        () => place.path,
      ),
  };
});

// Next's own link needs its running router: a plain click here is a client
// navigation, which is when Next calls `onNavigate`.
vi.mock("next/link", () => ({
  default: ({ onNavigate, children, ...anchor }: ComponentProps<"a"> & { onNavigate?: () => void }) => (
    <a
      {...anchor}
      onClick={(event) => {
        event.preventDefault();
        onNavigate?.();
      }}
    >
      {children}
    </a>
  ),
}));

const server = startMswServer();

/** What the stubbed canvas encodes to: eight zero bytes, and their digest. */
const ENCODED = new Uint8Array(8);
const ENCODED_DIGEST = createHash("sha256").update(ENCODED).digest("hex");

const SESSION = { accessToken: "access-1", refreshToken: "refresh-1", accountId: "u1" };

function myProfileHandler() {
  const text = (value: string | null) => ({ __typename: "ModeratedText", value, status: "NORMAL" });
  return gqlLink.query("MyProfile", () =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: "u1",
          handle: "ada",
          displayName: text("Ada"),
          bio: text("Old bio"),
          websiteUrl: text(null),
          avatar: null,
        },
      },
    }),
  );
}

/** Collects the picture each preparation names. */
function preparing(named: unknown[]) {
  return gqlLink.mutation("PrepareProfileUpdate", ({ variables }) => {
    named.push((variables as { input: { avatarMediaId?: string } }).input.avatarMediaId);
    return HttpResponse.json({
      data: {
        prepareProfileUpdate: {
          __typename: "PreparePayload",
          writes: [
            {
              __typename: "PreparedWrite",
              id: "w1",
              family: "REGISTRATION",
              canonicalProposal: "cHJvcG9zYWw=",
              gcAfterEpochs: 8,
            },
          ],
          userErrors: [],
        },
      },
    });
  });
}

/** The server's answer to an upload it took, as asset `id`. */
function uploaded(id: string): string {
  return JSON.stringify({
    data: {
      uploadMedia: {
        __typename: "UploadMediaPayload",
        media: {
          __typename: "MediaAttachment",
          id,
          url: `https://media.test/${id}.webp`,
          altText: null,
          status: "NORMAL",
          mimeType: "image/webp",
          options: { __typename: "MediaOptions", aspectRatio: "1:1", durationMs: null },
          coverMedia: null,
          coverTaken: false,
          state: "READY",
          failureReason: null,
          digest: ENCODED_DIGEST,
          uploadDigest: ENCODED_DIGEST,
        },
        userErrors: [],
      },
    },
  });
}

/** The server's refusal of an upload. */
const REFUSED = JSON.stringify({
  data: {
    uploadMedia: {
      __typename: "UploadMediaPayload",
      media: null,
      userErrors: [{ __typename: "UserError", code: "BAD_INPUT", message: "no", field: ["file"] }],
    },
  },
});

/** The server's refusal of an upload whose session has ended. */
const UPLOAD_UNAUTHENTICATED = JSON.stringify({
  data: {
    uploadMedia: {
      __typename: "UploadMediaPayload",
      media: null,
      userErrors: [{ __typename: "UserError", code: "UNAUTHENTICATED", message: "no", field: null }],
    },
  },
});

/** Refreshes the session of whichever account is active by then. */
function refreshing() {
  const calls = { count: 0 };
  const handler = gqlLink.mutation("RefreshSession", () => {
    calls.count += 1;
    const id = tokenStore.activeAccountId()!;
    const pair = { accessToken: `access-${id}-fresh`, refreshToken: `refresh-${id}-fresh` };
    const auth = { __typename: "AuthSession", ...pair, user: { __typename: "User", id, accountFreeze: null } };
    return HttpResponse.json({ data: { refreshSession: { __typename: "AuthPayload", auth, userErrors: [] } } });
  });
  return { handler, calls };
}

/** Preparations refused as UNAUTHENTICATED once `first` has run; counts what was sent. */
function preparingUnauthenticated(first: () => void) {
  const calls = { count: 0 };
  const handler = gqlLink.mutation("PrepareProfileUpdate", () => {
    calls.count += 1;
    first();
    const userErrors = [{ __typename: "UserError", code: "UNAUTHENTICATED", message: "no", field: null }];
    return HttpResponse.json({ data: { prepareProfileUpdate: { __typename: "PreparePayload", writes: null, userErrors } } });
  });
  return { handler, calls };
}

/** jsdom has no canvas and no WebP encoder; `held`, the encode waits for its release. */
function installEncoder({ held = false }: { held?: boolean } = {}) {
  let release: () => void = () => {};
  const gate = held ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve();
  const encoding = vi.fn();
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 1200, height: 1200, close: () => {} })),
  );
  class Canvas {
    constructor(
      public width: number,
      public height: number,
    ) {}
    getContext() {
      return { drawImage: () => {} };
    }
    async convertToBlob({ type }: { type: string }) {
      encoding();
      await gate;
      return new Blob([ENCODED as BlobPart], { type });
    }
  }
  vi.stubGlobal("OffscreenCanvas", Canvas);
  Object.defineProperty(URL, "createObjectURL", { value: () => "blob:preview", configurable: true });
  Object.defineProperty(URL, "revokeObjectURL", { value: () => {}, configurable: true });
  return { release: () => release(), encoding };
}

/** The nth upload, once its bytes are on their way. */
async function upload(nth: number): Promise<FakeXhr> {
  await waitFor(() => expect(FakeXhr.made[nth]?.sends).toBe(1));
  return FakeXhr.made[nth];
}

/** Turns enough for a request's answer to reach the screen, were it still heard. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));

/** The flow on the badge's pick, its crop open. */
async function renderFlow(identity: IdentityStore = fakeIdentityStore({ keyOnDevice: true })) {
  holdPicture(new File([new Uint8Array([1, 2, 3])], "face.jpg", { type: "image/jpeg" }));
  const store = createTokenStore();
  store.save(SESSION);
  const signer = fakeWriteSigner();
  const view = renderWithProviders(<AvatarFlowScreen store={identity} />, { store, writeSigner: signer });
  await screen.findByTestId("avatarCrop.next");
  return { ...view, signer };
}

/** The crop's Next: the seal opens over the running upload. */
async function next() {
  fireEvent.click(await screen.findByTestId("avatarCrop.next"));
  await screen.findByTestId("avatar-seal");
}

const gate = () => screen.queryByTestId("avatarSeal.gate");
const sign = () => fireEvent.click(screen.getByTestId("avatar-seal-sign"));

beforeEach(() => {
  window.localStorage.clear();
  push.mockClear();
  releaseHeldPicture();
  resetProfileChangeForTests();
  resetSignedProfileForTests();
  tokenStore.save(SESSION);
  FakeXhr.reset();
  setDefaultXhrForTests(() => new FakeXhr() as unknown as XMLHttpRequest);
});

afterEach(() => {
  tokenStore.clear();
  vi.unstubAllGlobals();
});

describe("a running upload nothing waits on any more", () => {
  it("is aborted when the flow is left from the seal, and its late answer changes nothing", async () => {
    installEncoder();
    const named: unknown[] = [];
    server.use(myProfileHandler(), preparing(named));
    const { unmount, signer } = await renderFlow();
    await next();
    const running = await upload(0);
    expect(running.aborted).toBe(false);

    fireEvent.click(screen.getByLabelText("Leave"));
    unmount();
    expect(running.aborted).toBe(true);
    running.answer(200, uploaded("m-late"));
    await settle();
    expect(named).toEqual([]);
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(FakeXhr.made).toHaveLength(1);
  });

  it("is aborted when the flow is left after a press another account made on the seal", async () => {
    installEncoder();
    const named: unknown[] = [];
    server.use(myProfileHandler(), preparing(named));
    const { unmount } = await renderFlow();
    await next();
    const running = await upload(0);
    tokenStore.save({ accessToken: "access-2", refreshToken: "refresh-2", accountId: "u2" });
    sign();
    await screen.findByTestId("avatar-seal-retry");
    fireEvent.click(screen.getByLabelText("Leave"));
    unmount();
    expect(running.aborted).toBe(true);
    expect(named).toEqual([]);
  });

  it("runs on through the seal's step back to the crop, and is aborted when the crop is left", async () => {
    installEncoder();
    server.use(myProfileHandler());
    const { unmount } = await renderFlow();
    await next();
    const running = await upload(0);

    fireEvent.click(screen.getByTestId("avatar-seal-back"));
    await screen.findByTestId("avatarCrop.next");
    await settle();
    expect(running.aborted).toBe(false);

    fireEvent.click(screen.getByLabelText("Back to your profile"));
    unmount();
    expect(running.aborted).toBe(true);
  });

  it("is aborted by a newer framed picture's upload, and its late answer never speaks for the newer one", async () => {
    installEncoder();
    const named: unknown[] = [];
    server.use(myProfileHandler(), preparing(named));
    await renderFlow();
    await next();
    const older = await upload(0);
    fireEvent.click(screen.getByTestId("avatar-seal-back"));
    await next();
    const newer = await upload(1);
    expect(older.aborted).toBe(true);
    expect(newer.aborted).toBe(false);

    older.answer(200, REFUSED);
    await settle();
    expect(gate()).toHaveAttribute("data-testid-key", "uploading");
    sign();
    await settle();
    expect(named).toEqual([]);
    newer.answer(200, uploaded("m-new"));
    await waitFor(() => expect(named).toEqual(["m-new"]));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
  });

  it("is never sent when the flow is left while the picture is still being encoded", async () => {
    const encoder = installEncoder({ held: true });
    server.use(myProfileHandler());
    const { unmount } = await renderFlow();
    fireEvent.click(screen.getByTestId("avatarCrop.next"));
    await waitFor(() => expect(encoder.encoding).toHaveBeenCalled());

    unmount();
    encoder.release();
    await settle();
    expect(FakeXhr.made.filter((xhr) => xhr.sends > 0)).toEqual([]);
  });

  it("is aborted on leaving after a press that signed nothing, the key not being here", async () => {
    installEncoder();
    server.use(myProfileHandler());
    const { unmount } = await renderFlow(fakeIdentityStore({ keyOnDevice: false }));
    await next();
    const running = await upload(0);
    sign();
    await screen.findByTestId("avatar-seal-key-absent");

    unmount();
    expect(running.aborted).toBe(true);
  });

  it("avatar_seal_md_69_runs_on_when_restore_the_key_takes_the_reader_off_the_flow", async () => {
    installEncoder();
    server.use(myProfileHandler());
    const { unmount } = await renderFlow(fakeIdentityStore({ keyOnDevice: false }));
    await next();
    const running = await upload(0);
    sign();
    fireEvent.click(await screen.findByTestId("avatar-seal-restore"));

    unmount();
    await settle();
    expect(running.aborted).toBe(false);
  });
});

describe("a pressed change's upload (AvatarSeal.md:73)", () => {
  it("goes on when the seal closes and the flow is gone, and the change is signed", async () => {
    installEncoder();
    const named: unknown[] = [];
    server.use(myProfileHandler(), preparing(named));
    const { unmount, signer } = await renderFlow();
    await next();
    const running = await upload(0);
    sign();
    await waitFor(() => expect(screen.getByTestId("avatar-seal-back")).toHaveTextContent("Close"));
    fireEvent.click(screen.getByTestId("avatar-seal-back"));
    unmount();

    expect(running.aborted).toBe(false);
    running.answer(200, uploaded("m-9"));
    await waitFor(() => expect(named).toEqual(["m-9"]));
    await waitFor(() => expect(signer.signStaged).toHaveBeenCalled());
  });

  it("goes on when the flow is gone in the same moment as the press", async () => {
    installEncoder();
    const named: unknown[] = [];
    server.use(myProfileHandler(), preparing(named));
    const { unmount, signer } = await renderFlow();
    await next();
    const running = await upload(0);
    sign();
    unmount();

    expect(running.aborted).toBe(false);
    running.answer(200, uploaded("m-9"));
    await waitFor(() => expect(named).toEqual(["m-9"]));
    await waitFor(() => expect(signer.signStaged).toHaveBeenCalled());
  });
});

// THE PICTURE IS THE ACCOUNT'S THAT PICKED IT (SignOutConfirm.md:41, :43;
// auth.md "Multi-account device custody"): another account never sends it up
// and never signs it onto its own profile.
describe("the account changes while the picture's flow stands open", () => {
  const becomes = (accountId: string) =>
    tokenStore.save({ accessToken: `access-${accountId}`, refreshToken: `refresh-${accountId}`, accountId });
  const awayAndBack = () => {
    becomes("u2");
    becomes("u1");
  };
  /** The active account's own profile, once `answers.up`. */
  function activeProfile(answers: { up: boolean }) {
    const reads = { count: 0 };
    const text = (value: string | null) => ({ __typename: "ModeratedText", value, status: "NORMAL" });
    const handler = gqlLink.query("MyProfile", () => {
      reads.count += 1;
      if (!answers.up) return HttpResponse.error();
      const id = tokenStore.activeAccountId()!;
      const mine = { displayName: text(id), bio: text(null), websiteUrl: text(null), avatar: null };
      return HttpResponse.json({ data: { me: { __typename: "User", id, handle: id, ...mine } } });
    });
    return { handler, reads };
  }
  const sent = () => FakeXhr.made.filter((xhr) => xhr.sends > 0).length;
  /** The seal's gate reads that the picture did not go up, and nothing can be signed. */
  async function neverSent(named: unknown[], signer: ReturnType<typeof fakeWriteSigner>) {
    await screen.findByTestId("avatar-seal");
    await settle();
    expect(sent()).toBe(0);
    expect(gate()).toHaveAttribute("data-testid-key", "upload-failed");
    expect(screen.getByTestId("avatar-seal-sign")).toBeDisabled();
    sign();
    await settle();
    expect(named).toEqual([]);
    expect(signer.sign).not.toHaveBeenCalled();
  }

  it("a_picture_picked_as_one_account_whose_profile_was_unread_is_never_sent_or_signed_as_another", async () => {
    installEncoder();
    const named: unknown[] = [];
    const answers = { up: false };
    const profile = activeProfile(answers);
    server.use(profile.handler, preparing(named));
    const { signer } = await renderFlow();
    await waitFor(() => expect(profile.reads.count).toBe(1));
    await settle();
    act(() => becomes("u2"));
    answers.up = true;
    fireEvent.click(screen.getByTestId("avatarCrop.next"));
    await neverSent(named, signer);
  });

  const arrive = (path: string) =>
    act(() => {
      place.path = path;
      place.listeners.forEach((listener) => listener());
    });
  /** The tab on the profile, u1's, the app's gate and its one account read in front. */
  function openTab(identity: IdentityStore, read: "read" | "unread" = "unread") {
    const signer = fakeWriteSigner();
    function Tab() {
      const at = usePathname();
      return <AccountFrozenGate>{at === "/profile/picture" && <AvatarFlowScreen store={identity} />}</AccountFrozenGate>;
    }
    arrive("/profile");
    renderWithProviders(
      <>
        {read === "read" && <AccountPreferencesSync />}
        <Tab />
      </>,
      { store: tokenStore, writeSigner: signer },
    );
    return signer;
  }
  /** The badge's pick, made in a file dialog, and the flow it opens. */
  const pickAndArrive = () => {
    holdPicture(new File([new Uint8Array([1, 2, 3])], "face.jpg", { type: "image/jpeg" }));
    arrive("/profile/picture");
  };

  // SignOutConfirm.md:75: the picture is the tab's own account's, whichever was
  // active as its page came to stand, and so is the key asked after.
  it.each([
    ["has_no_key_here", (account: string | null) => account === "u1"],
    ["has_a_key_here_too", () => true],
  ])("a_flow_opened_while_another_account_that_%s_is_active_signs_as_the_tabs_own_once_it_is_back", async (_how, keyOf) => {
    installEncoder();
    const named: unknown[] = [];
    const answers = { up: true };
    const profile = activeProfile(answers);
    const me = accountRead(() => "MEMBER");
    server.use(profile.handler, preparing(named), refreshing().handler, me.handler);
    const signer = openTab(fakeIdentityStore({ keyOf }));
    await settle();
    act(() => becomes("u2"));
    // The dialog stood over the change: an earlier pick is let go by it.
    pickAndArrive();
    await settle();
    expect(profile.reads.count).toBe(0);
    expect(me.asked).toEqual([]);
    act(() => becomes("u1"));
    await waitFor(() => expect(profile.reads.count).toBe(1));
    await next();
    (await upload(0)).answer(200, uploaded("m-9"));
    await waitFor(() => expect(gate()).toBeNull());
    sign();
    await settle();
    expect(screen.queryByTestId("avatar-seal-key-absent")).toBeNull();
    await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
    expect(named).toEqual(["m-9"]);
    const expected = JSON.stringify(vi.mocked(signer.sign).mock.calls[0]![1]);
    expect(expected).toContain('"u1"');
    expect(expected).not.toContain('"u2"');
    expect(new Set(me.asked)).toEqual(new Set(["u1"]));
  });

  // The plain case: what stood in its own turn is never taken down by a switch.
  it("a_flow_that_stood_in_its_own_turn_stands_as_framed_across_a_switch_and_back", async () => {
    installEncoder();
    server.use(activeProfile({ up: true }).handler, refreshing().handler);
    openTab(fakeIdentityStore({ keyOnDevice: true }));
    pickAndArrive();
    await next();
    await upload(0);
    const seal = screen.getByTestId("avatar-seal");
    act(() => becomes("u2"));
    await settle();
    expect(screen.getByTestId("avatar-seal")).toBe(seal);
    act(() => becomes("u1"));
    await settle();
    expect(screen.getByTestId("avatar-seal")).toBe(seal);
    expect(FakeXhr.made).toHaveLength(1);
  });

  // Profile.md:131: the hold looks "never at whether their Registration has
  // landed". An applicant's profile reads PENDING until then, and may say so
  // before the account's own state is read.
  describe("where the profile stands, answered before the account's own state is read", () => {
    const standing = { state: "LANDED", asked: 0 };
    const answersStanding = () => {
      standing.state = "LANDED";
      standing.asked = 0;
      return gqlLink.query("MyProfileStanding", () => {
        standing.asked += 1;
        const landing = { __typename: "Landing", state: standing.state };
        return HttpResponse.json({ data: { me: { __typename: "User", id: tokenStore.activeAccountId(), landing } } });
      });
    };
    const readFor = (account: string, state: string) =>
      waitFor(() => expect(readerState()).toEqual({ settled: true, account, accountState: state }));
    /** u1's crop open over its own account read; another tab goes to u2 and back, u1's state read last. */
    async function awayAndBackReadLate(state: "APPLICANT" | "MEMBER") {
      installEncoder();
      const me = accountRead((account) => (account === "u1" ? state : "MEMBER"));
      server.use(activeProfile({ up: true }).handler, refreshing().handler, me.handler, answersStanding());
      openTab(fakeIdentityStore({ keyOnDevice: true }), "read");
      await readFor("u1", state);
      pickAndArrive();
      await screen.findByTestId("avatarCrop.next");
      await settle();
      expect(standing.asked).toBe(state === "MEMBER" ? 1 : 0);
      expect(screen.queryByTestId("avatarCrop.settling.line")).toBeNull();
      act(() => becomes("u2"));
      await readFor("u2", "MEMBER");
      await settle();
      me.hold();
      standing.state = "PENDING";
      act(() => becomes("u1"));
      await settle();
      await settle();
      act(() => me.answer());
      await readFor("u1", state);
      await settle();
    }

    it("never_holds_an_applicants_crop_once_its_account_is_back", async () => {
      await awayAndBackReadLate("APPLICANT");
      expect(screen.queryByTestId("avatarCrop.settling.line")).toBeNull();
      expect(screen.getByTestId("avatarCrop.next")).toBeEnabled();
    });

    it("never_holds_an_applicants_crop_opened_before_its_account_was_read", async () => {
      installEncoder();
      const me = accountRead(() => "APPLICANT");
      me.hold();
      server.use(activeProfile({ up: true }).handler, me.handler, answersStanding());
      standing.state = "PENDING";
      openTab(fakeIdentityStore({ keyOnDevice: true }), "read");
      pickAndArrive();
      await screen.findByTestId("avatarCrop.next");
      await settle();
      act(() => me.answer());
      await readFor("u1", "APPLICANT");
      await settle();
      expect(screen.queryByTestId("avatarCrop.settling.line")).toBeNull();
      expect(screen.getByTestId("avatarCrop.next")).toBeEnabled();
    });

    it("holds_a_members_crop_whose_change_is_settling_once_its_account_is_back", async () => {
      await awayAndBackReadLate("MEMBER");
      expect(await screen.findByTestId("avatarCrop.settling.line")).toBeInTheDocument();
      expect(screen.getByTestId("avatarCrop.next")).toBeDisabled();
    });
  });

  it("a_switch_while_the_picture_is_encoded_sends_nothing", async () => {
    const encoder = installEncoder({ held: true });
    const named: unknown[] = [];
    server.use(activeProfile({ up: true }).handler, preparing(named));
    const { signer } = await renderFlow();
    fireEvent.click(screen.getByTestId("avatarCrop.next"));
    await waitFor(() => expect(encoder.encoding).toHaveBeenCalled());
    act(() => becomes("u2"));
    encoder.release();
    await neverSent(named, signer);
  });

  it("the_gates_retry_sends_nothing_as_another_account_and_sends_again_for_its_own", async () => {
    installEncoder();
    server.use(activeProfile({ up: true }).handler);
    await renderFlow();
    await next();
    (await upload(0)).fail();
    await waitFor(() => expect(gate()).toHaveAttribute("data-testid-key", "upload-failed"));
    act(() => becomes("u2"));
    fireEvent.click(screen.getByTestId("avatarSeal.gate.retry"));
    await settle();
    expect(sent()).toBe(1);
    expect(gate()).toHaveAttribute("data-testid-key", "upload-failed");
    act(() => becomes("u1"));
    fireEvent.click(screen.getByTestId("avatarSeal.gate.retry"));
    await upload(1);
  });

  it("its_own_account_back_again_sends_and_signs_the_picture", async () => {
    installEncoder();
    const named: unknown[] = [];
    server.use(activeProfile({ up: true }).handler, preparing(named));
    const { signer } = await renderFlow();
    act(awayAndBack);
    await next();
    (await upload(0)).answer(200, uploaded("m-9"));
    sign();
    await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
    expect(named).toEqual(["m-9"]);
  });

  it("its_own_account_back_after_next_was_pressed_as_another_frames_and_signs_it_again", async () => {
    installEncoder();
    const named: unknown[] = [];
    server.use(activeProfile({ up: true }).handler, preparing(named));
    const { signer } = await renderFlow();
    act(() => becomes("u2"));
    await next();
    await waitFor(() => expect(gate()).toHaveAttribute("data-testid-key", "upload-failed"));
    expect(sent()).toBe(0);
    act(() => becomes("u1"));
    fireEvent.click(screen.getByTestId("avatar-seal-back"));
    await next();
    (await upload(0)).answer(200, uploaded("m-9"));
    sign();
    await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
    expect(named).toEqual(["m-9"]);
  });

  // The seal is the change's owner's, whoever was active as it opened.
  it("its_own_account_back_on_the_seal_another_opened_sends_from_the_gate_and_signs", async () => {
    installEncoder();
    const named: unknown[] = [];
    server.use(activeProfile({ up: true }).handler, preparing(named));
    const { signer } = await renderFlow();
    act(() => becomes("u2"));
    await next();
    await waitFor(() => expect(gate()).toHaveAttribute("data-testid-key", "upload-failed"));
    act(() => becomes("u1"));
    fireEvent.click(screen.getByTestId("avatarSeal.gate.retry"));
    (await upload(0)).answer(200, uploaded("m-9"));
    await waitFor(() => expect(gate()).toBeNull());
    sign();
    await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
    expect(named).toEqual(["m-9"]);
  });

  // A REFRESHED SESSION MAY BE ANOTHER ACCOUNT'S: nothing is sent again as it.
  it("an_upload_refused_as_unauthenticated_is_not_sent_again_as_another_account", async () => {
    installEncoder();
    const refresh = refreshing();
    server.use(activeProfile({ up: true }).handler, refresh.handler);
    await renderFlow();
    await next();
    const running = await upload(0);
    act(() => becomes("u2"));
    running.answer(200, UPLOAD_UNAUTHENTICATED);
    await waitFor(() => expect(refresh.calls.count).toBe(1));
    await settle();
    expect(sent()).toBe(1);
    expect(gate()).toHaveAttribute("data-testid-key", "upload-failed");
  });

  it("a_prepare_refused_as_unauthenticated_is_not_sent_again_as_another_account", async () => {
    installEncoder();
    const refresh = refreshing();
    const prepare = preparingUnauthenticated(() => becomes("u2"));
    server.use(activeProfile({ up: true }).handler, refresh.handler, prepare.handler);
    const { signer } = await renderFlow();
    await next();
    (await upload(0)).answer(200, uploaded("m-9"));
    sign();
    await waitFor(() => expect(refresh.calls.count).toBe(1));
    expect(await screen.findByTestId("avatar-seal-retry")).toBeInTheDocument();
    expect(prepare.calls.count).toBe(1);
    expect(signer.sign).not.toHaveBeenCalled();
  });

  // NOTHING ASKED WHILE ANOTHER ACCOUNT WAS ACTIVE IS USED once the opener is back.
  it("an_upload_answered_over_an_away_and_back_is_not_up_and_its_retry_sends_the_picture_again", async () => {
    installEncoder();
    const named: unknown[] = [];
    server.use(activeProfile({ up: true }).handler, preparing(named));
    const { signer } = await renderFlow();
    await next();
    const over = await upload(0);
    act(awayAndBack);
    over.answer(200, uploaded("m-over"));
    await waitFor(() => expect(gate()).toHaveAttribute("data-testid-key", "upload-failed"));
    fireEvent.click(screen.getByTestId("avatarSeal.gate.retry"));
    (await upload(1)).answer(200, uploaded("m-9"));
    sign();
    await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
    expect(named).toEqual(["m-9"]);
  });

  // The change is closed on while it signs and does not go through: its row
  // names the person as that second read had them.
  it("a_profile_read_answered_over_an_away_and_back_is_read_again_before_the_press", async () => {
    installEncoder();
    const reads: string[] = [];
    const text = (value: string | null) => ({ __typename: "ModeratedText", value, status: "NORMAL" });
    server.use(
      preparing([]),
      gqlLink.query("MyProfile", () => {
        const id = reads.length === 0 ? "u2" : "u1";
        reads.push(id);
        if (id === "u2") awayAndBack();
        const mine = { displayName: text(`Name of ${id}`), bio: text(null), websiteUrl: text(null), avatar: null };
        return HttpResponse.json({ data: { me: { __typename: "User", id, handle: id, ...mine } } });
      }),
    );
    const { signer } = await renderFlow();
    await waitFor(() => expect(reads).toEqual(["u2", "u1"]));
    await settle();
    await next();
    (await upload(0)).answer(200, uploaded("m-9"));
    let answer: () => void = () => {};
    vi.mocked(signer.sign).mockImplementation(async (writes) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return writes.map(({ id }) => ({ kind: "failed" as const, id, cause: new Error("no answer") }));
    });
    sign();
    await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId("avatar-seal-back"));
    answer();
    await waitFor(async () => expect(await listDidntSignRows("u1")).toHaveLength(1));
    const [row] = await listDidntSignRows("u1");
    expect(row).toMatchObject({ name: "Name of u1", mark: { kind: "person", handle: "u1" } });
    expect(reads).toEqual(["u2", "u1"]);
    const expected = JSON.stringify(vi.mocked(signer.sign).mock.calls[0]![1]);
    expect(expected).toContain('"u1"');
    expect(expected).not.toContain('"u2"');
  });

  it.each([
    ["to another account", () => becomes("u2")],
    ["away and back", awayAndBack],
  ])("a_switch_%s_while_the_press_reads_the_key_signs_nothing_and_leaves_the_upload_the_screens", async (_way, moves) => {
    installEncoder();
    const named: unknown[] = [];
    server.use(activeProfile({ up: true }).handler, preparing(named));
    const store = fakeIdentityStore({ keyOnDevice: true });
    const { unmount, signer } = await renderFlow(store);
    await next();
    const running = await upload(0);
    const key = holdKeyRead(store);
    sign();
    await waitFor(() => expect(key.asked()).toBe(1));
    act(moves);
    await act(() => key.answer());
    expect(await screen.findByTestId("avatar-seal-retry")).toBeInTheDocument();
    unmount();
    expect(running.aborted).toBe(true);
    expect(named).toEqual([]);
    expect(signer.sign).not.toHaveBeenCalled();
  });

  it("a_press_refused_after_the_flow_is_gone_aborts_the_upload_it_held", async () => {
    installEncoder();
    server.use(activeProfile({ up: true }).handler);
    const store = fakeIdentityStore({ keyOnDevice: true });
    const { unmount, signer } = await renderFlow(store);
    await next();
    const running = await upload(0);
    const key = holdKeyRead(store);
    sign();
    unmount();
    expect(running.aborted).toBe(false);
    awayAndBack();
    await act(() => key.answer());
    await settle();
    expect(running.aborted).toBe(true);
    expect(signer.sign).not.toHaveBeenCalled();
  });
});
