// THE BROWSER'S BACK LETS A WAITING PRESS GO (ComposeSealUploading.md, jakob
// 2026-12-30, answer 9): the uploads go on, nothing is said, and nothing is
// signed until Sign and publish is pressed again. And what a press ordered goes
// out whole or not at all: a file that joins under it is signed with the rest
// only where the press was held for uploads.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ComposeDraftStore } from "@/lib/compose/draft-store";
import { createSealedDraftStore } from "@/lib/compose/sealed-draft";
import type { WizardState } from "@/lib/compose/wizard";
import { createTokenStore } from "@/lib/session/token-store";
import type { WriteResult } from "@/lib/signing/write-signer";
import { accountRead } from "@/test/account-read";
import { switchInAnotherTab } from "@/test/another-tab";
import { byAnyTestId, byNode } from "@/test/data-node";
import { fakeIdentityStore, holdKeyRead } from "@/test/identity";
import { echoedMedia } from "@/test/media-echo";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { ComposeWizard } from "./wizard-view";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

// jsdom encodes no picture, decodes no clip and runs no remux.
vi.mock("@/lib/media/encode-image", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/media/encode-image")>()),
  encodeForUpload: async (file: Blob) => ({ blob: file, width: 1080, height: 1350 }),
}));
vi.mock("@/lib/api/media-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/media-api")>()),
  uploadDigestOf: async () => "ee".repeat(32),
}));
vi.mock("@/lib/ui2/media/video", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ui2/media/video")>()),
  probeVideo: async () => ({ durationMs: 42_000, width: 1920, height: 1080 }),
  captureFrames: async () => [],
  captureFrameZero: async () => null,
}));
vi.mock("@/lib/media/strip-video", () => ({
  stripVideoMetadata: async () => ({ blob: new Blob([new Uint8Array(8)], { type: "video/mp4" }), tookMs: 3 }),
}));
vi.mock("@/lib/media/compress-video", () => ({
  compressVideo: async (blob: Blob) => ({ blob, path: "unsupported", tookMs: 0, videoCodec: null }),
  clipOutlook: async () => "as-picked",
}));

const A = "acct-a";
const B = "acct-b";
const POST = "/posts/post-1?published=1";
const NEXT = byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next");
const TITLE = byNode("composeDetails.title.input");
const RESTING = "Sign and publish";
const SIGNING = "Signing and publishing…";

const server = startMswServer(
  gqlLink.mutation("RefreshSession", ({ variables }) => {
    const id = String((variables.input as { refreshToken: string }).refreshToken).replace(/^refresh-/, "");
    return HttpResponse.json({
      data: {
        refreshSession: {
          __typename: "AuthPayload",
          auth: {
            __typename: "AuthSession",
            accessToken: `fresh-${id}`,
            refreshToken: `refresh-${id}`,
            user: { __typename: "User", id },
          },
          userErrors: [],
        },
      },
    });
  }),
);

const settle = (ms = 80) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

/** Something the test lets through when it says so. */
function gate() {
  let open: () => void = () => {};
  const passed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { passed, open: () => act(async () => open()) };
}

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  push.mockClear();
  Object.defineProperty(URL, "createObjectURL", { value: () => "blob:preview", configurable: true });
  Object.defineProperty(URL, "revokeObjectURL", { value: () => {}, configurable: true });
  // Every stage rides a history entry, and jsdom's history outlives a test.
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.history.replaceState(null, "");
});

afterEach(() => {
  vi.restoreAllMocks();
});

function inMemoryDrafts(): ComposeDraftStore {
  let kept: WizardState | null = null;
  return {
    save: async (state) => {
      kept = state;
    },
    load: async () => kept,
    clear: async () => {
      kept = null;
    },
    abandonPendingSaves: () => undefined,
  };
}

type How = {
  /** The key's read stays out until `keyAnswers`. */
  keyOut?: boolean;
  /** The uploads that get no answer, by the order they were sent in. */
  fails?: (nth: number) => boolean;
  /** Stands between a prepare being asked and its answer; false is no answer. */
  prepare?: () => Promise<boolean>;
};

/** A's composer. Every upload waits for its own answer, the first one sent being `m1`. */
function open({ keyOut = false, fails = () => false, prepare = () => Promise.resolve(true) }: How = {}) {
  const identity = fakeIdentityStore({ keyOnDevice: true });
  const key = keyOut ? holdKeyRead(identity) : null;
  const account = accountRead(() => "MEMBER");
  const sent: (() => Promise<void>)[] = [];
  const asked = vi.fn();
  server.use(
    account.handler,
    gqlLink.mutation("UploadMedia", async () => {
      const own = gate();
      sent.push(own.open);
      const nth = sent.length;
      await own.passed;
      if (fails(nth)) return HttpResponse.error();
      return HttpResponse.json({
        data: { uploadMedia: { __typename: "UploadMediaPayload", media: echoedMedia(`m${nth}`), userErrors: [] } },
      });
    }),
    gqlLink.mutation("PreparePost", async ({ variables }) => {
      asked(variables.input);
      if (!(await prepare())) return HttpResponse.error();
      return HttpResponse.json({
        data: {
          preparePost: {
            __typename: "PrepareContentPayload",
            node: "post-1",
            writes: [
              { __typename: "PreparedWrite", id: "w1", family: "PUBLISH", canonicalProposal: "AA==", gcAfterEpochs: 3 },
            ],
            userErrors: [],
          },
        },
      });
    }),
  );
  const sign = vi.fn(async (): Promise<WriteResult[]> => [{ kind: "done", id: "w1", state: "LANDED" }]);
  const store = createTokenStore();
  store.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  renderWithProviders(
    <ComposeWizard
      store={identity}
      drafts={inMemoryDrafts()}
      seals={createSealedDraftStore({ activeAccountId: () => store.activeAccountId() })}
    />,
    { store, writeSigner: fakeWriteSigner({ sign }) },
  );
  return {
    sent,
    asked,
    sign,
    /** Waits for the upload to be sent, then answers it. */
    async answer(nth: number) {
      await waitFor(() => expect(sent.length).toBeGreaterThanOrEqual(nth));
      await sent[nth - 1]!();
      await settle();
    },
    async keyAnswers() {
      await act(async () => key?.answer());
      await settle();
    },
  };
}

const tap = (id: Parameters<typeof screen.getByTestId>[0]) => fireEvent.click(screen.getByTestId(id));

const aPicture = () => new File([new Uint8Array([1, 2, 3])], "a.jpg", { type: "image/jpeg" });

/** A picture whose bytes are read only once `reading` lets them. */
function aSlowPicture(reading: { passed: Promise<void> }) {
  const file = aPicture();
  Object.defineProperty(file, "arrayBuffer", {
    value: async () => (await reading.passed, new Uint8Array([1, 2, 3]).buffer),
  });
  return file;
}

/** A real MP4 header, so the container sniff passes for the right reason. */
function aClip() {
  const bytes = new Uint8Array(32);
  bytes[3] = 16;
  bytes.set(new TextEncoder().encode("ftypisom"), 4);
  return new File([bytes], "clip.mp4", { type: "video/mp4" });
}

async function give(input: string, file: File) {
  const field = await screen.findByTestId(input);
  Object.defineProperty(field, "files", { value: [file], configurable: true });
  fireEvent.change(field);
  await settle(20);
}
const pick = (file: File) => give("wizard-file-input", file);

async function fromDetailsToTheSeal() {
  await screen.findByTestId(TITLE);
  tap(NEXT);
  await screen.findByTestId("wizard-seal-acts");
  await settle(20);
}

/** From the pick, through the crop, to the seal. */
async function picturesToTheSeal() {
  tap(NEXT);
  await waitFor(() => expect(screen.queryByTestId("wizard-file-input")).toBeNull());
  tap(NEXT);
  await fromDetailsToTheSeal();
}

async function wordsToTheSeal() {
  fireEvent.click(await screen.findByTestId("wizard-to-words"));
  fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "Low tide." } });
  tap(NEXT);
  await fromDetailsToTheSeal();
}

/** The browser's own Back, off the seal onto the details. */
async function browserBack() {
  act(() => window.history.back());
  await screen.findByTestId(TITLE);
}

const commit = () => screen.getByTestId("wizard-sign");
const theCountEnds = () => waitFor(() => expect(screen.queryByTestId("wizard-seal-blocked")).toBeNull());

/** What the post is prepared with, by media id, in order. */
const carrying = (...ids: string[]) =>
  expect.objectContaining({ attachments: ids.map((mediaId) => expect.objectContaining({ mediaId })) });

const published = () => waitFor(() => expect(push).toHaveBeenCalledWith(POST));

/** The seal at rest after a press that went: it does not read as signing, and no line is said. */
async function rests() {
  await settle(250);
  expect(commit()).toHaveTextContent(RESTING);
  expect(screen.queryByTestId("wizard-transport-error")).toBeNull();
}

/** A post of one picture on its way, the seal open. */
async function aPictureOnItsWay(how: How = {}) {
  const post = open(how);
  await pick(aPicture());
  await picturesToTheSeal();
  expect(screen.getByTestId("wizard-seal-blocked")).toHaveTextContent(/^Uploading 0 of 1/);
  return post;
}

/**
 * Keeps the composer's own releases back until `fire`, which runs them though
 * they were cleared meanwhile: a timer already due as something else arrives.
 */
function holdReleases() {
  const due: (() => void)[] = [];
  const real = globalThis.setTimeout;
  const holding = (run: () => void, ms?: number) => {
    if (ms !== 0 || new Error().stack?.includes("wizard-view.tsx") !== true) return real(run, ms);
    due.push(run);
    return real(() => {}, 0);
  };
  vi.spyOn(globalThis, "setTimeout").mockImplementation(holding as unknown as typeof setTimeout);
  return {
    due,
    fire: () =>
      act(async () => {
        for (const run of due.splice(0)) run();
      }),
  };
}

describe("the browser's Back while a press waits", () => {
  it("held for the uploads: the picture still lands, nothing is signed, and the next press signs once", async () => {
    const { sent, answer, asked, sign } = await aPictureOnItsWay();
    tap("wizard-sign");
    await browserBack();
    await answer(1);
    await settle(400);
    expect(asked).not.toHaveBeenCalled();
    await fromDetailsToTheSeal();
    await theCountEnds();
    await rests();
    tap("wizard-sign");
    await published();
    expect(asked).toHaveBeenCalledExactlyOnceWith(carrying("m1"));
    expect(sign).toHaveBeenCalledOnce();
    expect(sent).toHaveLength(1);
  });

  it("waiting for the key's read: nothing is signed as the key answers, and the next press signs once", async () => {
    const { asked, keyAnswers } = open({ keyOut: true });
    await wordsToTheSeal();
    tap("wizard-sign");
    await browserBack();
    await keyAnswers();
    await settle(400);
    expect(asked).not.toHaveBeenCalled();
    await fromDetailsToTheSeal();
    await rests();
    tap("wizard-sign");
    await published();
    expect(asked).toHaveBeenCalledOnce();
  });

  it.each(["before", "after"])(
    "waiting for the one and then for the other, the Back %s the picture lands: a title typed since is not signed",
    async (when) => {
      const { answer, asked, keyAnswers } = await aPictureOnItsWay({ keyOut: true });
      tap("wizard-sign");
      if (when === "after") await answer(1);
      await browserBack();
      fireEvent.change(screen.getByTestId(TITLE), { target: { value: "Another title" } });
      if (when === "before") await answer(1);
      await keyAnswers();
      await settle(400);
      expect(asked).not.toHaveBeenCalled();
    },
  );

  it("the browser's Forward onto the seal does not bring the press back", async () => {
    const { answer, asked } = await aPictureOnItsWay();
    tap("wizard-sign");
    await browserBack();
    act(() => window.history.forward());
    await screen.findByTestId("wizard-sign");
    await rests();
    await answer(1);
    await settle(400);
    expect(asked).not.toHaveBeenCalled();
    tap("wizard-sign");
    await published();
    expect(asked).toHaveBeenCalledOnce();
  });

  it.each([
    ["the last upload's landing", false],
    ["the key's answer", true],
  ])("a release already due as it arrives signs nothing: %s", async (_, keyOut) => {
    const post = keyOut ? open({ keyOut }) : await aPictureOnItsWay();
    if (keyOut) await wordsToTheSeal();
    tap("wizard-sign");
    const releases = holdReleases();
    await (keyOut ? post.keyAnswers() : post.answer(1));
    await waitFor(() => expect(releases.due).toHaveLength(1));
    await browserBack();
    await releases.fire();
    vi.restoreAllMocks();
    await settle(400);
    expect(post.asked).not.toHaveBeenCalled();
  });

  // Controls: the same before and after.

  it.each(["header-back", "wizard-back"])(
    "control: the seal's own way back refuses under a waiting press, which signs once as the picture lands: %s",
    async (wayBack) => {
      const { answer, asked, sign } = await aPictureOnItsWay();
      tap("wizard-sign");
      tap(wayBack);
      await settle(300);
      expect(commit()).toHaveTextContent(SIGNING);
      await answer(1);
      await published();
      expect(asked).toHaveBeenCalledExactlyOnceWith(carrying("m1"));
      expect(sign).toHaveBeenCalledOnce();
    },
  );

  it("control: the X leaves for the feed at once under a waiting press, and asks nothing", async () => {
    const { answer } = await aPictureOnItsWay();
    tap("wizard-sign");
    fireEvent.click(screen.getByLabelText(/^Leave/));
    expect(push.mock.calls).toEqual([["/feed"]]);
    expect(document.querySelector("dialog[open]")).toBeNull();
    await answer(1);
  });

  it("control: a request already out is not touched: the post is signed once, as it was sent", async () => {
    const out = gate();
    const { asked, sign } = open({ prepare: async () => (await out.passed, true) });
    await wordsToTheSeal();
    await settle();
    tap("wizard-sign");
    await waitFor(() => expect(asked).toHaveBeenCalledOnce());
    await browserBack();
    await out.open();
    await published();
    expect(asked).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ content: "Low tide." }));
    expect(sign).toHaveBeenCalledOnce();
  });

  it("control: with the picture landed and the key known, one press signs once", async () => {
    const { sent, answer, asked, sign } = await aPictureOnItsWay();
    await answer(1);
    await theCountEnds();
    tap("wizard-sign");
    await published();
    expect(asked).toHaveBeenCalledExactlyOnceWith(carrying("m1"));
    expect(sign).toHaveBeenCalledOnce();
    expect(sent).toHaveLength(1);
  });
});

/** Two pictures picked, the second still being checked, the seal open. */
async function theSecondStillChecked(how: How = {}) {
  const reading = gate();
  const post = open(how);
  await pick(aPicture());
  await pick(aSlowPicture(reading));
  await picturesToTheSeal();
  return {
    ...post,
    joins: async () => {
      await reading.open();
      await settle();
    },
  };
}

// A FILE PICKED BEFORE THE PRESS WHOSE CHECK ENDS AFTER IT. The seal read that
// uploads were running only where the press was held for them: there the file is
// part of what was confirmed. Any other press goes, and nothing is said.
describe("a file that joins under a waiting press", () => {
  it("control: held for the uploads, it is signed with the rest, once", async () => {
    const { answer, asked, sign, joins } = await theSecondStillChecked();
    tap("wizard-sign");
    await joins();
    await answer(1);
    await settle(250);
    expect(asked).not.toHaveBeenCalled();
    await answer(2);
    await published();
    expect(asked).toHaveBeenCalledExactlyOnceWith(carrying("m1", "m2"));
    expect(sign).toHaveBeenCalledOnce();
  });

  it("waiting for the key's read alone, nothing is signed, and the next press signs both", async () => {
    const { answer, asked, joins, keyAnswers } = await theSecondStillChecked({ keyOut: true });
    await answer(1);
    await theCountEnds();
    tap("wizard-sign");
    await joins();
    await keyAnswers();
    await settle(300);
    expect(asked).not.toHaveBeenCalled();
    await rests();
    await answer(2);
    await settle(300);
    expect(asked).not.toHaveBeenCalled();
    tap("wizard-sign");
    await published();
    expect(asked).toHaveBeenCalledExactlyOnceWith(carrying("m1", "m2"));
  });

  it("held for the uploads and by then waiting for the key's read, nothing is signed", async () => {
    const { answer, asked, joins, keyAnswers } = await theSecondStillChecked({ keyOut: true });
    tap("wizard-sign");
    await answer(1);
    await joins();
    await answer(2);
    await keyAnswers();
    await settle(300);
    expect(asked).not.toHaveBeenCalled();
    await rests();
  });

  it("a release already due as it joins signs nothing", async () => {
    const { answer, asked, joins } = await theSecondStillChecked();
    tap("wizard-sign");
    const releases = holdReleases();
    await answer(1);
    await waitFor(() => expect(releases.due).toHaveLength(1));
    await joins();
    await releases.fire();
    vi.restoreAllMocks();
    await answer(2);
    await settle(300);
    expect(asked).not.toHaveBeenCalled();
    await rests();
  });

  it("so on a post of words, whose seal then counts the picture: nothing is signed", async () => {
    const reading = gate();
    const { answer, asked, keyAnswers } = open({ keyOut: true });
    await pick(aSlowPicture(reading));
    await wordsToTheSeal();
    tap("wizard-sign");
    await reading.open();
    await settle();
    await keyAnswers();
    await answer(1);
    await settle(300);
    expect(asked).not.toHaveBeenCalled();
    await rests();
  });
});

// RETRY IS A PRESS TOO, and a picture may have joined while its line stood.
describe("the seal's Retry", () => {
  /** The first prepare got no answer, and Retry stands. */
  async function toTheRetry() {
    let prepares = 0;
    const post = await theSecondStillChecked({
      prepare: async () => {
        prepares += 1;
        return prepares > 1;
      },
    });
    await post.answer(1);
    await theCountEnds();
    tap("wizard-sign");
    await screen.findByTestId("wizard-retry");
    expect(post.asked).toHaveBeenCalledExactlyOnceWith(carrying("m1"));
    return post;
  }

  it("pressed while a picture goes up, it waits as the first press does, and signs once with both", async () => {
    const { answer, asked, sign, joins } = await toTheRetry();
    await joins();
    tap("wizard-retry");
    expect(screen.getByTestId("wizard-seal-blocked")).toHaveTextContent(/^Uploading 1 of 2/);
    await settle(300);
    expect(asked).toHaveBeenCalledOnce();
    expect(commit()).toHaveTextContent(SIGNING);
    await answer(2);
    await published();
    expect(asked).toHaveBeenCalledTimes(2);
    expect(asked).toHaveBeenLastCalledWith(carrying("m1", "m2"));
    expect(sign).toHaveBeenCalledOnce();
  });

  it("the browser's Back lets it go like any other press", async () => {
    const { answer, asked, sign, joins } = await toTheRetry();
    await joins();
    tap("wizard-retry");
    await browserBack();
    await answer(2);
    await settle(400);
    expect(asked).toHaveBeenCalledOnce();
    expect(sign).not.toHaveBeenCalled();
    await fromDetailsToTheSeal();
    await rests();
  });

  it("control: with nothing pending it sends at once what the first press sent, and signs once", async () => {
    const { asked, sign } = await toTheRetry();
    tap("wizard-retry");
    await published();
    expect(asked).toHaveBeenCalledTimes(2);
    expect(asked.mock.calls[1]).toEqual(asked.mock.calls[0]);
    expect(sign).toHaveBeenCalledOnce();
  });
});

// THE KEY'S WAIT GOES ON THROUGH THE SAME CHECK AS THE PRESS. A clip goes up
// again where its cover's bytes were still being read as the press was made.
describe("the key answers while uploads run", () => {
  /** A clip landed as `m1`, its cover still being read; pressed, and then the read ended. */
  async function theCoverReadUnderThePress(how: How = {}) {
    const reading = gate();
    const post = open({ keyOut: true, ...how });
    await pick(aClip());
    tap(NEXT);
    await give("wizard-cover-file-input", aSlowPicture(reading));
    tap(NEXT);
    await post.answer(1);
    await fromDetailsToTheSeal();
    await theCountEnds();
    tap("wizard-sign");
    await reading.open();
    await waitFor(() => expect(post.sent).toHaveLength(2));
    return post;
  }

  it("the press waits for them, and signs once with all of them", async () => {
    const { sent, answer, asked, sign, keyAnswers } = await theCoverReadUnderThePress();
    await keyAnswers();
    await settle(300);
    expect(asked).not.toHaveBeenCalled();
    expect(commit()).toHaveTextContent(SIGNING);
    await answer(2);
    await answer(3);
    await published();
    expect(asked).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ attachments: [expect.objectContaining({ mediaId: "m3", coverMediaId: "m2" })] }),
    );
    expect(sign).toHaveBeenCalledOnce();
    expect(sent).toHaveLength(3);
  });

  it("one that fails lets the press go, and nothing is signed as the key answers", async () => {
    const { answer, asked, keyAnswers } = await theCoverReadUnderThePress({ fails: (nth) => nth === 2 });
    await answer(2);
    await keyAnswers();
    await settle(300);
    expect(asked).not.toHaveBeenCalled();
    expect(commit()).toHaveTextContent(RESTING);
    expect(commit()).toBeDisabled();
  });
});

describe("a press that waits for the uploads and then for the key", () => {
  it("signs nothing before the key answers, and then once", async () => {
    const { sent, answer, asked, sign, keyAnswers } = await aPictureOnItsWay({ keyOut: true });
    tap("wizard-sign");
    await answer(1);
    await theCountEnds();
    await settle(300);
    expect(asked).not.toHaveBeenCalled();
    expect(commit()).toHaveTextContent(SIGNING);
    await keyAnswers();
    await published();
    expect(asked).toHaveBeenCalledExactlyOnceWith(carrying("m1"));
    expect(sign).toHaveBeenCalledOnce();
    expect(sent).toHaveLength(1);
  });
});

// A COVER IS ITS CLIP'S. The picture picked for it can be read out after the
// clip has left the draft; kept, it would be an upload that nothing ever sends,
// and a press would wait for it for ever.
describe("a cover picture whose read ends late", () => {
  /** A clip picked, and a picture for its cover that is still being read. */
  async function aCoverBeingRead(how: How = {}) {
    const reading = gate();
    const post = open(how);
    await pick(aClip());
    tap(NEXT);
    await give("wizard-cover-file-input", aSlowPicture(reading));
    return {
      ...post,
      readEnds: async () => {
        await reading.open();
        await settle();
      },
    };
  }

  /** Back to the pick, and the clip given up for a post of words. */
  async function theClipGivenUp() {
    fireEvent.click(screen.getByLabelText("Back a step"));
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.click(await screen.findByTestId("wizard-body-discard-it"));
    await screen.findByTestId("wizard-words");
    await settle(50);
  }

  async function writtenToTheSeal() {
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "Low tide." } });
    tap(NEXT);
    await fromDetailsToTheSeal();
  }

  /** What went out last: the words alone. */
  function wordsAlone(asked: ReturnType<typeof vi.fn>) {
    const input = asked.mock.lastCall?.[0] as { content: unknown; attachments?: unknown };
    expect(input.content).toBe("Low tide.");
    expect(input.attachments ?? null).toBeNull();
  }

  it("its clip gone, under a press that waits for the key: the words are signed once as the key answers", async () => {
    const { sent, asked, sign, keyAnswers, readEnds } = await aCoverBeingRead({ keyOut: true });
    await theClipGivenUp();
    await writtenToTheSeal();
    tap("wizard-sign");
    await readEnds();
    await keyAnswers();
    await published();
    expect(asked).toHaveBeenCalledOnce();
    wordsAlone(asked);
    expect(sign).toHaveBeenCalledOnce();
    expect(sent).toHaveLength(0);
  });

  it("its clip gone, while Retry stands: Retry signs the words once", async () => {
    let prepares = 0;
    const { sent, asked, sign, readEnds } = await aCoverBeingRead({
      prepare: async () => {
        prepares += 1;
        return prepares > 1;
      },
    });
    await theClipGivenUp();
    await writtenToTheSeal();
    tap("wizard-sign");
    await screen.findByTestId("wizard-retry");
    await readEnds();
    tap("wizard-retry");
    await published();
    expect(asked).toHaveBeenCalledTimes(2);
    wordsAlone(asked);
    expect(sign).toHaveBeenCalledOnce();
    expect(sent).toHaveLength(0);
  });

  it("another clip in its clip's place: it does not become that one's cover", async () => {
    const { sent, answer, readEnds } = await aCoverBeingRead();
    await theClipGivenUp();
    tap("wizard-to-media");
    await pick(aClip());
    tap(NEXT);
    await screen.findByTestId("wizard-cover-file-input");
    await readEnds();
    tap(NEXT);
    await answer(1);
    await settle(200);
    expect(sent).toHaveLength(1);
    await fromDetailsToTheSeal();
    await theCountEnds();
  });

  it("control: its clip still there, it is chosen, and the clip goes up again with it", async () => {
    const { sent, answer, asked, sign, readEnds } = await aCoverBeingRead();
    tap(NEXT);
    await answer(1);
    expect(sent).toHaveLength(1);
    await readEnds();
    await answer(2);
    await answer(3);
    await fromDetailsToTheSeal();
    await theCountEnds();
    tap("wizard-sign");
    await published();
    expect(asked).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ attachments: [expect.objectContaining({ mediaId: "m3", coverMediaId: "m2" })] }),
    );
    expect(sign).toHaveBeenCalledOnce();
    expect(sent).toHaveLength(3);
  });
});

// Controls: an account that changes under a waiting press is met as before.
describe("the account changes while a press waits for the key's read", () => {
  it("control: another account active as the key answers: nothing is sent, and the no-answer line stands", async () => {
    const { asked, sign, keyAnswers } = open({ keyOut: true });
    await wordsToTheSeal();
    tap("wizard-sign");
    switchInAnotherTab(B);
    await keyAnswers();
    expect(await screen.findByTestId("wizard-retry")).toBeInTheDocument();
    await settle(300);
    expect(asked).not.toHaveBeenCalled();
    expect(sign).not.toHaveBeenCalled();
  });

  it("control: away and back before the key answers: the post is signed once", async () => {
    const { asked, sign, keyAnswers } = open({ keyOut: true });
    await wordsToTheSeal();
    tap("wizard-sign");
    switchInAnotherTab(B);
    switchInAnotherTab(A);
    await keyAnswers();
    await published();
    expect(asked).toHaveBeenCalledOnce();
    expect(sign).toHaveBeenCalledOnce();
  });
});
