// The wizard as a reader drives it. `wizard.test.ts` proves the rules; this
// proves the screens obey them — and it leans on the branches that are easy to
// get wrong in a five-screen flow: the XOR, an upload that fails and is retried,
// a batch that expires, a browser with no key, and the draft that outlives all
// of it.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { markedDepth } from "@/lib/compose/stage-history";
import { expiredCardsOf } from "@/lib/didnt-sign/expired-cards";
import { watchFreeze } from "@/lib/session/account-freeze";
import { createTokenStore } from "@/lib/session/token-store";
import { backFor } from "@/lib/ui/back-origin";
import { NO_ANSWER_LINE } from "@/lib/ui/error-messages";
import { fakeIdentityStore } from "@/test/identity";
import { meAttachedElsewhere } from "@/test/invites";
import { echoedMedia } from "@/test/media-echo";
import type { WriteResult } from "@/lib/signing/write-signer";
import { fakeWriteSigner } from "@/test/registration";
import { citable, graphIdsWithout } from "@/test/staged-edits";
import { settleFetches } from "@/test/fetch";
import { backupAnswers, forgetTheLostLock, KEY_GONE_LAW, loseTheLock, NO_BACKUP_LAW } from "@/test/key-gone";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { DEFAULT_P_DIRECTED, emptyWizard, type WizardState } from "@/lib/compose/wizard";
import { createComposeDraftStore, type ComposeDraftStore } from "@/lib/compose/draft-store";
import { createSealedDraftStore, type SealedDraftStore } from "@/lib/compose/sealed-draft";
import { KNOB_TRAVEL_INSET_PX, valenceTravelHalfExtent } from "@/lib/stance/pad-geometry";
import { IDBFactory } from "fake-indexeddb";
import { ComposeWizard } from "./wizard-view";
import { byAnyTestId, byNode } from "@/test/data-node";

const push = vi.fn();
const replace = vi.fn();
let searchParams = new URLSearchParams();
const here = () => window.location.pathname + window.location.search;
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => searchParams,
}));

const server = startMswServer();

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return store;
}

/** An in-memory draft store, so the flow's persistence is observable. */
function fakeDrafts(initial: WizardState | null = null): ComposeDraftStore & {
  held: () => WizardState | null;
} {
  let held = initial;
  return {
    save: async (state) => {
      held = state;
    },
    load: async () => held,
    clear: async () => {
      held = null;
    },
    abandonPendingSaves: () => undefined,
    held: () => held,
  };
}

/** jsdom has no canvas and no WebP encoder, so the encode is stubbed whole. */
function installEncoder() {
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 1200, height: 1500, close: () => {} })),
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
      return new Blob([new Uint8Array(8) as BlobPart], { type });
    }
  }
  vi.stubGlobal("OffscreenCanvas", Canvas);
  // jsdom defines no object-URL statics. They are added to the REAL `URL` —
  // replacing the global outright would take the constructor with it, and
  // everything that builds a request from a string needs that constructor.
  Object.defineProperty(URL, "createObjectURL", {
    value: () => "blob:preview",
    configurable: true,
  });
  Object.defineProperty(URL, "revokeObjectURL", { value: () => {}, configurable: true });
}

const preparePost = (node = "post-1") =>
  gqlLink.mutation("PreparePost", () =>
    HttpResponse.json({
      data: {
        preparePost: {
          __typename: "PrepareContentPayload",
          node,
          writes: [
            {
              __typename: "PreparedWrite",
              id: "w1",
              family: "PUBLISH",
              canonicalProposal: "AA==",
              gcAfterEpochs: 3,
            },
          ],
          userErrors: [],
        },
      },
    }),
  );

const uploadOk = (ids: string[]) => {
  let next = 0;
  return gqlLink.mutation("UploadMedia", () =>
    HttpResponse.json({
      data: {
        uploadMedia: {
          __typename: "UploadMediaPayload",
          media: echoedMedia(ids[Math.min(next++, ids.length - 1)]!),
          userErrors: [],
        },
      },
    }),
  );
};

// The device's upload digest, pinned so the server above can echo it
// (test/media-echo.ts).
vi.mock("@/lib/api/media-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/media-api")>()),
  uploadDigestOf: async () => "ee".repeat(32),
}));

async function pick(names: string[]) {
  // The screen is behind the draft lookup, so the picker exists only once that
  // has answered.
  const input = await screen.findByTestId("wizard-file-input");
  const files = names.map(
    (name) => new File([new Uint8Array([1, 2, 3]) as BlobPart], name, { type: "image/jpeg" }),
  );
  // `files` is read-only on the element, so the picked set is installed the way
  // a real change event carries it.
  Object.defineProperty(input, "files", { value: files, configurable: true });
  fireEvent.change(input);
  // The screening reads each file's bytes — the container sniff, the animated
  // GIF check — before anything joins the draft, so the pick lands a microtask
  // after the change event rather than during it.
  await act(async () => {});
}

function render(drafts = fakeDrafts(), keyed = true) {
  return renderWithProviders(
    <ComposeWizard
      store={fakeIdentityStore({ keyOnDevice: keyed })}
      drafts={drafts}
      // A store of its own per render, over a fresh database (`beforeEach`),
      // so no copy one test seals is settled by the next.
      seals={createSealedDraftStore({ activeAccountId: () => "acct-1" })}
    />,
    { store: signedInStore(), writeSigner: fakeWriteSigner() },
  );
}

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  installEncoder();
  searchParams = new URLSearchParams();
  push.mockClear();
  replace.mockClear();
  // Every stage rides a history entry, and jsdom's history outlives a test:
  // the last test's traversals are let finish, and its marks are cleared, so
  // this one opens on a plain entry the way a real visit does.
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.history.replaceState(null, "");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the compose wizard", () => {
  it("publishes a words post without ever showing a crop screen", async () => {
    let variables: {
      input: { content: string | null; attachments: unknown; pDirected: unknown };
    } | null = null;
    server.use(
      gqlLink.mutation("PreparePost", ({ variables: v }) => {
        variables = v as never;
        return HttpResponse.json({
          data: {
            preparePost: {
              __typename: "PrepareContentPayload",
              node: "post-1",
              writes: [
                {
                  __typename: "PreparedWrite",
                  id: "w1",
                  family: "PUBLISH",
                  canonicalProposal: "AA==",
                  gcAfterEpochs: 3,
                },
              ],
              userErrors: [],
            },
          },
        });
      }),
    );
    render();

    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), {
      target: { value: "Three weekends at low tide." },
    });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    // Straight to details: there is nothing to crop.
    expect(await screen.findByTestId(byNode("composeDetails.title.input"))).toBeInTheDocument();
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    fireEvent.click(await screen.findByTestId("wizard-sign"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(variables!.input.content).toBe("Three weekends at low tide.");
    // The XOR, on the wire: a words post carries no gallery at all.
    expect(variables!.input.attachments).toBeNull();
    // The stance the seal showed is the one on the wire (here the untouched
    // default, which the wizard states explicitly rather than leaving absent).
    expect(variables!.input.pDirected).toBe(DEFAULT_P_DIRECTED);
  });

  // ComposePad.md (round 15): Set at exactly 0.00 asks `Start it
  // unreachable?` over the parked pad, warns and never refuses; any other
  // pick sets without a word.
  it("asks Start it unreachable? at a Set of exactly 0.00, and signs the zero when set anyway", async () => {
    let variables: { input: { pDirected: unknown } } | null = null;
    server.use(
      gqlLink.mutation("PreparePost", ({ variables: v }) => {
        variables = v as never;
        return HttpResponse.json({
          data: {
            preparePost: {
              __typename: "PrepareContentPayload",
              node: "post-1",
              writes: [
                {
                  __typename: "PreparedWrite",
                  id: "w1",
                  family: "PUBLISH",
                  canonicalProposal: "AA==",
                  gcAfterEpochs: 3,
                },
              ],
              userErrors: [],
            },
          },
        });
      }),
    );
    render();
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), {
      target: { value: "Three weekends at low tide." },
    });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    await screen.findByTestId(byNode("composeDetails.title.input"));
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    // A non-zero Set closes the pad at once.
    fireEvent.click(await screen.findByTestId("wizard-open-stance"));
    const strip = screen.getByTestId("wizard-stance-field-strip");
    fireEvent.keyDown(strip, { key: "ArrowRight" });
    fireEvent.click(screen.getByTestId("wizard-stance-set"));
    expect(screen.getByTestId("wizard-unreachable")).not.toHaveAttribute("open");
    expect(screen.getByTestId("wizard-stance-pad")).not.toHaveAttribute("open");
    expect(screen.getByTestId("wizard-stance-value").textContent).toContain("+0.15");

    // Down to exactly 0.00: the question stands over the pad, which stays.
    fireEvent.click(screen.getByTestId("wizard-open-stance"));
    for (let press = 0; press < 3; press += 1) {
      fireEvent.keyDown(screen.getByTestId("wizard-stance-field-strip"), { key: "ArrowLeft" });
    }
    expect(screen.getByTestId("wizard-stance-pick-face").textContent).toBe("🤔");
    fireEvent.click(screen.getByTestId("wizard-stance-set"));
    expect(screen.getByTestId("wizard-unreachable")).toHaveAttribute("open");
    expect(screen.getByTestId("wizard-stance-pad")).toHaveAttribute("open");

    // Keep adjusting: back to the pad at the same pick, nothing set.
    fireEvent.click(screen.getByTestId("wizard-unreachable-keep"));
    expect(screen.getByTestId("wizard-unreachable")).not.toHaveAttribute("open");
    expect(screen.getByTestId("wizard-stance-pad")).toHaveAttribute("open");
    expect(screen.getByTestId("wizard-stance-pick-face").textContent).toBe("🤔");
    expect(screen.getByTestId("wizard-stance-value").textContent).toContain("+0.15");

    // Set it anyway: both close, and the row reads the zero.
    fireEvent.click(screen.getByTestId("wizard-stance-set"));
    fireEvent.click(screen.getByTestId("wizard-unreachable-anyway"));
    expect(screen.getByTestId("wizard-unreachable")).not.toHaveAttribute("open");
    expect(screen.getByTestId("wizard-stance-pad")).not.toHaveAttribute("open");
    expect(screen.getByTestId("wizard-stance-value").textContent).toContain("🤔");
    expect(screen.getByTestId("wizard-stance-value").textContent).toContain("+0.00");

    fireEvent.click(screen.getByTestId("wizard-sign"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    // The pick is never refused: the zero travels as picked.
    expect(variables!.input.pDirected).toBe(0);
  });

  // ComposePad.md: release lands the pick on the nearest hundredth. The pad
  // opens at +0.10 and a drag is float travel, so before the snap a drag could
  // never reach EXACTLY 0 — the 🤔 and the question were unreachable by hand.
  it("lands a drag released near zero on exactly 0.00, so Set asks Start it unreachable?", async () => {
    render();
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), {
      target: { value: "Three weekends at low tide." },
    });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    await screen.findByTestId(byNode("composeDetails.title.input"));
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    fireEvent.click(await screen.findByTestId("wizard-open-stance"));
    const strip = screen.getByTestId("wizard-stance-field-strip");
    const WIDTH = 300;
    strip.getBoundingClientRect = () => new DOMRect(0, 0, WIDTH, 56);
    const half = valenceTravelHalfExtent({ left: 0, top: 0, width: WIDTH, height: 56 }, KNOB_TRAVEL_INSET_PX);
    fireEvent.pointerDown(strip, { pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(strip, { pointerId: 1, clientX: (0.0031 - DEFAULT_P_DIRECTED) * half, clientY: 0 });
    // Within the knob's radius of zero the detent already holds it at
    // exactly 0 under the thumb (round 20, `attachmentFrom`).
    expect(screen.getByTestId("wizard-stance-pick-face").textContent).toBe("🤔");
    fireEvent.pointerUp(strip, { pointerId: 1 });
    expect(screen.getByTestId("wizard-stance-pick-face").textContent).toBe("🤔");
    fireEvent.click(screen.getByTestId("wizard-stance-set"));
    expect(screen.getByTestId("wizard-unreachable")).toHaveAttribute("open");
  });

  // Seam 314 (round 42): the seal carries no stage label; its header holds
  // the screen's one "?", named "How signing works", alone.
  it("gives the seal no stage label, only its one help", async () => {
    render();
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), {
      target: { value: "Three weekends at low tide." },
    });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    await screen.findByTestId(byNode("composeDetails.title.input"));
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    expect(await screen.findByRole("button", { name: "How signing works" })).toBeInTheDocument();
    expect(screen.queryByTestId("header-stage")).toBeNull();
    expect(screen.queryByText("Last step")).toBeNull();
  });

  // The hand test found framing dead on everything past the first picture, so
  // what is asserted is that each one carries its OWN framing and keeps it.
  // The zoom is read off the cropper's own transform, which is the framing the
  // library renders from.
  const zoomOf = () => {
    const transform = screen
      .getByTestId("composeCrop.viewport")
      .querySelector("img")!.style.transform;
    return Number(/scale\(([\d.]+)\)/.exec(transform)?.[1]);
  };

  it("frames every picked picture, not just the first", async () => {
    render();
    await pick(["one.jpg", "two.jpg", "three.jpg"]);
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    // Each picture starts unzoomed and is framed on its own.
    for (const index of [0, 1, 2]) {
      fireEvent.click(screen.getByTestId(byNode("composeCrop.pictures.thumb", String(index + 1))));
      expect(zoomOf()).toBe(1);
      for (let press = 0; press <= index; press += 1) {
        fireEvent.keyDown(screen.getByTestId("composeCrop.viewport"), { key: "+" });
      }
    }

    // Coming back finds each one as it was left, so no picture's framing was
    // written over another's.
    for (const [index, expected] of [
      [0, 1.1],
      [1, 1.2],
      [2, 1.3],
    ] as const) {
      fireEvent.click(screen.getByTestId(byNode("composeCrop.pictures.thumb", String(index + 1))));
      expect(zoomOf()).toBeCloseTo(expected, 6);
    }
  });

  // Switching shape re-frames against the ORIGINAL: the rectangle is measured
  // anew at the new ratio, while where the reader had put the picture stays.
  it("re-frames against the original across a shape switch, keeping the zoom", async () => {
    render();
    await pick(["one.jpg", "two.jpg"]);
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    fireEvent.click(screen.getByTestId(byNode("composeCrop.pictures.thumb", "2")));
    fireEvent.keyDown(screen.getByTestId("composeCrop.viewport"), { key: "+" });
    fireEvent.click(screen.getByTestId("composeCrop.shapes.wideChip"));

    // The stage keeps its size under every shape (ComposeCrop.md:7); the
    // frame inside it changes, and the zoom stays.
    const frame = screen.getByTestId("composeCrop.viewport");
    expect(frame.style.aspectRatio).toBe("390 / 488");
    expect(zoomOf()).toBeCloseTo(1.1, 6);
    // The picture the cropper works from is the picked original, never a
    // rectangle a previous shape left behind.
    expect(frame.querySelector("img")!.getAttribute("src")).toBe("blob:preview");
  });

  // ComposeCrop.md:45,53: the zoom slider under the crop, and the line under
  // it saying what the crop decides — nothing about how to move the picture,
  // on any device (round 44, the removable-text pass).
  it("draws the crop's zoom slider and its one line", async () => {
    render();
    await pick(["one.jpg", "two.jpg"]);
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    expect(screen.getByRole("slider", { name: "Zoom" })).toBeInTheDocument();
    const note = screen.getByTestId("composeCrop.howTo");
    expect(note.className).toContain("text-label-small");
    expect(note.textContent).toBe("One shape for the whole post.");
  });

  // ComposeWords.md: an empty body holds Next inert, and nothing else is said
  // — the refusal line and the error outline belong to the cap alone.
  it("refuses to leave the pick screen with no body, saying nothing", async () => {
    render();
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    expect(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next"))).toBeDisabled();
    expect(screen.queryByTestId("wizard-body-error")).toBeNull();
    // Still on the pick screen.
    expect(screen.getByTestId("wizard-words")).toBeInTheDocument();
  });

  it("uploads each picture and attaches them in the order they were picked", async () => {
    let variables: {
      input: {
        attachments: {
          mediaId: string;
          displayOrder: number;
          isCover: boolean;
          altText: string | null;
          coverMediaId: string | null;
          coverTaken: boolean | null;
        }[];
      };
    } | null = null;
    // The second picture is let arrive first: two uploads run at once and
    // arrive in any order, and the gallery's order is the pick's.
    let secondArrived: () => void = () => {};
    const arrived = new Promise<void>((resolve) => {
      secondArrived = resolve;
    });
    const decoded = { width: 1200, height: 1500, close: () => {} };
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => decoded).mockImplementationOnce(async () => (await arrived, decoded)),
    );
    server.use(
      gqlLink.mutation("UploadMedia", () => secondArrived()),
      uploadOk(["m-b", "m-a"]),
      gqlLink.mutation("PreparePost", ({ variables: v }) => {
        variables = v as never;
        return HttpResponse.json({
          data: {
            preparePost: {
              __typename: "PrepareContentPayload",
              node: "post-1",
              writes: [
                {
                  __typename: "PreparedWrite",
                  id: "w1",
                  family: "PUBLISH",
                  canonicalProposal: "AA==",
                  gcAfterEpochs: 3,
                },
              ],
              userErrors: [],
            },
          },
        });
      }),
    );
    render();

    await pick(["one.jpg", "two.jpg"]);
    fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    // The crop screen carries no keyboard: a description is written over the
    // details step, never here (design/readme.md §"The media slice").
    expect(screen.queryByTestId("wizard-alt-text")).toBeNull();
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    // Uploads run from here; the seal opens only once they are done.
    expect(await screen.findByTestId(byNode("composeDetails.title.input"))).toBeInTheDocument();

    // The describe counter is the way in, and it opens the sheet on a picture.
    fireEvent.click(screen.getByTestId(byNode("composeDetails.describeRow.describe")));
    fireEvent.change(await screen.findByTestId("wizard-describe-sheet-field"), {
      target: { value: "paper against the salt crust" },
    });
    fireEvent.click(screen.getByTestId("wizard-describe-sheet-done"));
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    await waitFor(() => expect(screen.getByTestId("wizard-sign")).not.toBeDisabled());

    fireEvent.click(screen.getByTestId("wizard-sign"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));

    // The description rides the attachment, not the upload: it was typed
    // long after the bytes were already stored, and it still reaches the
    // record that the signature covers. A picture is covered by nothing, so
    // every placement here names a null poster rather than omitting one.
    expect(variables!.input.attachments).toEqual([
      {
        mediaId: "m-a",
        displayOrder: 0,
        isCover: true,
        altText: "paper against the salt crust",
        coverMediaId: null,
        coverTaken: null,
      },
      {
        mediaId: "m-b",
        displayOrder: 1,
        isCover: false,
        altText: null,
        coverMediaId: null,
        coverTaken: null,
      },
    ]);
  });

  it("holds the seal shut while a picture is unresolved, and retries just that one", async () => {
    let attempts = 0;
    server.use(
      gqlLink.mutation("UploadMedia", () => {
        attempts += 1;
        if (attempts === 1) {
          return HttpResponse.json({
            data: {
              uploadMedia: {
                __typename: "UploadMediaPayload",
                media: null,
                userErrors: [
                  { __typename: "UserError", message: "too many uploads", code: "RATE_LIMITED", field: null },
                ],
              },
            },
          });
        }
        return HttpResponse.json({
          data: {
            uploadMedia: {
              __typename: "UploadMediaPayload",
              media: echoedMedia("m-retried"),
              userErrors: [],
            },
          },
        });
      }),
    );
    render();

    await pick(["one.jpg"]);
    fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    // ComposeUploading.md: the details screen's line, with the retry beside
    // it. The server's RATE_LIMITED reads the limit sentence in the fact's
    // place (round 88 lane E, jakob 2026-12-16, point 25), never the server's
    // own words; the seal's gate reads it too (ComposeSealUploading.md, lane G).
    expect(await screen.findByTestId("wizard-upload-error")).toHaveTextContent(
      "Limit reached for now.",
    );
    expect(screen.queryByText(/Try again in a little while/)).toBeNull();
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    expect(await screen.findByTestId("wizard-seal-blocked")).toHaveTextContent(
      "Limit reached for now. Signing waits for it.",
    );
    expect(screen.getByTestId("wizard-sign")).toBeDisabled();

    // Back to the details screen to retry the one that failed.
    fireEvent.click(screen.getByTestId("wizard-back"));
    fireEvent.click(await screen.findByTestId("wizard-upload-error-retry"));
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    // The commit stays live while the retried picture goes up (the gate holds a
    // press, ComposeSealUploading.md); it is the second attempt that lands.
    await waitFor(() => expect(attempts).toBe(2));
    await waitFor(() => expect(screen.queryByTestId("wizard-seal-blocked")).toBeNull());
    expect(screen.getByTestId("wizard-sign")).not.toBeDisabled();
  });

  // THE HAND TEST OF 2026-11-17: three pictures failed at once, Retry never
  // recovered them, and removing them and adding the same three again went up
  // at once. Retry must do what that re-add does.
  describe("Retry after a failed read", () => {
    /** A decoder that refuses while `reading.fails` holds, as a phone's can. */
    function flakyDecoder() {
      const reading = { fails: false };
      vi.stubGlobal(
        "createImageBitmap",
        vi.fn(async () => {
          if (reading.fails) throw new DOMException("could not be read", "NotReadableError");
          return { width: 1200, height: 1500, close: () => {} };
        }),
      );
      return reading;
    }

    function countedUploads() {
      const sent = { count: 0 };
      server.use(
        gqlLink.mutation("UploadMedia", () => {
          sent.count += 1;
          return HttpResponse.json({
            data: {
              uploadMedia: {
                __typename: "UploadMediaPayload",
                media: echoedMedia(`m-${sent.count}`),
                userErrors: [],
              },
            },
          });
        }),
      );
      return sent;
    }

    it("reads all three again on Retry, and they land", async () => {
      const reading = flakyDecoder();
      const sent = countedUploads();
      render();
      await pick(["one.jpg", "two.jpg", "three.jpg"]);
      fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
      reading.fails = true;
      fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

      const line = await screen.findByTestId("wizard-upload-error");
      expect(line).toHaveTextContent("3 pictures didn't upload.");
      expect(sent.count).toBe(0);

      // The moment passes; the server would take them now.
      reading.fails = false;
      fireEvent.click(screen.getByTestId("wizard-upload-error-retry"));

      await waitFor(() => expect(sent.count).toBe(3));
      await waitFor(() => expect(screen.queryByTestId("wizard-upload-error")).toBeNull());
    });

    it("says one failed read in the board's line, with Retry and Remove it", async () => {
      const reading = flakyDecoder();
      countedUploads();
      render();
      await pick(["one.jpg"]);
      fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
      reading.fails = true;
      fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

      // ComposeUploading.md: "One picture didn't upload." with Retry and Remove it.
      const line = await screen.findByTestId("wizard-upload-error");
      expect(line).toHaveTextContent("One picture didn't upload.");
      expect(within(line).getByTestId("wizard-upload-error-retry")).toBeInTheDocument();
      expect(within(line).getByTestId("wizard-upload-error-remove")).toHaveTextContent("Remove it");
    });

    // THE PICKED HANDLE GOING STALE: the File API lets a picked file refuse a
    // later read, and every Retry read the same handle. The picture joins as
    // its own bytes, so neither the upload nor a Retry depends on the handle.
    it("uploads a picture whose picked handle stops reading after the pick", async () => {
      const picked: Blob[] = [];
      vi.stubGlobal(
        "createImageBitmap",
        vi.fn(async (source: Blob) => {
          if (picked.includes(source)) throw new DOMException("could not be read", "NotReadableError");
          return { width: 1200, height: 1500, close: () => {} };
        }),
      );
      const sent = countedUploads();
      render();
      const input = await screen.findByTestId("wizard-file-input");
      const files = ["one.jpg", "two.jpg", "three.jpg"].map(
        (name) => new File([new Uint8Array([1, 2, 3]) as BlobPart], name, { type: "image/jpeg" }),
      );
      picked.push(...files);
      Object.defineProperty(input, "files", { value: files, configurable: true });
      fireEvent.change(input);
      await act(async () => {});
      fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
      fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

      await waitFor(() => expect(sent.count).toBe(3));
      expect(screen.queryByTestId("wizard-upload-error")).toBeNull();
    });

    // ComposeUploading.md, ComposePickedErrors.md:15 (round 87, jakob
    // 2026-12-11): a picture is weighed as CoGra encodes it and never refused
    // for its size, so an encode over ten mebibytes draws no too-big line.
    it("never refuses a picture whose encode lands over ten mebibytes for its size", async () => {
      class Fat {
        constructor(
          public width: number,
          public height: number,
        ) {}
        getContext() {
          return { drawImage: () => {} };
        }
        async convertToBlob({ type }: { type: string }) {
          return new Blob([new Uint8Array(new ArrayBuffer(11 * 1024 * 1024)) as BlobPart], { type });
        }
      }
      render();
      await pick(["one.jpg"]);
      fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
      vi.stubGlobal("OffscreenCanvas", Fat);
      fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 300));
      });
      expect(screen.queryByText(/too big/)).toBeNull();
    });
  });

  it("keeps the draft and says nothing was signed when the batch expires", async () => {
    const drafts = fakeDrafts();
    server.use(preparePost());
    renderWithProviders(
      <ComposeWizard store={fakeIdentityStore({ keyOnDevice: true })} drafts={drafts} />,
      {
        store: signedInStore(),
        writeSigner: fakeWriteSigner({
          signStaged: async () => ({
            kind: "refused",
            id: "w1",
            errors: [
              { message: "garbage-collected unlanded", code: "STAGED_WRITE_EXPIRED", field: null },
            ],
          }),
        }),
      },
    );

    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "words" } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId("wizard-sign"));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    // The notice's promise, made true here rather than in its own copy.
    // Its card stands in the account's did-not-land cards, sealed with the rows
    // (ComposeExpired.md:3, :23), never in the address.
    expect(expiredCardsOf("acct-1").map((card) => card.kind)).toEqual(["post"]);
    expect(drafts.held()?.words).toBe("words");
  });

  it("offers a keyless browser the restore route instead of a sign button", async () => {
    render(fakeDrafts(), false);
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "words" } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    expect(await screen.findByTestId("wizard-key-absent")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-sign")).not.toBeInTheDocument();
    expect(screen.getByTestId("wizard-keep-draft")).toBeInTheDocument();
  });

  // KeyElsewhereNoBackup.md:17: the key is on another device, so the draft can
  // still wait for it.
  it("says at the seal that there is no backup, with no restore and the draft kept on offer", async () => {
    server.use(backupAnswers("none"));
    render(fakeDrafts(), false);
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "words" } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    await waitFor(() => expect(screen.getByTestId("wizard-key-absent")).toHaveTextContent(NO_BACKUP_LAW));
    expect(screen.queryByTestId("wizard-restore-key")).not.toBeInTheDocument();
    expect(screen.getByTestId("wizard-key-help")).toBeInTheDocument();
    expect(screen.getByTestId("wizard-keep-draft")).toBeInTheDocument();
  });

  // ComposeKeyAbsent.md:23, :25: nothing waits for a key that never comes; the
  // header is the way out.
  it("says the account can't sign anymore at the seal, with no restore and no kept draft", async () => {
    server.use(backupAnswers("none"));
    loseTheLock("acct-1");
    try {
      render(fakeDrafts(), false);
      fireEvent.click(await screen.findByTestId("wizard-to-words"));
      fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "words" } });
      fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
      fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
      await waitFor(() => expect(screen.getByTestId("wizard-key-absent").textContent).toBe(KEY_GONE_LAW));
      for (const id of ["wizard-restore-key", "wizard-keep-draft", "wizard-key-help", "wizard-sign"]) {
        expect(screen.queryByTestId(id)).not.toBeInTheDocument();
      }
    } finally {
      forgetTheLostLock("acct-1");
    }
  });

  // Restore.md:39, ComposeKeyAbsent.md:17 (jakob 2026-12-16, point 20): a
  // restore begun at the seal returns to that seal with the draft intact.
  describe("a restore begun at the seal (Restore.md:39)", () => {
    it("restore_md_39_the_door_writes_the_draft_first_and_carries_this_composers_address", async () => {
      searchParams = new URLSearchParams("from=saved&reference=p-quoted");
      const drafts = fakeDrafts();
      render(drafts, false);
      fireEvent.click(await screen.findByTestId("wizard-to-words"));
      fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "words" } });
      fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
      fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
      // Typed and left at once: the 200ms save has not run yet.
      fireEvent.click(await screen.findByTestId("wizard-restore-key"));
      await waitFor(() => expect(push).toHaveBeenCalled());
      const href = push.mock.calls.at(-1)![0] as string;
      expect(href.startsWith("/restore?from=")).toBe(true);
      const back = new URL(new URL(href, "http://x").searchParams.get("from")!, "http://x");
      expect(back.pathname).toBe("/compose");
      expect(back.searchParams.get("resume")).toBe("1");
      expect(back.searchParams.get("from")).toBe("saved");
      expect(back.searchParams.get("reference")).toBe("p-quoted");
      // The draft was written before the page left, the seal its step.
      expect(drafts.held()?.words).toBe("words");
      expect(drafts.held()?.step).toBe("seal");
    });

    it("compose_key_absent_md_17_the_return_stands_at_the_seal_with_the_draft_and_no_offer", async () => {
      searchParams = new URLSearchParams("from=saved&resume=1");
      const held: WizardState = { ...emptyWizard(), mode: "words", words: "an unfinished thought", title: "Salt maps", step: "seal" };
      render(fakeDrafts(held), true);
      expect(await screen.findByTestId("wizard-sign")).toBeInTheDocument();
      expect(screen.queryByTestId("wizard-draft-card")).toBeNull();
      // The return is spent: the address keeps its door, without resume.
      await waitFor(() => expect(here()).toBe("/compose?from=saved"));
    });

    // The return is spent for every stage: none of the stages' own history
    // entries keeps it, so the browser's Back and Forward step the stages.
    it("the_return_leaves_the_browsers_back_and_forward_to_the_stages", async () => {
      searchParams = new URLSearchParams("from=saved&resume=1");
      window.history.pushState(null, "", "/compose?from=saved&resume=1");
      const held: WizardState = { ...emptyWizard(), mode: "words", words: "an unfinished thought", title: "Salt maps", step: "seal" };
      render(fakeDrafts(held), true);
      expect(await screen.findByTestId("wizard-sign")).toBeInTheDocument();
      await waitFor(() => expect(here()).toBe("/compose?from=saved"));
      act(() => window.history.back());
      expect(await screen.findByTestId(byNode("composeDetails.title.input"))).toBeInTheDocument();
      expect(here()).toBe("/compose?from=saved");
      act(() => window.history.forward());
      expect(await screen.findByTestId("wizard-sign")).toBeInTheDocument();
    });

    it("an_ordinary_opening_still_offers_the_draft", async () => {
      const held: WizardState = { ...emptyWizard(), mode: "words", words: "an unfinished thought", title: "Salt maps", step: "seal" };
      render(fakeDrafts(held), true);
      expect(await screen.findByTestId("wizard-draft-card")).toBeInTheDocument();
    });
  });

  // W-HUSK-COMPARE-ATTACHED, ComposeKeyAbsent (KeyElsewhere.md: the seal asks
  // for the key): a slot key the account has not attached is no key here.
  it("offers the restore route when this browser's key is not the account's attached key", async () => {
    server.use(meAttachedElsewhere());
    render(fakeDrafts(), true);
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "words" } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    expect(await screen.findByTestId("wizard-key-absent")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-sign")).not.toBeInTheDocument();
  });

  // CW-40: the graph draws ComposeKeyAbsent's keep-draft edge as a terminal
  // `back` — it leaves the wizard, keeping the draft, rather than stepping
  // back to the details screen the way the ordinary seal's Back does.
  it("leaves the wizard when a keyless seal's keep-draft is pressed, rather than stepping back", async () => {
    const drafts = fakeDrafts();
    render(drafts, false);
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "words" } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    fireEvent.click(await screen.findByTestId("wizard-keep-draft"));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect(drafts.held()?.words).toBe("words");
    // Not a step back: the details screen never reappears underneath.
    expect(screen.queryByTestId(byNode("composeDetails.title.input"))).not.toBeInTheDocument();
  });

  it("offers a held draft, and discarding it leaves a clean screen", async () => {
    const held: WizardState = {
      ...emptyWizard(),
      mode: "words",
      words: "an unfinished thought",
      title: "Salt maps",
    };
    const drafts = fakeDrafts(held);
    render(drafts);

    expect(await screen.findByTestId("wizard-draft-card")).toHaveTextContent("Salt maps");
    fireEvent.click(screen.getByTestId("wizard-draft-discard"));
    await waitFor(() => expect(drafts.held()).toBeNull());
    expect(screen.queryByTestId("wizard-draft-card")).not.toBeInTheDocument();
  });

  // `_shared.jsx` `ComposeDraftBody` (jakob 2026-12-21, long-text audit, Q3):
  // the title is one line, cut with "…", in a column that may shrink.
  it("stands a held draft's long title on one line, cut at its end", async () => {
    const title = "W".repeat(300);
    render(fakeDrafts({ ...emptyWizard(), mode: "words", words: "an unfinished thought", title }));
    const line = await within(await screen.findByTestId("wizard-draft-card")).findByText(title);
    expect(line).toHaveClass("truncate");
    expect(line.parentElement).toHaveClass("min-w-0", "flex-1");
  });

  // CW-42 (ComposeDraft.jsx): the pick step underneath the offer is present,
  // dimmed to 55%, and not the subject — Android's ComposeWizardScreen.kt
  // gates the same alpha on `draftOffer != null`.
  it("dims the pick step and makes it inert while the draft offer shows, then restores it", async () => {
    const held: WizardState = {
      ...emptyWizard(),
      mode: "words",
      words: "an unfinished thought",
      title: "Salt maps",
    };
    const drafts = fakeDrafts(held);
    render(drafts);

    await screen.findByTestId("wizard-draft-card");
    const region = screen.getByTestId("wizard-pick-region");
    // Dimmed AND inert, not opacity alone — a stray tab or click must not
    // land on a grid the draft's own Continue/Discard pair is meant to
    // decide for the author.
    expect(region).toHaveAttribute("inert");
    expect(region).toHaveStyle({ opacity: "0.55" });

    fireEvent.click(screen.getByTestId("wizard-draft-discard"));
    await waitFor(() => expect(drafts.held()).toBeNull());
    expect(region).not.toHaveAttribute("inert");
    expect(region).not.toHaveStyle({ opacity: "0.55" });
  });

  // CW-43 (jakob 2026-08-31, design-session-answers q26, readme §13): the
  // ruled short form ends on its own dash — the pick screen right below is
  // already the rest of the sentence.
  // Seam 314 (round 42): the offer names no fresh-start route — the pick step
  // under it already is one.
  it("offers the draft without an Or start fresh line", async () => {
    const held: WizardState = {
      ...emptyWizard(),
      mode: "words",
      words: "an unfinished thought",
      title: "Salt maps",
    };
    render(fakeDrafts(held));

    expect(await screen.findByTestId("wizard-draft-card")).toHaveTextContent("Salt maps");
    expect(screen.queryByTestId("wizard-draft-fresh")).toBeNull();
    expect(screen.queryByText(/Or start fresh/)).toBeNull();
  });

  // -- The Reference affordance (D20) --

  // "Cite in a new post" STAGES the node, it does not merely offer it: the
  // chip is on the details step when the author gets there, removable like
  // any picked one.
  it("stages the node the cite affordance sent it, and resolves its label", async () => {
    searchParams = new URLSearchParams("reference=p-quoted");
    server.use(
      gqlLink.query("ReferenceCandidates", () =>
        HttpResponse.json({
          data: {
            referenceCandidates: [
              {
                __typename: "ReferenceCandidate",
                targetId: "p-quoted",
                target: {
                  __typename: "Post",
                  id: "p-quoted",
                  title: { __typename: "ModeratedText", value: "On folding" },
                  content: { __typename: "ModeratedText", value: "body" },
                  author: { __typename: "User", handle: "carol" },
                  createdAt: "2026-10-25T10:00:00Z",
                  attachmentsStatus: "NORMAL",
                  attachments: [],
                },
              },
            ],
          },
        }),
      ),
    );
    render();

    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "words" } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    // The row stands at once; its label is resolved by the lookup's answer.
    await waitFor(() =>
      expect(screen.getByTestId(byNode("composeDetails.references.stagedReference", "1"))).toHaveTextContent(
        "@carol: On folding",
      ),
    );
  });

  // MENTION IN A NEW POST is the same door with a person behind it
  // (ProfileMenu.md:17; api-spec `ReferenceTarget`: a User target is a
  // mention): the person rides staged, unseen until the details stage.
  it("stages the person the mention row sent it, as a person", async () => {
    searchParams = new URLSearchParams("reference=u-ada");
    server.use(
      gqlLink.query("ReferenceCandidates", () =>
        HttpResponse.json({
          data: {
            referenceCandidates: [
              {
                __typename: "ReferenceCandidate",
                targetId: "u-ada",
                target: {
                  __typename: "User",
                  id: "u-ada",
                  handle: "ada",
                  displayName: { __typename: "ModeratedText", value: "Ada" },
                },
              },
            ],
          },
        }),
      ),
    );
    render();

    expect(screen.queryByTestId(byNode("composeDetails.references.stagedReference", "1"))).not.toBeInTheDocument();
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "words" } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    const staged = await screen.findByTestId(byNode("composeDetails.references.stagedReference", "1"));
    await waitFor(() => expect(staged).toHaveTextContent("@ada"));
  });

  // THE TAG CARD'S ACT (`Tag a new post with it`, History.md:63): the
  // composer opens at its first stage, the tag riding staged among the new
  // post's tags.
  it("stages the tag the tag card's act sent it", async () => {
    searchParams = new URLSearchParams("tag=saltmaps");
    render();

    expect(await screen.findByTestId("wizard-to-words")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "words" } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    expect(await screen.findByTestId(byNode("composeDetails.tags.tag", "saltmaps"))).toHaveTextContent("saltmaps");
  });

  // A TARGET THE LOOKUP CANNOT TYPE IS STILL STAGED: the citation names its
  // target by id, so dropping the author's gesture silently would be worse
  // than a chip with no label.
  it("stages an unresolvable cite target by its id", async () => {
    searchParams = new URLSearchParams("reference=p-quoted");
    server.use(
      gqlLink.query("ReferenceCandidates", () =>
        HttpResponse.json({ data: { referenceCandidates: [] } }),
      ),
    );
    render();

    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "words" } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    expect(await screen.findByTestId(byNode("composeDetails.references.stagedReference", "1"))).toHaveTextContent("p-quoted");
  });

  // The draft answers a different question — what the author was writing
  // last week — so taking it up must not undo the gesture that opened the
  // wizard.
  it("keeps the staged cite when a held draft is taken up", async () => {
    searchParams = new URLSearchParams("reference=p-quoted");
    server.use(
      gqlLink.query("ReferenceCandidates", () =>
        HttpResponse.json({ data: { referenceCandidates: [] } }),
      ),
    );
    const held: WizardState = {
      ...emptyWizard(),
      mode: "words",
      words: "an unfinished thought",
      step: "details",
    };
    render(fakeDrafts(held));

    fireEvent.click(await screen.findByTestId("wizard-draft-continue"));
    expect(await screen.findByTestId(byNode("composeDetails.title.input"))).toBeInTheDocument();
    expect(screen.getByTestId(byNode("composeDetails.references.stagedReference", "1"))).toHaveTextContent("p-quoted");
  });

  it("restores a held draft on the step it was left on", async () => {
    const held: WizardState = {
      ...emptyWizard(),
      mode: "words",
      words: "an unfinished thought",
      step: "details",
    };
    render(fakeDrafts(held));

    fireEvent.click(await screen.findByTestId("wizard-draft-continue"));
    expect(await screen.findByTestId(byNode("composeDetails.title.input"))).toBeInTheDocument();
  });

  // The fix-round-2 ruling: the draft is kept continuously, and the only thing
  // that discards it is the offer's own Discard.
  it("holds what was typed without waiting to be told to", async () => {
    const drafts = fakeDrafts();
    render(drafts);

    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), {
      target: { value: "half a thought" },
    });

    await waitFor(() => expect(drafts.held()?.words).toBe("half a thought"));
  });

  it("hands the draft to disk when the tab goes away", async () => {
    const drafts = fakeDrafts();
    render(drafts);

    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "unsaved yet" } });
    // The coalescing window has not elapsed; the tab going away must not wait
    // for it. `pagehide` rather than `beforeunload`, which mobile does not fire.
    window.dispatchEvent(new Event("pagehide"));

    await waitFor(() => expect(drafts.held()?.words).toBe("unsaved yet"));
  });

  // AccountFrozen.md: "the app falls straight to the frozen screen" — the shell
  // goes with the composer in it, and the draft stays on this device.
  it("hands the draft to disk when a freeze takes the composer away", async () => {
    const drafts = fakeDrafts();
    const { unmount } = render(drafts);

    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "cut off mid" } });
    watchFreeze().told("acct-1", "HOLD");
    unmount();

    await waitFor(() => expect(drafts.held()?.words).toBe("cut off mid"));
  });

  it("keeps the draft when the reader simply leaves", async () => {
    const drafts = fakeDrafts();
    render(drafts);

    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "come back to me" } });
    fireEvent.click(screen.getByTestId(byAnyTestId("header-back", "composeDetails.header.back", "composeCrop.header.back")));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect(drafts.held()?.words).toBe("come back to me");
  });

  // ComposePick.md:3 the composer carries the door it was opened from — Cite
  // in a new post on the surface its menu was opened over; :9 leaving it before
  // Sign and publish returns there, from every stage. Cite from a comment's
  // menu in the thread names the thread (`commentsOrigin`), whose way back is
  // the post landed on that comment, opened with the post's own origin.
  describe("leaving for the thread Cite in a new post was opened from", () => {
    const THREAD = "comments:p1:c1:saved";
    const BACK_TO_THREAD = "/posts/p1?comment=c1&from=saved";

    beforeEach(() => {
      searchParams = new URLSearchParams(`from=${encodeURIComponent(THREAD)}`);
    });

    it("the sidecar rules it", () => {
      const law = readFileSync(
        join(process.cwd(), "..", "design", "designs", "canonical", "behavior", "ComposePick.md"),
        "utf8",
      );
      expect(law).toContain(
        "ALWAYS leaving the composer before Sign and publish is pressed returns to the surface its door stood on, a menu's sheet closed, from every stage of the wizard",
      );
    });

    it("the pick stage's arrow returns to the thread, never the feed", async () => {
      render();
      await screen.findByTestId("wizard-to-words");
      fireEvent.click(screen.getByTestId(byAnyTestId("header-back", "composeDetails.header.back", "composeCrop.header.back")));
      await waitFor(() => expect(push).toHaveBeenCalledWith(BACK_TO_THREAD));
      expect(push).not.toHaveBeenCalledWith("/feed");
    });

    it("the X from a later stage returns to the thread with the draft kept", async () => {
      const drafts = fakeDrafts();
      render(drafts);
      fireEvent.click(await screen.findByTestId("wizard-to-words"));
      fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "about that comment" } });
      fireEvent.click(screen.getByTestId(byAnyTestId("header-leave", "composeDetails.header.leave", "composeCrop.header.leave")));
      await waitFor(() => expect(push).toHaveBeenCalledWith(BACK_TO_THREAD));
      expect(push).not.toHaveBeenCalledWith("/feed");
      expect(drafts.held()?.words).toBe("about that comment");
    });
  });

  // jakob's hand test, round 6: he reached for Next in the top-right corner on
  // a later stage and hit the X, leaving the flow. The corner used to mean Next
  // early and X from Details on; it now means only X, and Next is at the bottom
  // of every stage's own content.
  describe("the forward action, and the corner it is no longer in", () => {
    const forward = () => screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next"));
    const inHeader = () => screen.getByTestId(byAnyTestId("wizard-header", "composeDetails.header", "composeCrop.header")).contains(forward());

    it("keeps Next out of the header on the words stage", async () => {
      render();
      fireEvent.click(await screen.findByTestId("wizard-to-words"));
      expect(inHeader()).toBe(false);
    });

    it("keeps Next out of the header on the pick, crop and details stages", async () => {
      render();
      await pick(["one.jpg"]);
      expect(inHeader()).toBe(false);

      fireEvent.click(forward());
      expect(await screen.findByTestId("composeCrop.viewport")).toBeInTheDocument();
      expect(inHeader()).toBe(false);

      fireEvent.click(forward());
      expect(await screen.findByTestId(byNode("composeDetails.title.input"))).toBeInTheDocument();
      expect(inHeader()).toBe(false);
    });

    it("leaves the corner holding nothing but the ways out", async () => {
      render();
      await pick(["one.jpg"]);
      const header = screen.getByTestId(byAnyTestId("wizard-header", "composeDetails.header", "composeCrop.header"));
      // The arrow steps back, the X leaves — and nothing else is up there to
      // be mistaken for either of them.
      expect(header.querySelectorAll("button")).toHaveLength(2);
      expect(screen.getByTestId(byAnyTestId("header-back", "composeDetails.header.back", "composeCrop.header.back"))).toBeInTheDocument();
      expect(screen.getByTestId(byAnyTestId("header-leave", "composeDetails.header.leave", "composeCrop.header.leave"))).toBeInTheDocument();
    });
  });

  // jakob, round 6: "when returning to the crop section ... the crop should be
  // 'remembered' so the user sees his current crop and does not need to
  // restart". The reducer never dropped the framing; what could lose it is the
  // crop stage being unmounted and mounted again, which is what every arrival
  // does.
  describe("returning to the crop stage", () => {
    it("finds the framing waiting, arriving from the stage after it", async () => {
      render();
      await pick(["one.jpg"]);
      fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

      fireEvent.keyDown(screen.getByTestId("composeCrop.viewport"), { key: "+" });
      fireEvent.keyDown(screen.getByTestId("composeCrop.viewport"), { key: "+" });
      expect(zoomOf()).toBeCloseTo(1.2, 6);

      // On to the details, then back a step with the arrow.
      fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
      expect(await screen.findByTestId(byNode("composeDetails.title.input"))).toBeInTheDocument();
      fireEvent.click(screen.getByTestId(byAnyTestId("header-back", "composeDetails.header.back", "composeCrop.header.back")));

      expect(await screen.findByTestId("composeCrop.viewport")).toBeInTheDocument();
      expect(zoomOf()).toBeCloseTo(1.2, 6);
    });

    it("finds it waiting again, arriving from the stage before it", async () => {
      render();
      await pick(["one.jpg"]);
      fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
      fireEvent.keyDown(screen.getByTestId("composeCrop.viewport"), { key: "+" });
      expect(zoomOf()).toBeCloseTo(1.1, 6);

      // All the way back to the pick screen, then forward into crop again.
      fireEvent.click(screen.getByTestId(byAnyTestId("header-back", "composeDetails.header.back", "composeCrop.header.back")));
      expect(await screen.findByTestId("wizard-drop")).toBeInTheDocument();
      fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

      expect(await screen.findByTestId("composeCrop.viewport")).toBeInTheDocument();
      expect(zoomOf()).toBeCloseTo(1.1, 6);
    });

    it("holds each picture's own framing across the round trip", async () => {
      render();
      await pick(["one.jpg", "two.jpg"]);
      fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

      fireEvent.click(screen.getByTestId(byNode("composeCrop.pictures.thumb", "2")));
      fireEvent.keyDown(screen.getByTestId("composeCrop.viewport"), { key: "+" });
      fireEvent.keyDown(screen.getByTestId("composeCrop.viewport"), { key: "+" });
      fireEvent.keyDown(screen.getByTestId("composeCrop.viewport"), { key: "+" });

      fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
      expect(await screen.findByTestId(byNode("composeDetails.title.input"))).toBeInTheDocument();
      fireEvent.click(screen.getByTestId(byAnyTestId("header-back", "composeDetails.header.back", "composeCrop.header.back")));

      // The stage comes back on the picture it was left on, framed as it was,
      // and the one nobody touched is still untouched.
      expect(await screen.findByTestId("composeCrop.viewport")).toBeInTheDocument();
      expect(zoomOf()).toBeCloseTo(1.3, 6);
      fireEvent.click(screen.getByTestId(byNode("composeCrop.pictures.thumb", "1")));
      expect(zoomOf()).toBe(1);
    });
  });

  // jakob, round 6: "the previews on the next pages afterwards should display
  // the cropped version so that people dont think it has reset".
  it("draws the framing, not the source, on the stages after the crop", async () => {
    // The framing arrives through a restored draft: jsdom measures every
    // element as 0x0, so the real cropper can report no rectangle here — and a
    // restored draft is the surface where a stale-looking preview would read
    // worst anyway.
    server.use(uploadOk(["m1"]));
    const framed = new File([new Uint8Array([1]) as BlobPart], "one.jpg", { type: "image/jpeg" });
    const drafts = fakeDrafts({
      ...emptyWizard(),
      step: "details",
      mode: "media",
      assets: [
        {
          id: "a0",
          file: framed,
          altText: "",
          upload: { kind: "waiting" },
          crop: {
            x: 0,
            y: 0,
            zoom: 1,
            area: { x: 0, y: 100, width: 800, height: 500 },
            areaPercent: { x: 0, y: 10, width: 100, height: 50 },
          },
        },
      ],
    });
    render(drafts);

    fireEvent.click(await screen.findByTestId("wizard-draft-continue"));

    // The details row draws the band the author framed…
    const rowThumb = await screen.findByTestId("wizard-picked-row-thumb-0-image");
    expect(rowThumb).toHaveAttribute("data-framed", "true");

    // …and so does the Show all sheet the row opens.
    fireEvent.click(screen.getByTestId(byNode("composeDetails.mediaRow")));
    expect(await screen.findByTestId("wizard-picked-sheet-thumb-0-image")).toHaveAttribute(
      "data-framed",
      "true",
    );
  });

  // THE LAST × GIVES THE PICK STEP BACK (jakob's ruling, 2026-09-23; design
  // commit 27aaa1cb, `ComposePicked.jsx`/`ComposeDetails.jsx` docblocks):
  // removing the manager's last picture closes it and returns the pick
  // step, tray empty — the way the video path's own × already does — with
  // the staged title/description/tags/references kept in the draft.
  it("closes the manager and gives the pick step back when the last picture leaves it", async () => {
    server.use(uploadOk(["m1", "m2"]));
    const p1 = new File([new Uint8Array([1]) as BlobPart], "one.jpg", { type: "image/jpeg" });
    const p2 = new File([new Uint8Array([2]) as BlobPart], "two.jpg", { type: "image/jpeg" });
    const CROP = { x: 0, y: 0, zoom: 1, area: null, areaPercent: null };
    const drafts = fakeDrafts({
      ...emptyWizard(),
      step: "details",
      mode: "media",
      title: "Salt maps",
      assets: [
        { id: "p1", file: p1, altText: "", upload: { kind: "waiting" }, crop: CROP },
        { id: "p2", file: p2, altText: "", upload: { kind: "waiting" }, crop: CROP },
      ],
    });
    render(drafts);

    fireEvent.click(await screen.findByTestId("wizard-draft-continue"));
    await screen.findByTestId(byNode("composeDetails.title.input"));

    fireEvent.click(screen.getByTestId(byNode("composeDetails.mediaRow")));
    await screen.findByTestId("wizard-picked-sheet-remove-0");

    // One removed, one left — the manager stays open and the details stage
    // is untouched.
    fireEvent.click(screen.getByTestId("wizard-picked-sheet-remove-0"));
    expect(screen.getByTestId("wizard-picked-sheet-remove-0")).toBeInTheDocument();
    expect(screen.queryByTestId(byNode("composeDetails.title.input"))).toBeInTheDocument();

    // The last one leaves: the manager closes, and Details never stands on
    // an empty body — the pick step comes back with the tray empty.
    fireEvent.click(screen.getByTestId("wizard-picked-sheet-remove-0"));

    expect(await screen.findByTestId("wizard-drop")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-picked-count")).toBeNull();
    expect(screen.queryByTestId(byNode("composeDetails.title.input"))).toBeNull();

    // The staged title stays in the draft, waiting for a body — the stage
    // never becomes the words path. Checked together in one `waitFor`: the
    // debounced autosave fires more than once (an intermediate save can
    // still carry the pre-removal asset count), and title alone would be
    // satisfied by a stale one — waiting on both pins the FINAL save.
    await waitFor(() => {
      expect(drafts.held()?.title).toBe("Salt maps");
      expect(drafts.held()?.assets).toHaveLength(0);
    });
    expect(drafts.held()?.mode).toBe("media");
  });

  // jakob's hand test, 2026-09-23 (Pixel 6, Chrome): the left-edge back
  // gesture inside the wizard dropped him on the page he came from. The law
  // is design/readme.md's — the arrow steps ONE STAGE BACK, "the platform
  // back gesture does the same" — and Android's BackHandler already obeys it.
  describe("the browser's back and forward", () => {
    const stageDepth = () =>
      (window.history.state as { cograStage?: { depth: number } } | null)?.cograStage?.depth ?? 0;

    async function toSeal() {
      fireEvent.click(await screen.findByTestId("wizard-to-words"));
      fireEvent.change(screen.getByTestId("wizard-words"), {
        target: { value: "Three weekends at low tide." },
      });
      fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
      await screen.findByTestId(byNode("composeDetails.title.input"));
      fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
      await screen.findByRole("button", { name: "How signing works" });
    }

    it("steps back one stage per press, and leaves the pick to the browser", async () => {
      render();
      await toSeal();
      expect(stageDepth()).toBe(2);

      window.history.back();
      expect(await screen.findByTestId(byNode("composeDetails.title.input"))).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "How signing works" })).toBeNull();

      window.history.back();
      expect(await screen.findByTestId("wizard-words")).toBeInTheDocument();
      expect(screen.queryByTestId(byNode("composeDetails.title.input"))).toBeNull();
      // The pick is the arrival entry: the next Back is the browser's own, so
      // the wizard pushes no route of its own on the way.
      expect(push).not.toHaveBeenCalled();
      expect(stageDepth()).toBe(0);
    });

    it("reaches the crop from the details, as the arrow does", async () => {
      server.use(uploadOk(["m1"]));
      render();
      await pick(["one.jpg"]);
      fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
      await screen.findByTestId("composeCrop.viewport");
      fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
      await screen.findByTestId(byNode("composeDetails.title.input"));

      window.history.back();
      expect(await screen.findByTestId("composeCrop.viewport")).toBeInTheDocument();
      expect(screen.queryByTestId(byNode("composeDetails.title.input"))).toBeNull();
    });

    it("keeps the history in step with the arrow", async () => {
      render();
      await toSeal();

      fireEvent.click(screen.getByTestId(byAnyTestId("header-back", "composeDetails.header.back", "composeCrop.header.back")));
      await screen.findByTestId(byNode("composeDetails.title.input"));
      await waitFor(() => expect(stageDepth()).toBe(1));
      // Settled: the arrow's own traversal stepped nothing further.
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(screen.getByTestId(byNode("composeDetails.title.input"))).toBeInTheDocument();
    });

    // A fast double tap on the arrow: the second press comes before the
    // first press's pop has landed. One stage per press — the reader stands
    // on the words, and the late pop never puts the details back under them.
    it("two presses of the arrow without a wait step two stages back", async () => {
      render();
      await toSeal();
      const arrow = () =>
        screen.getByTestId(byAnyTestId("header-back", "composeDetails.header.back", "composeCrop.header.back"));

      fireEvent.click(arrow());
      // The details stand at once; the first press's pop has not landed.
      expect(screen.getByTestId(byNode("composeDetails.title.input"))).toBeInTheDocument();
      expect(stageDepth()).toBe(2);
      fireEvent.click(arrow());
      await screen.findByTestId("wizard-words");
      await waitFor(() => expect(stageDepth()).toBe(0));
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(screen.getByTestId("wizard-words")).toBeInTheDocument();
      expect(screen.queryByTestId(byNode("composeDetails.title.input"))).toBeNull();
      expect(push).not.toHaveBeenCalled();
    });

    it("re-advances on Forward, through the stage's own gate", async () => {
      render();
      await toSeal();
      window.history.back();
      await screen.findByTestId(byNode("composeDetails.title.input"));

      window.history.forward();
      expect(await screen.findByRole("button", { name: "How signing works" })).toBeInTheDocument();
      expect(stageDepth()).toBe(2);
    });

    it("closes an open sheet on Back before any stage steps back", async () => {
      const p1 = new File([new Uint8Array([1]) as BlobPart], "one.jpg", { type: "image/jpeg" });
      const CROP = { x: 0, y: 0, zoom: 1, area: null, areaPercent: null };
      server.use(uploadOk(["m1"]));
      render(
        fakeDrafts({
          ...emptyWizard(),
          step: "details",
          mode: "media",
          assets: [{ id: "p1", file: p1, altText: "", upload: { kind: "waiting" }, crop: CROP }],
        }),
      );
      fireEvent.click(await screen.findByTestId("wizard-draft-continue"));
      await screen.findByTestId(byNode("composeDetails.title.input"));
      // A draft restored on the details is three stages deep, and Back walks
      // all three of them — the same ladder the arrow walks.
      await waitFor(() => expect(stageDepth()).toBe(2));

      fireEvent.click(screen.getByTestId(byNode("composeDetails.mediaRow")));
      expect(screen.getByTestId("wizard-picked-sheet")).toHaveAttribute("open");

      window.history.back();
      await waitFor(() =>
        expect(screen.getByTestId("wizard-picked-sheet")).not.toHaveAttribute("open"),
      );
      expect(screen.getByTestId(byNode("composeDetails.title.input"))).toBeInTheDocument();
      await waitFor(() => expect(stageDepth()).toBe(2));

      window.history.back();
      expect(await screen.findByTestId("composeCrop.viewport")).toBeInTheDocument();
    });
  });
});

// SettingsLicense.md: a new post starts from the account's default license.
describe("the license a new post starts from", () => {
  it("new_post_starts_from_the_default", async () => {
    server.use(
      gqlLink.query("DefaultLicense", () =>
        HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "u1",
              preferences: {
                __typename: "UserPreferences",
                defaultLicense: { __typename: "License", attribution: 1, provenance: 0 },
              },
            },
          },
        }),
      ),
    );
    render();
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), {
      target: { value: "Three weekends at low tide." },
    });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    await screen.findByTestId(byNode("composeDetails.title.input"));
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    await screen.findByRole("button", { name: "How signing works" });
    // The seal's License row reads the seeded pair, never public domain.
    const licenseRow = screen.getByTestId("wizard-open-license").parentElement!;
    await waitFor(() => expect(licenseRow).toHaveTextContent("Credit always"));
    expect(licenseRow).toHaveTextContent("Credit always · Not logged");
    expect(licenseRow).not.toHaveTextContent("Public domain");
  });

  it("a draft taken up keeps the license it was written under", async () => {
    server.use(
      gqlLink.query("DefaultLicense", () =>
        HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "u1",
              preferences: {
                __typename: "UserPreferences",
                defaultLicense: { __typename: "License", attribution: 1, provenance: 0 },
              },
            },
          },
        }),
      ),
    );
    const drafts = fakeDrafts({
      ...emptyWizard(),
      mode: "words",
      words: "Kept words.",
      license: { attribution: 0, provenance: 1 },
    });
    render(drafts);
    fireEvent.click(await screen.findByTestId("wizard-draft-continue"));
    await waitFor(() => expect(drafts.held()?.license).toEqual({ attribution: 0, provenance: 1 }));
  });
});

// FC-G5, ruled "fix the BUILD, not the board": taken is not landed, and the
// draft ComposeExpired.md:3 promises must still exist when a relaying post
// expires epochs after the wizard left. These run on the REAL stores over a
// fresh in-memory IndexedDB, because the custody being proven is the stores'.
describe("the sealed copy of a staged post (FC-G5)", () => {
  const ACCOUNT = "acct-1";

  let realDrafts: ComposeDraftStore;
  let seals: SealedDraftStore;

  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
    realDrafts = createComposeDraftStore({ activeAccountId: () => ACCOUNT });
    seals = createSealedDraftStore({ activeAccountId: () => ACCOUNT });
  });

  const stagedWriteIs = (state: string | null) =>
    gqlLink.query("StagedWrite", ({ variables }) =>
      HttpResponse.json({
        data: {
          stagedWrite:
            state === null
              ? null
              : {
                  __typename: "StagedWrite",
                  id: variables.id,
                  state,
                  carried: false,
                  family: "PUBLISH",
                  canonicalProposal: "AA==",
                  verifiedAct: null,
                  record: null,
                },
        },
      }),
    );

  function mount(signer = fakeWriteSigner()) {
    return renderWithProviders(
      <ComposeWizard
        store={fakeIdentityStore({ keyOnDevice: true })}
        drafts={realDrafts}
        seals={seals}
      />,
      { store: signedInStore(), writeSigner: signer },
    );
  }

  async function publishWords(words: string) {
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: words } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId("wizard-sign"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
  }

  const staged: WizardState = {
    ...emptyWizard(),
    mode: "words",
    words: "Three weekends at low tide.",
    title: "Salt maps",
    step: "seal",
  };

  it("a_staged_post_keeps_a_sealed_copy_until_it_lands", async () => {
    server.use(preparePost());
    // The default signer answers RELAYING: taken, not landed.
    mount();
    await publishWords("Three weekends at low tide.");

    // jakob 2026-08-31 still holds — the composer has no draft…
    expect(await realDrafts.load()).toBeNull();
    // …because the post's draft is SEALED, out of its reach.
    const copies = await seals.list();
    expect(copies).toHaveLength(1);
    expect(copies[0]!.node).toBe("post-1");
    expect(copies[0]!.writes).toEqual(["w1"]);
    expect(copies[0]!.state.words).toBe("Three weekends at low tide.");
  });

  // The whole loss path, end to end: published while relaying, expired after
  // the wizard left, and the composer opened again.
  it("a post that expires after the wizard left comes back as the draft", async () => {
    server.use(preparePost());
    const first = mount();
    await publishWords("Three weekends at low tide.");
    first.unmount();

    server.use(stagedWriteIs("EXPIRED"));
    mount();
    expect(await screen.findByTestId("wizard-draft-card")).toHaveTextContent(
      "Three weekends at low tide.",
    );
  });

  it("a batch already landed at signing seals nothing and keeps no draft", async () => {
    server.use(preparePost());
    mount(
      fakeWriteSigner({
        signStaged: async (write) => ({ kind: "done", id: write.id, state: "LANDED" }),
      }),
    );
    await publishWords("Landed at once.");
    expect(await seals.list()).toHaveLength(0);
    expect(await realDrafts.load()).toBeNull();
  });

  it("never offers the copy while its write is still relaying", async () => {
    await seals.seal(staged, { node: "post-1", writes: ["w1"] });
    server.use(stagedWriteIs("RELAYING"));
    mount();

    expect(await screen.findByTestId("wizard-to-words")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-draft-card")).not.toBeInTheDocument();
    expect(await seals.list()).toHaveLength(1);
  });

  it("a_landed_post_purges_its_sealed_copy", async () => {
    await seals.seal(staged, { node: "post-1", writes: ["w1"] });
    server.use(stagedWriteIs("LANDED"));
    mount();

    expect(await screen.findByTestId("wizard-to-words")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-draft-card")).not.toBeInTheDocument();
    expect(await seals.list()).toHaveLength(0);
  });

  it("an_expired_post_restores_its_draft_and_open_the_draft_leads_with_it", async () => {
    await seals.seal(staged, { node: "post-1", writes: ["w1"] });
    server.use(stagedWriteIs("EXPIRED"));
    // "Open the draft" is a link to /compose: this mount IS that press.
    mount();

    expect(await screen.findByTestId("wizard-draft-card")).toHaveTextContent("Salt maps");
    expect(await seals.list()).toHaveLength(0);
    // Continue resumes on the stage it was sealed from, words intact.
    fireEvent.click(screen.getByTestId("wizard-draft-continue"));
    expect(await screen.findByTestId("wizard-sign")).toBeInTheDocument();
  });

  it("restores a post whose write the server has already reaped", async () => {
    await seals.seal(staged, { node: "post-1", writes: ["w1"] });
    server.use(stagedWriteIs(null));
    mount();
    expect(await screen.findByTestId("wizard-draft-card")).toHaveTextContent("Salt maps");
  });

  it("decides nothing when the fate cannot be read, and still opens", async () => {
    await seals.seal(staged, { node: "post-1", writes: ["w1"] });
    server.use(gqlLink.query("StagedWrite", () => HttpResponse.error()));
    mount();
    expect(await screen.findByTestId("wizard-to-words")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-draft-card")).not.toBeInTheDocument();
    expect(await seals.list()).toHaveLength(1);
  });

  it("a restored draft that is discarded stays discarded", async () => {
    await seals.seal(staged, { node: "post-1", writes: ["w1"] });
    server.use(stagedWriteIs("EXPIRED"));
    const first = mount();
    await screen.findByTestId("wizard-draft-card");
    fireEvent.click(screen.getByTestId("wizard-draft-discard"));
    await waitFor(async () => expect(await realDrafts.load()).toBeNull());
    first.unmount();

    mount();
    expect(await screen.findByTestId("wizard-to-words")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-draft-card")).not.toBeInTheDocument();
  });

  it("never overwrites a draft started since: the newer one leads, the copy waits sealed", async () => {
    await seals.seal(staged, { node: "post-1", writes: ["w1"] });
    await realDrafts.save({ ...emptyWizard(), mode: "words", words: "x", title: "A newer draft" });
    server.use(stagedWriteIs("EXPIRED"));
    mount();

    expect(await screen.findByTestId("wizard-draft-card")).toHaveTextContent("A newer draft");
    expect(await seals.list()).toHaveLength(1);
  });

// ComposeBodyDiscard: the body fork asks before it discards a body that holds
// something, and switches silently when it is empty.
describe("the body fork", () => {
  it("asks Discard the words? before trading written words for pictures", async () => {
    render();
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "Three weekends." } });
    fireEvent.click(screen.getByTestId("wizard-to-media"));
    const ask = await screen.findByTestId("wizard-body-discard");
    expect(within(ask).getByText("Discard the words?")).toBeInTheDocument();
    expect(within(ask).getByText("The rest of the draft stays.")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("wizard-body-keep"));
    expect(screen.getByTestId("wizard-words")).toHaveValue("Three weekends.");
    fireEvent.click(screen.getByTestId("wizard-to-media"));
    fireEvent.click(await screen.findByTestId("wizard-body-discard-it"));
    expect(screen.queryByTestId("wizard-words")).toBeNull();
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    expect(screen.getByTestId("wizard-words")).toHaveValue("");
  });

  it("switches silently while the body is empty", async () => {
    render();
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.click(screen.getByTestId("wizard-to-media"));
    expect(screen.queryByTestId("wizard-body-discard")).toBeNull();
    expect(screen.queryByTestId("wizard-words")).toBeNull();
  });
});

// ComposeDraft / ComposeDraftDiscard: the kept draft's card wears the task ring,
// and a tap on the dimmed roll raises the discard ask instead of finding nothing.
describe("the kept draft", () => {
  const held: WizardState = { ...emptyWizard(), mode: "words", words: "an unfinished thought", title: "Salt maps" };

  it("wears the brand's task ring", async () => {
    render(fakeDrafts(held));
    expect((await screen.findByTestId("wizard-draft-card")).className).toContain("cg-task-ring");
  });

  it("shields the dimmed roll with one control named for what comes first", async () => {
    render(fakeDrafts(held));
    await screen.findByTestId("wizard-draft-card");
    const shield = screen.getByRole("button", { name: "Answer your draft before starting a new post" });
    fireEvent.click(shield);
    const ask = await screen.findByTestId("wizard-draft-discard-ask");
    expect(within(ask).getByText("Discard your draft?")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("wizard-draft-keep"));
    expect(screen.queryByTestId("wizard-draft-discard-ask")).toBeNull();
    expect(screen.getByTestId("wizard-draft-card")).toBeInTheDocument();
  });

  it("discards from the ask and gives the pictures back", async () => {
    const drafts = fakeDrafts(held);
    render(drafts);
    await screen.findByTestId("wizard-draft-card");
    fireEvent.click(screen.getByTestId("wizard-draft-shield"));
    fireEvent.click(await screen.findByTestId("wizard-draft-discard-it"));
    await waitFor(() => expect(drafts.held()).toBeNull());
    expect(screen.queryByTestId("wizard-draft-shield")).toBeNull();
    expect(screen.getByTestId("wizard-pick-region")).not.toHaveAttribute("inert");
  });
});
});

// ComposeSealUploading: the commit stays enabled while the bytes go up; a
// press is HELD, nothing is prepared or signed before the last upload lands,
// and the signing then proceeds with no second press.
describe("a press held on the upload gate", () => {
  it("signs the moment the last upload lands, with no second press", async () => {
    let releaseUpload: () => void = () => {};
    const uploaded = new Promise<void>((resolve) => {
      releaseUpload = resolve;
    });
    let prepared = 0;
    server.use(
      gqlLink.mutation("UploadMedia", async () => {
        await uploaded;
        return HttpResponse.json({
          data: {
            uploadMedia: { __typename: "UploadMediaPayload", media: echoedMedia("m-held"), userErrors: [] },
          },
        });
      }),
      gqlLink.mutation("PreparePost", () => {
        prepared += 1;
        return HttpResponse.json({
          data: {
            preparePost: {
              __typename: "PrepareContentPayload",
              node: "post-held",
              writes: [
                { __typename: "PreparedWrite", id: "w1", family: "PUBLISH", canonicalProposal: "AA==", gcAfterEpochs: 3 },
              ],
              userErrors: [],
            },
          },
        });
      }),
    );
    render();

    await pick(["one.jpg"]);
    fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    await screen.findByTestId(byNode("composeDetails.title.input"));
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

    expect(await screen.findByTestId("wizard-seal-blocked")).toHaveTextContent(/^Uploading 0 of 1/);
    const commit = screen.getByTestId("wizard-sign");
    expect(commit).not.toBeDisabled();
    fireEvent.click(commit);
    // Held: nothing is prepared while the bytes are still moving.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(prepared).toBe(0);

    releaseUpload();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-held?published=1"));
    expect(prepared).toBe(1);
  });
});

// ComposeKeyAbsent.md: "WHEN press the header back arrow -> the details stage
// comes back, one stage behind". A held press ends where the key is not here.
describe("a held press on a browser without the key", () => {
  it.each([
    ["before", true],
    ["after", false],
  ])("leaves the header open, the key read answering %s the last upload lands", async (_when, keyFirst) => {
    let land: () => void = () => {};
    const landed = new Promise<void>((resolve) => {
      land = resolve;
    });
    let answer: () => void = () => {};
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    server.use(
      gqlLink.mutation("UploadMedia", async () => {
        await landed;
        return HttpResponse.json({
          data: {
            uploadMedia: { __typename: "UploadMediaPayload", media: echoedMedia("m-held"), userErrors: [] },
          },
        });
      }),
    );
    const base = fakeIdentityStore({ keyOnDevice: false });
    renderWithProviders(
      <ComposeWizard
        store={{ ...base, actorKey: async () => (await answered, base.actorKey()) }}
        drafts={fakeDrafts()}
        seals={createSealedDraftStore({ activeAccountId: () => "acct-1" })}
      />,
      { store: signedInStore(), writeSigner: fakeWriteSigner() },
    );
    await pick(["one.jpg"]);
    fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    await screen.findByTestId(byNode("composeDetails.title.input"));
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    expect(await screen.findByTestId("wizard-seal-blocked")).toHaveTextContent(/^Uploading 0 of 1/);
    fireEvent.click(screen.getByTestId("wizard-sign"));

    if (keyFirst) {
      answer();
      await screen.findByTestId("wizard-key-absent");
      land();
    } else {
      land();
      await waitFor(() => expect(screen.queryByTestId("wizard-seal-blocked")).toBeNull());
      await pause(50);
      answer();
    }
    expect(await screen.findByTestId("wizard-key-absent")).toBeInTheDocument();
    await pause(300);
    fireEvent.click(screen.getByRole("button", { name: "Back a step" }));
    expect(await screen.findByTestId(byNode("composeDetails.title.input"))).toBeInTheDocument();
  });
});

// THE PICKERS IN THE WIZARD (TagPicker.md, ReferencePicker.md; ComposeDetails
// board: `+ Add a tag`, `+ Cite something`). Each opens in the details stage's
// place; a pick is the draft's at once, and Done returns to details.
describe("the details stage's pickers", () => {
  async function reachDetailsOnWords() {
    render();
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "words" } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    await screen.findByTestId(byNode("composeDetails.title.input"));
  }

  it("stages a named tag through the tag picker, and Done brings it back to details", async () => {
    server.use(
      gqlLink.query("TagNames", () =>
        HttpResponse.json({ data: { search: { __typename: "SearchConnection", edges: [] } } }),
      ),
    );
    await reachDetailsOnWords();
    fireEvent.click(screen.getByTestId(byNode("composeDetails.tags.add")));

    const field = await screen.findByRole("searchbox", { name: "Name a tag" });
    expect(screen.getByRole("heading", { name: "Add a tag" })).toBeInTheDocument();
    fireEvent.change(field, { target: { value: "#Rust" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(screen.getByTestId(byNode("tagPicker.staged.tag", "rust"))).toBeInTheDocument();

    fireEvent.click(screen.getByTestId(byNode("tagPicker.done")));
    expect(await screen.findByTestId(byNode("composeDetails.tags.tag", "rust"))).toHaveTextContent("#rust");
  });

  it("keeps a pick when the picker is left by its arrow", async () => {
    server.use(
      gqlLink.query("TagNames", () =>
        HttpResponse.json({ data: { search: { __typename: "SearchConnection", edges: [] } } }),
      ),
    );
    await reachDetailsOnWords();
    fireEvent.click(screen.getByTestId(byNode("composeDetails.tags.add")));
    const field = await screen.findByRole("searchbox", { name: "Name a tag" });
    fireEvent.change(field, { target: { value: "salt" } });
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "Back to the post" }));
    expect(await screen.findByTestId(byNode("composeDetails.tags.tag", "salt"))).toBeInTheDocument();
  });

  it("stages a citation through the citation picker", async () => {
    server.use(
      gqlLink.query("ReferenceCandidates", () =>
        HttpResponse.json({
          data: {
            referenceCandidates: [
              {
                __typename: "ReferenceCandidate",
                targetId: "u-sal",
                target: {
                  __typename: "User",
                  id: "u-sal",
                  handle: "saltorres",
                  displayName: { __typename: "ModeratedText", value: "Sal Torres" },
                },
              },
            ],
          },
        }),
      ),
    );
    await reachDetailsOnWords();
    fireEvent.click(screen.getByTestId(byNode("composeDetails.references.add")));
    const field = await screen.findByRole("searchbox", { name: "Cite something" });
    fireEvent.change(field, { target: { value: "sal" } });
    // The one result, keyed by its place (nodes.json `referencePicker.result`).
    fireEvent.click(await screen.findByTestId(byNode("referencePicker.result", "1")));
    fireEvent.click(screen.getByTestId(byNode("referencePicker.done")));

    // ComposeDetails.md: a citation staged here starts at the pair +0.10 / +0.10.
    const row = await screen.findByTestId(byNode("composeDetails.references.stagedReference", "1"));
    expect(row).toHaveTextContent("@saltorres");
    expect(row).toHaveTextContent("+0.10 / +0.10");
  });
});

// THE ALREADY-PUBLISHED MARKER, WIRED (ComposeDetails.md: "WHEN media
// attaches GIVEN it matches media in a published post of the author ->
// composeDetails.mediaRow shows the already-published marker"; "WHEN tap the
// already-published marker -> the earliest matching post opens").
describe("the already-published marker", () => {
  const landed = (): WizardState => ({
    ...emptyWizard(),
    step: "details",
    mode: "media",
    assets: [
      {
        id: "a0",
        file: new Blob([new Uint8Array([1]) as BlobPart], { type: "image/webp" }),
        crop: { x: 0, y: 0, zoom: 1, area: null, areaPercent: null },
        altText: "",
        upload: {
          kind: "done",
          mediaId: "m-held",
          media: { digest: "d-held", uploadDigest: "d-held", mime: "image/webp" },
        },
        kind: "picture",
      },
    ],
  });

  // The server names the earliest of the author's published posts carrying
  // the stage's uploads (`ownPublishedPlacement`); the composer asks with them.
  function placement(post: { id: string; createdAt: string } | null) {
    const asked: unknown[] = [];
    server.use(
      gqlLink.query("OwnPublishedPlacement", ({ variables }) => {
        asked.push(variables);
        return HttpResponse.json({
          data: { ownPublishedPlacement: post === null ? null : { __typename: "Post", ...post } },
        });
      }),
    );
    return asked;
  }

  it("names the earliest of the author's posts carrying the picture, and opens it", async () => {
    const asked = placement({ id: "p-old", createdAt: "2026-09-12T10:00:00Z" });
    render(fakeDrafts(landed()));
    fireEvent.click(await screen.findByTestId("wizard-draft-continue"));

    const door = await screen.findByTestId("composeDetails.published");
    expect(door).toHaveTextContent(/^Already in your post from .*12.*\.$/);
    expect(screen.getByTestId(byNode("composeDetails.next"))).not.toBeDisabled();
    fireEvent.click(door);
    expect(push).toHaveBeenCalledWith("/posts/p-old?from=draft");
    expect(asked).toContainEqual({ mediaIds: ["m-held"] });
  });

  // ComposeDetailsReused.md:11, :19: the arrow of the post it opened comes back
  // to the draft as it was left, and the composer still leaves for where it was
  // opened from (ComposePick.md:9).
  it("comes back to the draft on its stage, unasked, the composer's own door kept", async () => {
    searchParams = new URLSearchParams("from=saved");
    placement({ id: "p-old", createdAt: "2026-09-12T10:00:00Z" });
    const drafts = fakeDrafts(landed());
    const left = render(drafts);
    fireEvent.click(await screen.findByTestId("wizard-draft-continue"));
    fireEvent.click(await screen.findByTestId("composeDetails.published"));
    const opened = String(push.mock.lastCall?.[0]);
    expect(opened).toBe("/posts/p-old?from=draft%2Fsaved");
    left.unmount();

    const back = backFor(new URLSearchParams(opened.split("?")[1]).get("from"));
    expect(back.label).toBe("Back to your draft");
    searchParams = new URLSearchParams(back.href.split("?")[1]);
    render(drafts);
    expect(await screen.findByTestId("composeDetails.published")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-draft-continue")).toBeNull();
    expect(here()).toBe("/compose?from=saved");
  });

  // ComposeDetailsReused.md:11: Back is the browser's own too.
  it("comes back to the draft on its stage by the browser's own Back, and only there", async () => {
    searchParams = new URLSearchParams("from=saved");
    window.history.pushState(null, "", "/compose?from=saved");
    placement({ id: "p-old", createdAt: "2026-09-12T10:00:00Z" });
    const drafts = fakeDrafts(landed());
    const left = render(drafts);
    fireEvent.click(await screen.findByTestId("wizard-draft-continue"));
    fireEvent.click(await screen.findByTestId("composeDetails.published"));
    // The router's own push, which a test's router leaves out.
    window.history.pushState(null, "", String(push.mock.lastCall?.[0]));
    left.unmount();
    // The composer looks for entries of its own to take along once it has left, a
    // task later: the reader stands on the post before they press Back.
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

    act(() => window.history.back());
    await waitFor(() => expect(here()).toBe("/compose?from=saved"));
    const back = render(drafts);
    expect(await screen.findByTestId("composeDetails.published")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-draft-card")).toBeNull();
    // The stages' own entries stand again: Back steps to the crop.
    await waitFor(() => expect(markedDepth(window.history.state, "compose")).toBe(2));
    act(() => window.history.back());
    await waitFor(() => expect(screen.queryByTestId("composeDetails.published")).toBeNull());
    expect(here()).toBe("/compose?from=saved");
    window.history.pushState(null, "", "/feed");
    back.unmount();

    // The composer opened anew offers the draft.
    window.history.pushState(null, "", "/compose?from=saved");
    render(drafts);
    expect(await screen.findByTestId("wizard-draft-card")).toBeInTheDocument();
  });

  it("draws nothing when no published post carries it", async () => {
    const asked = placement(null);
    render(fakeDrafts(landed()));
    fireEvent.click(await screen.findByTestId("wizard-draft-continue"));
    await screen.findByTestId(byNode("composeDetails.title.input"));
    // Read once the placement's own read has answered and been delivered.
    await waitFor(() => expect(asked).toHaveLength(1));
    await act(() => settleFetches());
    expect(screen.queryByTestId("composeDetails.published")).toBeNull();
  });
});

// ROUND 22, THE PICK STEP (ComposePick.md / ComposePickWeb.md): the arrow is
// `Back`, the empty step says nothing, every tray tile carries its X — the
// cover's included — and the caption stands only while the tiles leave it its
// line, the row clipping past that rather than scrolling.
describe("the pick step's round-22 laws", () => {
  it("names the first stage's arrow Back, never Back a step", async () => {
    render();
    await screen.findByTestId("wizard-file-input");
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Back a step" })).toBeNull();
  });

  it("holds Next inert with nothing picked and says nothing about it", async () => {
    render();
    await screen.findByTestId("wizard-file-input");
    expect(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next"))).toBeDisabled();
    expect(screen.queryByTestId("wizard-body-error")).toBeNull();
    expect(screen.queryByText("Pick at least one picture.")).toBeNull();
  });

  it("gives every tray tile its remove control, the cover's included", async () => {
    render();
    await pick(["a.jpg", "b.jpg"]);
    // The tray's own tiles (the Show all sheet carries X's of its own).
    const removes = [
      ...document.querySelectorAll('[data-testid^="wizard-unpick-"][data-testid$="-remove"]'),
    ].map((button) => button.getAttribute("aria-label"));
    expect(removes).toEqual(["Remove picture 1", "Remove picture 2"]);
  });

  // Seam 314 (round 42; ComposePick.jsx draws `PickTray` with no caption): a
  // picture tray carries no caption at any count — the Cover badge says it.
  it("draws a picture tray without a caption, and clips its row past four tiles", async () => {
    render();
    await pick(["a.jpg", "b.jpg", "c.jpg"]);
    expect(screen.queryByTestId("wizard-tray-caption")).toBeNull();
    expect(screen.queryByText("The first one is the cover.")).toBeNull();
    await pick(["d.jpg"]);
    expect(screen.queryByTestId("wizard-tray-caption")).toBeNull();
    // Clipped at the band's edge, never a scroll box.
    const row = screen.getByLabelText("Remove picture 1").closest("ul")!.parentElement!;
    expect(row.className).toContain("overflow-x-clip");
    expect(row.className).not.toContain("overflow-x-auto");
  });
});

// RETRY ASKS THE SAME SIGNING AGAIN (SigningAfterClose.md:27). A press after a
// signing that did not answer continues THAT batch instead of preparing a
// second post beside it — the double the retry characterisation proved
// (lib/signing/write-signer.retry.test.ts).
describe("Retry after a signing that did not answer", () => {
  const failedOnce = () => {
    let failed = false;
    return fakeWriteSigner({
      signStaged: async (write) => {
        if (failed) return { kind: "done", id: write.id, state: "RELAYING" };
        failed = true;
        return { kind: "failed", id: write.id, cause: new Error("no answer") };
      },
      signAgain: vi.fn(async (ids: readonly string[]) =>
        ids.map((id) => ({ kind: "done" as const, id, state: "RELAYING" as const })),
      ),
    });
  };

  const counting = () => {
    let prepares = 0;
    const handler = gqlLink.mutation("PreparePost", () => {
      prepares += 1;
      return HttpResponse.json({
        data: {
          preparePost: {
            __typename: "PrepareContentPayload",
            node: `post-${prepares}`,
            writes: [
              {
                __typename: "PreparedWrite",
                id: `w${prepares}`,
                family: "PUBLISH",
                canonicalProposal: "AA==",
                gcAfterEpochs: 3,
              },
            ],
            userErrors: [],
          },
        },
      });
    });
    return { handler, count: () => prepares };
  };

  const stagedAt = (state: string) =>
    gqlLink.query("StagedWrite", ({ variables }) =>
      HttpResponse.json({
        data: {
          stagedWrite: {
            __typename: "StagedWrite",
            id: variables.id,
            state,
            carried: false,
            family: "PUBLISH",
            canonicalProposal: "AA==",
            verifiedAct: null,
            record: null,
          },
        },
      }),
    );

  function mount(
    drafts: ReturnType<typeof fakeDrafts>,
    signer: ReturnType<typeof fakeWriteSigner>,
    store = fakeIdentityStore({ keyOnDevice: true }),
  ) {
    return renderWithProviders(
      <ComposeWizard
        store={store}
        drafts={drafts}
        seals={createSealedDraftStore({ activeAccountId: () => "acct-1" })}
      />,
      { store: signedInStore(), writeSigner: signer },
    );
  }

  /**
   * The seal's arrow, twice, back to the words — each press waiting for its
   * own history pop to land, so the helper returns with the history settled.
   * (Presses without the wait are pinned by "two presses of the arrow
   * without a wait step two stages back".)
   */
  const stageDepth = () =>
    (window.history.state as { cograStage?: { depth: number } } | null)?.cograStage?.depth ?? 0;

  async function backToTheWords() {
    fireEvent.click(screen.getByRole("button", { name: "Back a step" }));
    await waitFor(() => expect(stageDepth()).toBe(1));
    fireEvent.click(await screen.findByRole("button", { name: "Back a step" }));
    await waitFor(() => expect(stageDepth()).toBe(0));
    await screen.findByTestId("wizard-words");
  }

  async function signWords(words: string) {
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: words } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId("wizard-sign"));
  }

  it("does not prepare a second post: Retry asks the first batch again and the post is taken", async () => {
    const prepare = counting();
    server.use(prepare.handler);
    const signer = failedOnce();
    mount(fakeDrafts(), signer);
    await signWords("Low tide.");

    fireEvent.click(await screen.findByTestId("wizard-retry"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(prepare.count()).toBe(1);
    expect(signer.signAgain).toHaveBeenCalledWith(["w1"], expect.anything());
  });

  it("keeps the unanswered signing with the draft, so a reload and a press ask the same one", async () => {
    const prepare = counting();
    server.use(prepare.handler);
    const drafts = fakeDrafts();
    const first = mount(drafts, failedOnce());
    await signWords("Low tide.");
    await screen.findByTestId("wizard-retry");
    expect(drafts.held()?.attempt).toEqual(expect.objectContaining({ node: "post-1", writes: ["w1"] }));
    first.unmount();

    const signer = failedOnce();
    mount(drafts, signer);
    fireEvent.click(await screen.findByTestId("wizard-draft-continue"));
    fireEvent.click(await screen.findByTestId("wizard-sign"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(prepare.count()).toBe(1);
    expect(signer.signAgain).toHaveBeenCalledWith(["w1"], expect.anything());
  });

  it("a press after the words changed retires the unapproved first attempt and prepares the new words", async () => {
    const prepare = counting();
    server.use(prepare.handler, stagedAt("AWAITING_APPROVAL"));
    const store = fakeIdentityStore({ keyOnDevice: true, handshakeIds: ["w1"] });
    const signer = failedOnce();
    mount(fakeDrafts(), signer, store);
    await signWords("Low tide.");
    await screen.findByTestId("wizard-retry");

    // Back to the words, changed, and signed again.
    await backToTheWords();
    fireEvent.change(await screen.findByTestId("wizard-words"), { target: { value: "High tide." } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId("wizard-sign"));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-2?published=1"));
    expect(prepare.count()).toBe(2);
    expect(signer.signAgain).not.toHaveBeenCalled();
    // The first attempt's material is gone: Home's Resume cannot land it.
    expect(await store.handshakeIds()).not.toContain("w1");
  });

  // K-ASKED-AGAIN-MIXED-EXPIRY: a batch in which one write answers EXPIRED
  // while another is still undecided has not expired whole — the substrate
  // decides each act's landing alone (api-spec.md "A prepare may stage a
  // batch"), so the undecided write may still land. The attempt is kept and
  // the seal shows what it shows for a signing that did not answer
  // (SealSigning.md:57), never the expiry notice (ComposeExpired.md:3).
  const twoWrites = () => {
    let prepares = 0;
    const handler = gqlLink.mutation("PreparePost", () => {
      prepares += 1;
      const write = (id: string) => ({
        __typename: "PreparedWrite",
        id,
        family: "PUBLISH",
        canonicalProposal: "AA==",
        gcAfterEpochs: 3,
      });
      return HttpResponse.json({
        data: {
          preparePost: {
            __typename: "PrepareContentPayload",
            node: `post-${prepares}`,
            writes: [write(`w${prepares}a`), write(`w${prepares}b`)],
            userErrors: [],
          },
        },
      });
    });
    return { handler, count: () => prepares };
  };
  const expiredOne = (id: string) => ({
    kind: "refused" as const,
    id,
    errors: [{ code: "STAGED_WRITE_EXPIRED" as const, message: "garbage-collected unlanded", field: null }],
  });
  const lostOne = (id: string) => ({ kind: "failed" as const, id, cause: new TypeError("Failed to fetch") });

  it("a first signing with one write expired and one unanswered keeps the attempt and shows the fault line with Retry", async () => {
    const prepare = twoWrites();
    server.use(prepare.handler);
    const drafts = fakeDrafts();
    const signer = fakeWriteSigner({
      signStaged: async (write) => (write.id.endsWith("a") ? expiredOne(write.id) : lostOne(write.id)),
      signAgain: vi.fn(async (ids: readonly string[]) =>
        ids.map((id) => ({ kind: "done" as const, id, state: "RELAYING" as const })),
      ),
    });
    mount(drafts, signer);
    await signWords("Low tide.");

    expect(await screen.findByTestId("wizard-retry")).toBeInTheDocument();
    expect(screen.getByTestId("wizard-transport-error")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalledWith("/feed");
    expect(drafts.held()?.attempt).toEqual(expect.objectContaining({ node: "post-1", writes: ["w1a", "w1b"] }));

    fireEvent.click(screen.getByTestId("wizard-retry"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(signer.signAgain).toHaveBeenCalledWith(["w1a", "w1b"], expect.anything());
    expect(prepare.count()).toBe(1);
  });

  it("a re-ask with one write expired and one still unanswered keeps the attempt: the next press asks it again", async () => {
    const prepare = twoWrites();
    server.use(prepare.handler);
    const drafts = fakeDrafts();
    const answers: ((id: string) => WriteResult)[] = [
      (id: string) => (id.endsWith("a") ? expiredOne(id) : lostOne(id)),
      (id: string) => ({ kind: "done" as const, id, state: "RELAYING" as const }),
    ];
    const signer = fakeWriteSigner({
      signStaged: async (write) => lostOne(write.id),
      signAgain: vi.fn(async (ids: readonly string[]) => ids.map(answers.shift()!)),
    });
    mount(drafts, signer);
    await signWords("Low tide.");

    fireEvent.click(await screen.findByTestId("wizard-retry"));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId("wizard-retry")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalledWith("/feed");
    expect(drafts.held()?.attempt).toEqual(expect.objectContaining({ writes: ["w1a", "w1b"] }));

    fireEvent.click(screen.getByTestId("wizard-retry"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(signer.signAgain).toHaveBeenCalledTimes(2);
    expect(prepare.count()).toBe(1);
  });

  it("a batch every write of which expired still takes the expiry notice, the draft kept without its attempt", async () => {
    const prepare = twoWrites();
    server.use(prepare.handler);
    const drafts = fakeDrafts();
    mount(drafts, fakeWriteSigner({ signStaged: async (write) => expiredOne(write.id) }));
    await signWords("Low tide.");

    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect(drafts.held()?.attempt).toBeNull();
    expect(drafts.held()?.words).toBe("Low tide.");
  });

  // ComposeExpired.md:21 WHEN a staged post and a tag staged in its batch
  // both expire unlanded -> only the notice Your post didn't land stands AND
  // NEVER the notice Your tag didn't land stands for that tag (question 15).
  it("a post and the tag in its batch both expiring raise the post's notice alone", async () => {
    expect(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "behavior", "ComposeExpired.md"), "utf8"),
    ).toContain(
      "WHEN a staged post and a tag staged in its batch both expire unlanded -> only the notice Your post didn't land stands AND NEVER the notice Your tag didn't land stands for that tag",
    );
    server.use(
      gqlLink.mutation("PreparePost", () =>
        HttpResponse.json({
          data: {
            preparePost: {
              __typename: "PrepareContentPayload",
              node: "post-1",
              writes: [
                { __typename: "PreparedWrite", id: "w-post", family: "PUBLISH", canonicalProposal: "AA==", gcAfterEpochs: 3 },
                { __typename: "PreparedWrite", id: "w-tag", family: "TAG", canonicalProposal: "AA==", gcAfterEpochs: 3 },
              ],
              userErrors: [],
            },
          },
        }),
      ),
    );
    mount(fakeDrafts(), fakeWriteSigner({ signStaged: async (write) => expiredOne(write.id) }));
    await signWords("Low tide.");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("a press after the words changed, over a first attempt already approved, opens that post, prepares nothing, and keeps the new words as the draft", async () => {
    const prepare = counting();
    server.use(prepare.handler, stagedAt("RELAYING"));
    const signer = failedOnce();
    const drafts = fakeDrafts();
    mount(drafts, signer);
    await signWords("Low tide.");
    await screen.findByTestId("wizard-retry");

    await backToTheWords();
    fireEvent.change(await screen.findByTestId("wizard-words"), { target: { value: "High tide." } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId("wizard-sign"));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(prepare.count()).toBe(1);
    // Nothing the reader wrote is lost: the changed words stay the working
    // draft, with no signing of their own, neither sealed nor cleared.
    await waitFor(() => expect(drafts.held()?.words).toBe("High tide."));
    expect(drafts.held()?.attempt).toBeNull();
  });

  // The attempt was the FIRST words' signing: taken or not, a step that throws
  // under the changed ones never finishes them as if they were the post.
  it("a step that throws after the words changed keeps the new words, and Retry opens the first post and prepares nothing", async () => {
    const prepare = counting();
    let reads = 0;
    server.use(
      prepare.handler,
      gqlLink.query("StagedWrite", ({ variables }) => {
        reads += 1;
        return HttpResponse.json({
          data: {
            stagedWrite: {
              __typename: "StagedWrite",
              id: variables.id,
              // Not approved as the press asks, taken by the next read.
              state: reads === 1 ? "AWAITING_APPROVAL" : "RELAYING",
              carried: false,
              family: "PUBLISH",
              canonicalProposal: "AA==",
              verifiedAct: null,
              record: null,
            },
          },
        });
      }),
    );
    const store = {
      ...fakeIdentityStore({ keyOnDevice: true, handshakeIds: ["w1"] }),
      clearHandshake: vi.fn(() => Promise.reject(new DOMException("no room", "QuotaExceededError"))),
    };
    const drafts = fakeDrafts();
    mount(drafts, failedOnce(), store);
    await signWords("Low tide.");
    await screen.findByTestId("wizard-retry");

    await backToTheWords();
    fireEvent.change(await screen.findByTestId("wizard-words"), { target: { value: "High tide." } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId("wizard-sign"));
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent(NO_ANSWER_LINE);
    expect(store.clearHandshake).toHaveBeenCalledOnce();
    expect(push).not.toHaveBeenCalled();
    await waitFor(() => expect(drafts.held()?.words).toBe("High tide."));

    fireEvent.click(screen.getByTestId("wizard-retry"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(prepare.count()).toBe(1);
    expect(drafts.held()?.words).toBe("High tide.");
    await backToTheWords();
    expect(screen.getByTestId("wizard-words")).toHaveValue("High tide.");
  });

  // K-REJECTED-SAME-INTENT-SKIPS-STATE-READ: the same post, its re-ask refused
  // by the device's intent check (the expectation rebuilt for the unchanged
  // gesture no longer matches the staged proposal — a cited node's L1 id or a
  // media digest the server reads moved between the presses).
  const refusedOnReask = () =>
    fakeWriteSigner({
      signStaged: async (write) => ({ kind: "failed", id: write.id, cause: new Error("no answer") }),
      signAgain: vi.fn(async (ids: readonly string[]) =>
        ids.map((id) => ({ kind: "rejectedByDevice" as const, id, reason: "intent mismatch" })),
      ),
    });

  it("a re-ask the device refuses reads the states first: a first post already relaying opens, and nothing is prepared again", async () => {
    const prepare = counting();
    server.use(prepare.handler, stagedAt("RELAYING"));
    const signer = refusedOnReask();
    mount(fakeDrafts(), signer);
    await signWords("Low tide.");

    fireEvent.click(await screen.findByTestId("wizard-retry"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(signer.signAgain).toHaveBeenCalledWith(["w1"], expect.anything());
    expect(prepare.count()).toBe(1);
  });

  it("a re-ask the device refuses over a first post never approved retires it and prepares afresh", async () => {
    const prepare = counting();
    server.use(prepare.handler, stagedAt("AWAITING_APPROVAL"));
    const signer = refusedOnReask();
    mount(fakeDrafts(), signer);
    await signWords("Low tide.");

    fireEvent.click(await screen.findByTestId("wizard-retry"));
    await waitFor(() => expect(prepare.count()).toBe(2));
    expect(push).not.toHaveBeenCalledWith("/posts/post-1?published=1");
  });

  it("puts the attempt on the draft before the first pre-signature: a late save holds the signing back", async () => {
    const prepare = counting();
    server.use(prepare.handler);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const drafts = fakeDrafts();
    const attemptSaves: WizardState[] = [];
    const slow: ReturnType<typeof fakeDrafts> = {
      ...drafts,
      save: async (state) => {
        if (state.attempt !== null) {
          attemptSaves.push(state);
          await gate;
        }
        await drafts.save(state);
      },
    };
    const signStaged = vi.fn(async (write: { id: string }) => ({
      kind: "done" as const,
      id: write.id,
      state: "RELAYING" as const,
    }));
    mount(slow, fakeWriteSigner({ signStaged }));
    await signWords("Low tide.");

    await waitFor(() => expect(attemptSaves).toHaveLength(1));
    // The save has not settled: nothing is pre-signed yet.
    await act(async () => {});
    expect(signStaged).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(signStaged).toHaveBeenCalledTimes(1));
    expect(attemptSaves[0]!.attempt).toEqual(expect.objectContaining({ node: "post-1", writes: ["w1"] }));
  });
});

// A STEP OF THE SUBMIT THAT THROWS on this device (the key store refusing a
// write when storage is full) ends as a step without an answer does
// (ComposeSeal.md: "GIVEN no answer reached the seal -> the fault line and
// Retry take the place of Sign and publish").
describe("a step of the submit that throws", () => {
  const full = () => new DOMException("no room", "QuotaExceededError");
  const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  /**
   * Counts the prepares and the reads of what became of a write. `fate` says
   * what a write reads as, null for no answer; `parts` names the batch's writes.
   */
  function counted({
    fate = () => "AWAITING_PRE_SIGN",
    parts = [""],
  }: { fate?: (id: string) => string | null; parts?: readonly string[] } = {}) {
    const prepares = { n: 0, reads: 0 };
    server.use(
      gqlLink.mutation("PreparePost", () => {
        prepares.n += 1;
        return HttpResponse.json({
          data: {
            preparePost: {
              __typename: "PrepareContentPayload",
              node: `post-${prepares.n}`,
              writes: parts.map((name) => ({
                __typename: "PreparedWrite",
                id: `w${prepares.n}${name}`,
                family: "PUBLISH",
                canonicalProposal: "AA==",
                gcAfterEpochs: 3,
              })),
              userErrors: [],
            },
          },
        });
      }),
      gqlLink.query("StagedWrite", ({ variables }) => {
        prepares.reads += 1;
        const state = fate(String(variables.id));
        if (state === null) return HttpResponse.error();
        return HttpResponse.json({
          data: {
            stagedWrite: {
              __typename: "StagedWrite",
              id: variables.id,
              state,
              carried: false,
              family: "PUBLISH",
              canonicalProposal: "AA==",
              verifiedAct: null,
              record: null,
            },
          },
        });
      }),
    );
    return prepares;
  }

  const taken = async (ids: readonly string[]): Promise<WriteResult[]> =>
    ids.map((id) => ({ kind: "done", id, state: "RELAYING" }));

  async function signWords(signer: ReturnType<typeof fakeWriteSigner>, drafts: ComposeDraftStore = fakeDrafts()) {
    renderWithProviders(
      <ComposeWizard
        store={fakeIdentityStore({ keyOnDevice: true })}
        drafts={drafts}
        seals={createSealedDraftStore({ activeAccountId: () => "acct-1" })}
      />,
      { store: signedInStore(), writeSigner: signer },
    );
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "Low tide." } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId("wizard-sign"));
  }

  it("a signing that throws shows the no-answer line, and Retry asks the same signing", async () => {
    const prepares = counted();
    const signer = fakeWriteSigner({ sign: vi.fn(() => Promise.reject(full())), signAgain: vi.fn(taken) });
    await signWords(signer);

    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent(NO_ANSWER_LINE);
    fireEvent.click(screen.getByTestId("wizard-retry"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(signer.signAgain).toHaveBeenCalledWith(["w1"], expect.anything());
    expect(prepares.n).toBe(1);
  });

  it("a signing that throws leaves the header open", async () => {
    counted();
    const signer = fakeWriteSigner({ sign: vi.fn(() => Promise.reject(full())) });
    await signWords(signer);
    await waitFor(() => expect(signer.sign).toHaveBeenCalledOnce());
    await pause(300);
    fireEvent.click(screen.getByRole("button", { name: "Back a step" }));
    expect(await screen.findByTestId(byNode("composeDetails.title.input"))).toBeInTheDocument();
  });

  it("a signing asked again that throws keeps the signing for the next Retry", async () => {
    const prepares = counted();
    const signAgain = vi.fn(taken).mockImplementationOnce(() => Promise.reject(full()));
    const signer = fakeWriteSigner({
      signStaged: async (write) => ({ kind: "failed", id: write.id, cause: new Error("no answer") }),
      signAgain,
    });
    await signWords(signer);
    fireEvent.click(await screen.findByTestId("wizard-retry"));
    await waitFor(() => expect(signAgain).toHaveBeenCalledOnce());
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent(NO_ANSWER_LINE);
    fireEvent.click(screen.getByTestId("wizard-retry"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(signAgain).toHaveBeenCalledTimes(2);
    expect(prepares.n).toBe(1);
  });

  // The signer forgets its material AFTER the server has taken the approval,
  // and that too can throw: the post is out, and never reads as not sent
  // (ComposeSeal.md: "WHEN the signing is taken -> the post's own detail view
  // opens").
  it.each(["RELAYING", "LANDED"])("a signing that throws over a post that reads %s opens the post", async (state) => {
    const prepares = counted({ fate: () => state, parts: ["a", "b"] });
    const drafts = fakeDrafts();
    await signWords(fakeWriteSigner({ sign: vi.fn(() => Promise.reject(full())) }), drafts);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(screen.queryByTestId("wizard-transport-error")).toBeNull();
    expect(prepares.n).toBe(1);
    expect(drafts.held()).toBeNull();
  });

  it("a Retry that throws over a post that was taken opens the post", async () => {
    const prepares = counted({ fate: () => "RELAYING" });
    const signAgain = vi.fn(() => Promise.reject(full()));
    await signWords(
      fakeWriteSigner({
        signStaged: async (write) => ({ kind: "failed", id: write.id, cause: new Error("no answer") }),
        signAgain,
      }),
    );
    fireEvent.click(await screen.findByTestId("wizard-retry"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(signAgain).toHaveBeenCalledOnce();
    expect(prepares.n).toBe(1);
  });

  // The line stays wherever the whole batch is not known to be taken.
  it.each<[string, (id: string) => string | null]>([
    ["only one of its two writes reads taken", (id) => (id.endsWith("a") ? "RELAYING" : "AWAITING_PRE_SIGN")],
    ["its approval is unconfirmed", () => "APPROVAL_UNCONFIRMED"],
    ["the read gets no answer", () => null],
  ])("a signing that throws keeps the no-answer line where %s", async (_where, fate) => {
    const prepares = counted({ fate, parts: ["a", "b"] });
    await signWords(fakeWriteSigner({ sign: vi.fn(() => Promise.reject(full())) }));
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent(NO_ANSWER_LINE);
    expect(screen.getByTestId("wizard-retry")).toBeInTheDocument();
    expect(prepares.reads).toBeGreaterThan(0);
    expect(prepares.n).toBe(1);
    expect(push).not.toHaveBeenCalled();
  });

  /** A draft store that refuses the one save after the signing answered. */
  function refusingAfter(results: WriteResult[]) {
    let answered = false;
    const real = fakeDrafts();
    const drafts: ComposeDraftStore = {
      ...real,
      save: async (...args) => {
        if (answered) {
          answered = false;
          throw full();
        }
        await real.save(...args);
      },
    };
    const signer = fakeWriteSigner({
      sign: vi.fn(async () => {
        answered = true;
        return results;
      }),
    });
    return { drafts, signer };
  }

  it("a draft save that throws after a failed signing leaves the fault line standing", async () => {
    counted();
    const { drafts, signer } = refusingAfter([{ kind: "failed", id: "w1", cause: new TypeError("Failed to fetch") }]);
    await signWords(signer, drafts);
    await waitFor(() => expect(signer.sign).toHaveBeenCalledOnce());
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent(NO_ANSWER_LINE);
    expect(screen.getByTestId("wizard-retry")).toBeInTheDocument();
  });

  it("a draft save that throws after an expiry still raises the card and goes to the feed", async () => {
    counted();
    const { drafts, signer } = refusingAfter([
      { kind: "refused", id: "w1", errors: [{ code: "STAGED_WRITE_EXPIRED", message: "gone", field: null }] },
    ]);
    const before = expiredCardsOf("acct-1").length;
    await signWords(signer, drafts);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect(expiredCardsOf("acct-1")).toHaveLength(before + 1);
  });

  it("a post that was taken opens though its draft could not be cleared", async () => {
    counted();
    const drafts: ComposeDraftStore = { ...fakeDrafts(), clear: () => Promise.reject(full()) };
    await signWords(fakeWriteSigner(), drafts);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(screen.queryByTestId("wizard-transport-error")).toBeNull();
  });
});

// ComposeKeyAbsent.md:11: nothing is staged while the key is not on this
// device. A press that comes while the key read is still resolving waits for
// it: absent, the key notice stands and nothing was staged; present, the press
// stages once, as it came.
describe("a press before the key read answers", () => {
  function renderWithLateKey(keyed: boolean) {
    const base = fakeIdentityStore({ keyOnDevice: keyed });
    let answer: () => void = () => {};
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const store = { ...base, actorKey: async () => (await answered, base.actorKey()) };
    renderWithProviders(
      <ComposeWizard
        store={store}
        drafts={fakeDrafts()}
        seals={createSealedDraftStore({ activeAccountId: () => "acct-1" })}
      />,
      { store: signedInStore(), writeSigner: fakeWriteSigner() },
    );
    return answer;
  }

  async function pressSignEarly() {
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "words" } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    // The read has not answered: the commit stands as it always has.
    fireEvent.click(await screen.findByTestId("wizard-sign"));
  }

  function countPrepares() {
    const count = { n: 0 };
    server.use(
      gqlLink.mutation("PreparePost", () => {
        count.n += 1;
        return HttpResponse.json({ data: null, errors: [{ message: "down", extensions: { code: "INTERNAL" } }] });
      }),
    );
    return count;
  }

  it("compose_key_absent_md_11_an_early_press_stages_nothing_when_the_key_is_absent", async () => {
    const prepares = countPrepares();
    const answer = renderWithLateKey(false);
    await pressSignEarly();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(prepares.n).toBe(0);
    answer();
    expect(await screen.findByTestId("wizard-key-absent")).toBeInTheDocument();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(prepares.n).toBe(0);
  });

  it("compose_key_absent_md_11_an_early_press_with_the_key_present_stages_once_when_it_answers", async () => {
    const prepares = countPrepares();
    const answer = renderWithLateKey(true);
    await pressSignEarly();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(prepares.n).toBe(0);
    answer();
    await waitFor(() => expect(prepares.n).toBe(1));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(prepares.n).toBe(1);
  });

  // ComposeSeal.md:3, :5: the press has not answered while it waits for the
  // key, so the commit says it is under way and nothing under it changes.
  it.each([
    ["with nothing uploading", false],
    ["held behind an upload", true],
  ])("a press %s holds the seal while it waits for the key, and signs once", async (_when, uploads) => {
    const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    const prepares = countPrepares();
    let land: () => void = () => {};
    const landed = new Promise<void>((resolve) => {
      land = resolve;
    });
    server.use(
      gqlLink.mutation("UploadMedia", async () => {
        await landed;
        return HttpResponse.json({
          data: {
            uploadMedia: { __typename: "UploadMediaPayload", media: echoedMedia("m-held"), userErrors: [] },
          },
        });
      }),
    );
    const answer = renderWithLateKey(true);
    if (uploads) {
      const next = byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next");
      await pick(["one.jpg"]);
      fireEvent.click(await screen.findByTestId(next));
      fireEvent.click(screen.getByTestId(next));
      await screen.findByTestId(byNode("composeDetails.title.input"));
      fireEvent.click(screen.getByTestId(next));
      expect(await screen.findByTestId("wizard-seal-blocked")).toHaveTextContent(/^Uploading 0 of 1/);
      fireEvent.click(screen.getByTestId("wizard-sign"));
      land();
      await waitFor(() => expect(screen.queryByTestId("wizard-seal-blocked")).toBeNull());
    } else {
      await pressSignEarly();
    }
    await pause(300);
    expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Signing and publishing…");
    fireEvent.click(screen.getByRole("button", { name: "Back a step" }));
    await pause(50);
    expect(screen.queryByTestId(byNode("composeDetails.title.input"))).toBeNull();
    expect(prepares.n).toBe(0);
    answer();
    await waitFor(() => expect(prepares.n).toBe(1));
    await pause(50);
    expect(prepares.n).toBe(1);
  });
});

// A press that waits, for the uploads or for the key read, signs later what the
// seal showed as it was pressed: "still working … with nothing free to change"
// (NetworkError.md:11), and nobody is asked for a second press
// (ComposeSealUploading.md:19).
describe("a press that waits signs what the seal showed", () => {
  const WAITS = ["for the uploads", "for the key"] as const;
  type Wait = (typeof WAITS)[number] | "for nothing";
  type Sent = {
    title: string | null;
    license: { attribution: number; provenance: number };
    pDirected: number;
    sensitive: boolean;
  };

  const PUBLIC = { attribution: 0, provenance: 0 };
  const CREDIT = { attribution: 1, provenance: 0 };
  const NEXT = byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next");
  const TITLE = byNode("composeDetails.title.input");
  const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  function gate() {
    let open: () => void = () => {};
    const passed = new Promise<void>((resolve) => {
      open = resolve;
    });
    return { passed, open };
  }

  /** The account's default license, credit always, answered when the test says so. */
  function lateDefault() {
    const out = gate();
    server.use(
      gqlLink.query("DefaultLicense", async () => {
        await out.passed;
        return HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "u1",
              preferences: {
                __typename: "UserPreferences",
                defaultLicense: { __typename: "License", ...CREDIT },
              },
            },
          },
        });
      }),
    );
    return async () => {
      out.open();
      await pause(100);
    };
  }

  /** A composer whose press will wait, every post it asks to prepare, and the end of the wait. */
  function open(
    wait: Wait,
    {
      signer = fakeWriteSigner(),
      drafts = fakeDrafts(),
      refused = false,
    }: { signer?: ReturnType<typeof fakeWriteSigner>; drafts?: ComposeDraftStore; refused?: boolean } = {},
  ) {
    const out = gate();
    const sent: Sent[] = [];
    server.use(
      gqlLink.mutation("UploadMedia", async () => {
        await out.passed;
        return HttpResponse.json({
          data: {
            uploadMedia: {
              __typename: "UploadMediaPayload",
              media: refused ? null : echoedMedia("m-held"),
              userErrors: refused
                ? [{ __typename: "UserError", message: "no", code: "BAD_INPUT", field: null }]
                : [],
            },
          },
        });
      }),
      gqlLink.mutation("PreparePost", ({ variables }) => {
        sent.push(variables.input as Sent);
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
    const base = fakeIdentityStore({ keyOnDevice: true });
    renderWithProviders(
      <ComposeWizard
        store={wait === "for the key" ? { ...base, actorKey: async () => (await out.passed, base.actorKey()) } : base}
        drafts={drafts}
        seals={createSealedDraftStore({ activeAccountId: () => "acct-1" })}
      />,
      { store: signedInStore(), writeSigner: signer },
    );
    return { sent, end: out.open };
  }

  async function toSeal(wait: Wait) {
    if (wait === "for the uploads") {
      await pick(["one.jpg"]);
      fireEvent.click(await screen.findByTestId(NEXT));
    } else {
      fireEvent.click(await screen.findByTestId("wizard-to-words"));
      fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "Low tide." } });
    }
    fireEvent.click(screen.getByTestId(NEXT));
    await screen.findByTestId(TITLE);
    fireEvent.click(screen.getByTestId(NEXT));
    await screen.findByTestId("wizard-sign");
    // What a press waits on before it can wait: the bytes on their way.
    if (wait === "for the uploads") expect(screen.getByTestId("wizard-seal-blocked")).toHaveTextContent(/^Uploading 0 of 1/);
  }

  const tap = (id: string) => fireEvent.click(screen.getByTestId(id));
  const row = () => screen.getByTestId("wizard-open-license").parentElement!;
  /** A closed sheet stays in the page; only an open one takes a reader's press. */
  const standsOpen = (id: string) => screen.getByTestId(id).hasAttribute("open");

  describe("the account's default license", () => {
    it.each(WAITS)("landing while the press waits %s changes nothing the press signs", async (wait) => {
      const landDefault = lateDefault();
      const { sent, end } = open(wait);
      await toSeal(wait);
      expect(row()).toHaveTextContent("Public domain");
      tap("wizard-sign");
      await landDefault();
      end();
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0].license).toEqual(PUBLIC);
    });

    it.each(["while it signs", "once its fault line stands"])(
      "landing %s leaves Retry asking the same signing",
      async (when) => {
        const landDefault = lateDefault();
        const signing = gate();
        const signAgain = vi.fn(
          async (ids: readonly string[]): Promise<WriteResult[]> =>
            ids.map((id) => ({ kind: "done", id, state: "RELAYING" })),
        );
        const signer = fakeWriteSigner({
          sign: vi.fn(async (): Promise<WriteResult[]> => {
            await signing.passed;
            return [{ kind: "failed", id: "w1", cause: new Error("no answer") }];
          }),
          signAgain,
        });
        const { sent } = open("for nothing", { signer });
        await toSeal("for nothing");
        // The key read has answered: this press waits on nothing but its signing.
        await pause(50);
        tap("wizard-sign");
        await waitFor(() => expect(signer.sign).toHaveBeenCalledOnce());
        if (when === "while it signs") await landDefault();
        signing.open();
        await screen.findByTestId("wizard-retry");
        if (when !== "while it signs") await landDefault();
        expect(row()).toHaveTextContent("Public domain");
        tap("wizard-retry");
        await waitFor(() => expect(signAgain).toHaveBeenCalledOnce());
        expect(sent).toHaveLength(1);
      },
    );

    it("leaves public domain standing where the reader chose it in the sheet", async () => {
      const landDefault = lateDefault();
      const { sent } = open("for nothing");
      await toSeal("for nothing");
      tap("wizard-open-license");
      expect(standsOpen("wizard-license-sheet")).toBe(true);
      tap("wizard-license-done");
      await landDefault();
      expect(row()).toHaveTextContent("Public domain");
      tap("wizard-sign");
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0].license).toEqual(PUBLIC);
    });

    it("CONTROL: landing before the seal is seen, it seeds the post and is signed", async () => {
      const landDefault = lateDefault();
      const { sent } = open("for nothing");
      await landDefault();
      await toSeal("for nothing");
      expect(row()).toHaveTextContent("Credit always");
      tap("wizard-sign");
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0].license).toEqual(CREDIT);
    });

    it("CONTROL: a sheet opened and dismissed is no choice, and the default still seeds the post", async () => {
      const landDefault = lateDefault();
      open("for nothing");
      await toSeal("for nothing");
      tap("wizard-open-license");
      fireEvent(screen.getByTestId("wizard-license-sheet"), new Event("close"));
      await landDefault();
      expect(row()).toHaveTextContent("Credit always");
    });

    it("CONTROL: a draft taken up in public domain keeps it", async () => {
      const landDefault = lateDefault();
      open("for nothing", {
        drafts: fakeDrafts({ ...emptyWizard(), mode: "words", words: "Kept words.", step: "seal" }),
      });
      fireEvent.click(await screen.findByTestId("wizard-draft-continue"));
      await screen.findByTestId("wizard-sign");
      await landDefault();
      expect(row()).toHaveTextContent("Public domain");
    });
  });

  // Each fact's own action, pressed as the press begins to wait: where its
  // sheet opens, the reader changes the fact in it.
  const FACTS: readonly (readonly [string, () => void])[] = [
    [
      "Change",
      () => {
        tap("wizard-open-license");
        if (!standsOpen("wizard-license-sheet")) return;
        tap("wizard-license-attribution-1");
        tap("wizard-license-done");
      },
    ],
    [
      "Adjust",
      () => {
        tap("wizard-open-stance");
        if (!standsOpen("wizard-stance-pad")) return;
        fireEvent.keyDown(screen.getByTestId("wizard-stance-field-strip"), { key: "ArrowRight" });
        tap("wizard-stance-set");
      },
    ],
    [
      "Mark",
      () => {
        tap("wizard-open-sensitive");
        if (!standsOpen("wizard-sensitive-sheet")) return;
        tap("wizard-sensitive-done");
      },
    ],
  ];

  it.each(WAITS.flatMap((wait) => FACTS.map(([name, change]) => [wait, name, change] as const)))(
    "a press waiting %s is not signed with what %s set after it",
    async (wait, _name, change) => {
      const { sent, end } = open(wait);
      await toSeal(wait);
      tap("wizard-sign");
      change();
      end();
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]).toMatchObject({ license: PUBLIC, pDirected: DEFAULT_P_DIRECTED, sensitive: false });
    },
  );

  // ComposeSeal.md:67, :69: the details stage comes back only where Sign and
  // publish was not pressed.
  const WAYS_BACK: readonly (readonly [string, () => void])[] = [
    ["the header arrow", () => fireEvent.click(screen.getByRole("button", { name: "Back a step" }))],
    ["Back", () => tap("wizard-back")],
  ];

  it.each(WAITS.flatMap((wait) => WAYS_BACK.map(([name, back]) => [wait, name, back] as const)))(
    "a press waiting %s is not signed with what was typed after %s",
    async (wait, _name, back) => {
      const { sent, end } = open(wait);
      await toSeal(wait);
      tap("wizard-sign");
      back();
      const title = screen.queryByTestId(TITLE);
      if (title !== null) fireEvent.change(title, { target: { value: "Another title" } });
      end();
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0].title).toBeNull();
    },
  );

  it("CONTROL: once a failed upload drops the press, the facts and Back answer again", async () => {
    const { sent, end } = open("for the uploads", { refused: true });
    await toSeal("for the uploads");
    tap("wizard-sign");
    end();
    await waitFor(() => expect(screen.getByTestId("wizard-seal-blocked")).toHaveTextContent("One picture didn't upload."));
    tap("wizard-open-license");
    expect(standsOpen("wizard-license-sheet")).toBe(true);
    tap("wizard-license-done");
    tap("wizard-back");
    expect(await screen.findByTestId(TITLE)).toBeInTheDocument();
    expect(sent).toHaveLength(0);
  });
});

// The composer opens on what the device kept. A read of it that rejects says
// nothing of the draft: it is asked once more, and nothing is opened over it.
describe("a draft store that refuses the opening read", () => {
  const refused = () => new DOMException("blocked", "UnknownError");
  const kept: WizardState = { ...emptyWizard(), mode: "words", words: "Low tide." };

  it("is asked once more, and the kept draft is offered", async () => {
    const load = vi.fn(async (): Promise<WizardState | null> => kept).mockRejectedValueOnce(refused());
    render({ ...fakeDrafts(kept), load });
    expect(await screen.findByTestId("wizard-draft-card")).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("is asked no third time, and nothing opens or is saved over the draft", async () => {
    const load = vi.fn((): Promise<WizardState | null> => Promise.reject(refused()));
    const save = vi.fn(async () => {});
    render({ ...fakeDrafts(kept), load, save });
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 300)));
    expect(load).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("wizard-to-words")).toBeNull();
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });
});

// ComposeSeal.md:19, SealFaultRow.md, NetworkError.md:57: a cited post that
// never landed says so on its row at the seal, with Remove it and no Retry. The
// server refuses it BAD_INPUT at `references.<index>.target` (mutation.rs),
// never NOT_FOUND, so the row is told by the target: nothing answers for it.
describe("the compose seal — a cited post that never landed", () => {
  const WORDS = "This post didn't land, so it can't be cited.";

  async function toSealCiting() {
    searchParams = new URLSearchParams("reference=p-dead");
    render();
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "words" } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    await waitFor(() =>
      expect(screen.getByTestId(byNode("composeDetails.references.stagedReference", "1"))).toHaveTextContent(
        "@carol: On folding",
      ),
    );
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    fireEvent.click(await screen.findByTestId("wizard-sign"));
  }

  it("says_so_before_anything_is_staged_and_remove_it_readies_the_seal", async () => {
    let prepares = 0;
    server.use(
      citable("p-dead"),
      ...graphIdsWithout(() => ["p-dead"]),
      gqlLink.mutation("PreparePost", () => {
        prepares += 1;
        return HttpResponse.error();
      }),
    );
    await toSealCiting();
    const line = await screen.findByTestId("wizard-seal-references-fault");
    expect(line).toHaveTextContent(WORDS);
    expect(screen.queryByText("Retry")).toBeNull();
    expect(prepares).toBe(0);
    fireEvent.click(within(line).getByRole("button", { name: /Remove/ }));
    expect(screen.queryByText(WORDS)).toBeNull();
    expect(screen.getByTestId("wizard-sign")).not.toBeDisabled();
  });

  const refuses = gqlLink.mutation("PreparePost", () =>
    HttpResponse.json({
      data: {
        preparePost: {
          __typename: "PrepareContentPayload",
          node: null,
          writes: null,
          userErrors: [
            {
              __typename: "UserError",
              code: "BAD_INPUT",
              message: "no such reference target",
              field: ["references", "0", "target"],
            },
          ],
        },
      },
    }),
  );

  it("says_so_when_the_target_dies_before_the_prepare", async () => {
    let reads = 0;
    server.use(citable("p-dead"), ...graphIdsWithout(() => (++reads > 1 ? ["p-dead"] : [])), refuses);
    await toSealCiting();
    expect(await screen.findByTestId("wizard-seal-references-fault")).toHaveTextContent(WORDS);
  });

  // SealFaultBug.md's side of the same code: the target still answers.
  it("keeps_the_bugs_notice_when_the_refused_target_still_answers", async () => {
    server.use(citable("p-dead"), refuses);
    await toSealCiting();
    expect(await screen.findByText("This shouldn't have happened")).toBeInTheDocument();
    expect(screen.queryByText(WORDS)).toBeNull();
  });
});

describe("the compose seal — a rate limit at the prepare", () => {
  // copy-voice, *Faults by code*, `RATE_LIMITED`: "What is not a retry reads"
  // the limit's line, in place, and "The submit stays." The server refuses a
  // prepare past the account's limit on the errors array (attempts.rs).
  it.each([
    ["on the errors array", { data: null, errors: [{ message: "slow down", extensions: { code: "RATE_LIMITED" } }] }],
    [
      "in the payload",
      {
        data: {
          preparePost: {
            __typename: "PrepareContentPayload",
            node: null,
            writes: null,
            userErrors: [{ __typename: "UserError", code: "RATE_LIMITED", message: "slow down", field: null }],
          },
        },
      },
    ],
  ])("reads_the_limit_above_the_commit_that_stays_%s", async (_where, answer) => {
    let prepares = 0;
    server.use(gqlLink.mutation("PreparePost", () => ((prepares += 1), HttpResponse.json(answer))));
    const drafts = fakeDrafts();
    render(drafts);
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "words" } });
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    await screen.findByTestId(byNode("composeDetails.title.input"));
    fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));
    push.mockClear();
    fireEvent.click(await screen.findByTestId("wizard-sign"));
    await waitFor(() => expect(prepares).toBe(1));
    await waitFor(() =>
      expect(document.body).toHaveTextContent(/Limit reached for now|This shouldn't have happened|didn't (send|go through)/),
    );
    expect(screen.queryByText("This shouldn't have happened")).toBeNull();
    const line = screen.getByText("Limit reached for now. Try again in a little while.");
    expect(line).toHaveAttribute("role", "alert");
    const commit = screen.getByTestId("wizard-sign");
    expect(commit).toHaveTextContent("Sign and publish");
    expect(commit).not.toBeDisabled();
    expect(line.nextElementSibling).toBe(commit);
    expect(screen.queryByText("Retry")).toBeNull();
    expect(screen.queryByText("You've reached the signing limit")).toBeNull();
    expect(push).not.toHaveBeenCalled();
    await waitFor(() => expect(drafts.held()?.words).toBe("words"));
    // The commit asks again, and the line stands only over its own press.
    fireEvent.click(commit);
    await waitFor(() => expect(prepares).toBe(2));
  });
});
