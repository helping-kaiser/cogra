import { CombinedGraphQLErrors } from "@apollo/client/errors";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTokenStore } from "@/lib/session/token-store";
import {
  DEFAULT_STANCE_INPUT_MODE,
  writeStanceInputMode,
  type StanceInputMode,
} from "@/lib/stance/input-mode";
import type { Outcome } from "@/lib/api/outcome";
import { closeKeptBatchSeal, resetKeptBatchForTests, signKeptBatch } from "@/lib/stance/kept-batch";
import { keepPick, listKeptPicks } from "@/lib/stance/kept-picks";
import { KeptPicksNavigation } from "@/lib/stance/kept-picks-route";
import { markSettling } from "@/lib/stance/settling";
import { ORIGIN, TAP_DEFAULT } from "@/lib/stance/model";
import { KNOB_TRAVEL_INSET_PX } from "@/lib/stance/pad-geometry";
import { writeStanceTaught } from "@/lib/stance/stance-coach";
import type { StanceCommit, StanceTargetRef } from "@/lib/stance/stance-data";
import { createStubStanceData, type StubStanceOptions } from "@/lib/stance/stub-stance-data";
import { raisedLayersForTests } from "@/lib/ui2/covering-layer";
import { declared } from "@/test/css";
import { forgetTheLostLock, KEY_GONE_LAW, loseTheLock } from "@/test/key-gone";
import { renderWithProviders } from "@/test/providers";
import { CarriedSnackbar } from "./carried-snackbar";
import { SHIELD_TEST_ID } from "./outside-press";
import type { RowLineState } from "./row-line";
import { PAD_PARK_INSET_PX, PadParkingProvider } from "./pad-parking";
import { NO_STANDING_LABEL, SEVERED_LABEL } from "./stance-readout";
import { LONG_PRESS_MS, SETTING_AFTER_MS, StanceControl } from "./stance-control";
import { AFFINITY_AXES, formatStancePair, type StanceAxes } from "./stance-format";

const TARGET: StanceTargetRef = { id: "post-1", kind: "post", label: "this post" };
const PREFIX = "stance-post-1";
/** The square the drag happens on — the master field, inside its gutters. */
const FIELD_ID = `${PREFIX}-field-square`;

/** A topic target, for the disconnect-family tests (copy-voice.md "the
 * topic disconnects"). */
const TOPIC_TARGET: StanceTargetRef = { id: "saltmaps", kind: "topic", label: "#saltmaps" };

/**
 * The 200×200 field the geometry tests use. `hold()` puts the pointer
 * down at (0, 0), so a pointer position below IS the travel from the
 * drag's origin, and HALF of the knob's travel is a full unit.
 */
const FIELD = 200;
const HALF = FIELD / 2 - KNOB_TRAVEL_INSET_PX;

const BUTTON_BOX = { width: 120, height: 48 };

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "u1" });
  return store;
}

/** The gesture has been met, so a tap acts rather than teaching (§8.7). */
function alreadyTaught() {
  writeStanceTaught();
}

/** Where a kept pick's anchor sent the reader (`useOpenKeptPicks`). */
const navigated: string[] = [];

function mount(
  options: StubStanceOptions = {},
  {
    signedIn = true,
    target = TARGET,
    axes,
    barBeneath = false,
    mode = "pad",
    overMedia = false,
    onLine,
    reader,
    vouchesIn = false,
  }: {
    /** What the session's account read answered (`reader-state.ts`). */
    reader?: "APPLICANT" | "MEMBER";
    vouchesIn?: boolean;
    signedIn?: boolean;
    target?: StanceTargetRef;
    axes?: StanceAxes;
    barBeneath?: boolean;
    mode?: StanceInputMode;
    overMedia?: boolean;
    onLine?: (line: RowLineState | null) => void;
  } = {},
) {
  if (mode !== "pad") writeStanceInputMode("u1", mode);
  const data = createStubStanceData(options);
  renderWithProviders(
    <KeptPicksNavigation navigate={(href) => navigated.push(href)}>
      <PadParkingProvider value={barBeneath}>
        <StanceControl
          target={target}
          testIdPrefix={PREFIX}
          axes={axes}
          overMedia={overMedia}
          onLine={onLine}
          vouchesIn={vouchesIn}
        />
      </PadParkingProvider>
      <CarriedSnackbar />
    </KeptPicksNavigation>,
    {
      store: signedIn ? signedInStore() : createTokenStore(),
      stanceData: data,
      reader,
    },
  );
  return data;
}

const control = () => screen.getByTestId(PREFIX);

/**
 * The hold's ring stands CLOSED around the face (RowSigning.md:5): drawn
 * whole — no dash left to fill — and still, never filling again.
 */
function expectClosedRing() {
  const ring = screen.getByTestId(`${PREFIX}-hold-ring`);
  const circle = ring.querySelector("circle");
  expect(circle).toHaveAttribute("stroke-dashoffset", "0");
  expect(ring.querySelector("animate")).toBeNull();
}

/** Rebuilds the target prop on every render, the way the real hosts do. */
function Host() {
  const [, setTick] = useState(0);
  return (
    <>
      <button type="button" data-testid="host-rerender" onClick={() => setTick((t) => t + 1)} />
      <StanceControl
        target={{ id: "post-1", kind: "post", label: "this post" }}
        testIdPrefix={PREFIX}
      />
    </>
  );
}

/**
 * The clock moves `ms`, and the custody the kept picks live in (IndexedDB,
 * which answers on the REAL `setImmediate` — see the fake-timer set below) is
 * given a few real turns to answer.
 */
async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
    for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(0);
  });
}

/**
 * The tap — down, up, and the browser's click — which opens the pad and
 * stages nothing (stance-control.md "The gesture").
 */
async function openPad() {
  await act(async () => {
    fireEvent.pointerDown(control(), { pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerUp(control(), { pointerId: 1 });
    fireEvent.click(control());
  });
}

/**
 * Press and hold past the threshold, then lift — the browser's click for
 * that press included. The hold signs the low default; the lift and its
 * click must do nothing more.
 */
async function hold() {
  fireEvent.pointerDown(control(), { pointerId: 1, clientX: 0, clientY: 0 });
  await settle(LONG_PRESS_MS + 1);
  await act(async () => {
    fireEvent.pointerUp(control(), { pointerId: 1 });
    fireEvent.click(control());
  });
  await settle();
}

/** Whether a drag on the open pad's field is under way. */
let dragging = false;

/**
 * Moves the knob by dragging the open pad's field. The first move puts
 * the thumb down at (0, 0), so a position below IS the travel from where
 * the drag began — and the drag builds on the pick already standing,
 * which on a fresh pad is the default (+0.10, +0.10).
 */
function moveKnob(clientX: number, clientY: number) {
  const field = screen.getByTestId(FIELD_ID);
  if (!dragging) {
    fireEvent.pointerDown(field, { pointerId: 1, clientX: 0, clientY: 0 });
    dragging = true;
  }
  fireEvent.pointerMove(field, { pointerId: 1, clientX, clientY });
}

/** The release, which parks rather than committing (§8.3). */
async function release() {
  await act(async () => {
    fireEvent.pointerUp(screen.getByTestId(FIELD_ID), { pointerId: 1 });
  });
  dragging = false;
}

/** The explicit commit — the only thing on the pad that signs (§8.3). */
async function pressSet() {
  await act(async () => {
    fireEvent.click(screen.getByTestId(`${PREFIX}-set`));
  });
}

/** Drag, let go, and sign — the whole considered gesture. */
async function dragAndSet(clientX: number, clientY: number) {
  layOutPad();
  moveKnob(clientX, clientY);
  await settle();
  await release();
  await pressSet();
}

/**
 * jsdom lays nothing out, so every box the control measures is stubbed by
 * test id. The stub is on the prototype because the pad measures itself
 * in a layout effect, before a test could reach the node to patch it.
 */
type Box = { left?: number; top?: number; width: number; height: number };
const stubbedBoxes = new Map<string, Box>();
const realRect = Element.prototype.getBoundingClientRect;

function stubBox(testId: string, box: Box) {
  stubbedBoxes.set(testId, box);
}

Element.prototype.getBoundingClientRect = function getBoundingClientRect(this: Element): DOMRect {
  const testId = (this as HTMLElement).dataset?.testid;
  const box = testId === undefined ? undefined : stubbedBoxes.get(testId);
  if (box === undefined) return realRect.call(this);
  const left = box.left ?? 0;
  const top = box.top ?? 0;
  return {
    left,
    top,
    width: box.width,
    height: box.height,
    right: left + box.width,
    bottom: top + box.height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
};

function setViewport(width: number, height: number) {
  Object.defineProperty(window, "innerWidth", { value: width, configurable: true, writable: true });
  Object.defineProperty(window, "innerHeight", {
    value: height,
    configurable: true,
    writable: true,
  });
}

/** Lay the field out at the size the geometry assertions assume. */
function layOutPad() {
  stubBox(FIELD_ID, { width: FIELD, height: FIELD });
  return screen.getByTestId(FIELD_ID);
}

const knob = () => screen.getByTestId(`${PREFIX}-field-knob`);
const percent = (value: string) => Number(value.replace("%", ""));

beforeEach(() => {
  window.localStorage.clear();
  navigated.length = 0;
  stubbedBoxes.clear();
  dragging = false;
  setViewport(1024, 768);
  stubBox(PREFIX, { left: 400, top: 500, ...BUTTON_BOX });
  stubBox(FIELD_ID, { width: FIELD, height: FIELD });
  // Every clock but `setImmediate`: fake-indexeddb answers on it, and a faked
  // one leaves the kept picks' custody waiting forever.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the stance control at rest", () => {
  it("offers an opinion where the viewer holds none, by name and never by a drawn word", async () => {
    // StanceControl.prompt.md: no opinion yet is the muted face, "never a
    // bare word"; the accessible name says what the face is for.
    mount();
    await settle();
    expect(control()).not.toHaveTextContent(NO_STANDING_LABEL);
    expect(control()).toHaveAccessibleName("Give your opinion on this post");
  });

  it("waits as a muted, translucent face rather than a bare word", async () => {
    // §8.3: "a viewer without one sees a muted, translucent face — the
    // same control at rest, visibly waiting to be given a value — never
    // a bare word." The face is 🫥, outside the table and distinct from
    // the shrug a zero standing owns (Q42, Android parity).
    mount();
    await settle();
    const affordance = screen.getByTestId(`${PREFIX}-resting-face`);
    expect(affordance).toHaveTextContent("🫥");
    expect(affordance).not.toHaveTextContent("🤷");
    expect(affordance.className).toContain("opacity-40");
    expect(affordance.className).toContain("grayscale");
  });

  it("draws a line face in the host's ink on an empty face (the vouch card)", async () => {
    // stance-control.md, jakob 2026-10-14: the card's unset state is the line
    // face, `sentiment_neutral`, in the ink the host hands — never the 🫥,
    // whose fixed pale greys cannot read on the card's ground — and at full
    // opacity: the line face carries no muting of its own.
    const data = createStubStanceData({});
    renderWithProviders(
      <StanceControl
        target={TARGET}
        testIdPrefix={PREFIX}
        lineFaceInk="var(--on-tertiary-container)"
      />,
      { store: signedInStore(), stanceData: data },
    );
    await settle();
    const face = screen.getByTestId(`${PREFIX}-resting-face`);
    expect(face).not.toHaveTextContent("🫥");
    expect(face.style.color).toBe("var(--on-tertiary-container)");
    expect(face.className).not.toContain("opacity-40");
    expect(face.className).not.toContain("grayscale");
    const glyph = face.querySelector("svg");
    expect(glyph).not.toBeNull();
    expect(glyph?.querySelectorAll("path")).toHaveLength(4);
    // The accessible name is the muted face's own, unchanged.
    expect(screen.getByTestId(PREFIX)).toHaveAttribute(
      "aria-label",
      `Give your opinion on ${TARGET.label}`,
    );
  });

  it("keeps a set stance's own emoji even where the host hands a line-face ink", async () => {
    const data = createStubStanceData({
      seed: { "post-1": { records: [{ pDirected: 0.55, pInterest: 0.2 }] } },
    });
    renderWithProviders(
      <StanceControl
        target={TARGET}
        testIdPrefix={PREFIX}
        lineFaceInk="var(--on-tertiary-container)"
      />,
      { store: signedInStore(), stanceData: data },
    );
    await settle();
    const face = screen.getByTestId(`${PREFIX}-resting-face`);
    expect(face).toHaveTextContent("😊");
    expect(face.querySelector("svg")).toBeNull();
  });

  it("drops the muting the moment there is a standing to show", async () => {
    mount({ seed: { "post-1": { records: [{ pDirected: 0.55, pInterest: 0.2 }] } } });
    await settle();
    const face = screen.getByTestId(`${PREFIX}-resting-face`);
    expect(face).toHaveTextContent("😊");
    expect(face.className).not.toContain("opacity-40");
  });

  it("shrugs at a standing of exactly nothing rather than borrowing a face", async () => {
    // §8.4: the zero bundle is the absence of a feeling, and the table's
    // nearest neighbour at the origin is "🙂 Nice" — a lie. A bundle
    // folding two records that cancel is a real standing, not an absent
    // one, so it takes the shrug and the severed wording.
    mount({
      seed: {
        "post-1": {
          records: [
            { pDirected: 0.5, pInterest: 0.5 },
            { pDirected: -0.5, pInterest: -0.5 },
          ],
        },
      },
    });
    await settle();
    // The shrug, not the resting face: this bundle exists and came to
    // nothing, which is not the same as never having been given anything.
    expect(screen.getByTestId(`${PREFIX}-resting-face`)).toHaveTextContent("🤷");
    expect(control()).not.toHaveTextContent("Nice");
    // The word is the accessible name's, never drawn (StanceControl.prompt.md).
    expect(control()).not.toHaveTextContent(SEVERED_LABEL);
    expect(control()).toHaveAccessibleName(/Walked back, \+0\.00 \/ \+0\.00/);
  });

  it("wears the face, with the exact pair as the geek reading, and never the words", async () => {
    // StanceControl.prompt.md: "At rest it shows the current opinion — the
    // face, with the exact pair beside it in a `cg-exact` span that paints
    // only in geek mode. … The anchor's words are not drawn beside it."
    mount({ seed: { "post-1": { records: [{ pDirected: 0.55, pInterest: 0.2 }] } } });
    await settle();
    expect(control()).toHaveTextContent("😊");
    expect(control()).not.toHaveTextContent("Like this");
    const exact = screen.getByTestId(`${PREFIX}-resting-exact`);
    expect(exact).toHaveTextContent("+0.55 / +0.20");
    expect(exact.className).toContain("cg-exact");
    // The words ride the accessible name, in both modes (§10).
    expect(control()).toHaveAccessibleName(/Like this, \+0\.55 \/ \+0\.20/);
  });

  it("puts the opinion in the accessible name, numbers included, minus as U+2212", async () => {
    mount({ seed: { "post-1": { records: [{ pDirected: -0.55, pInterest: 0.25 }] } } });
    await settle();
    expect(control()).toHaveAccessibleName(
      "Your opinion on this post: Don't like this, −0.55 / +0.25. Press and hold to add a positive one.",
    );
  });

  it("shows no numbers where there is no standing to number", async () => {
    mount();
    await settle();
    expect(screen.queryByTestId(`${PREFIX}-resting-exact`)).toBeNull();
  });

  it("keeps the resting target at the 48px minimum", async () => {
    mount();
    await settle();
    expect(control().className).toContain("min-h-12");
    expect(control().className).toContain("min-w-12");
  });

  // THE WIDE ANCHOR (StanceControl.jsx `wide`; ProfileHeader.jsx): the row's
  // one action on a profile, stretched in the outline button's clothes, its
  // words drawn beside the face only while there is no pair to show.
  it("wears the wide anchor's outline and words where the profile asks for it", async () => {
    renderWithProviders(<StanceControl target={TARGET} testIdPrefix={PREFIX} wide />, {
      store: signedInStore(),
      stanceData: createStubStanceData({}),
    });
    await settle();
    expect(control().className).toContain("flex-1");
    expect(control().className).toContain("border-outline");
    expect(control().className).toContain("min-h-10");
    expect(screen.getByTestId(`${PREFIX}-words`)).toHaveTextContent("Your opinion");
    // The words are drawn, never a second name.
    expect(control()).toHaveAccessibleName("Give your opinion on this post");
  });

  it("drops the wide anchor's words once there is a pair to show", async () => {
    renderWithProviders(<StanceControl target={TARGET} testIdPrefix={PREFIX} wide />, {
      store: signedInStore(),
      stanceData: createStubStanceData({ seed: { "post-1": { records: [{ pDirected: 0.55, pInterest: 0.2 }] } } }),
    });
    await settle();
    expect(screen.queryByTestId(`${PREFIX}-words`)).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-resting-exact`)).toHaveTextContent("+0.55 / +0.20");
  });

  // THE VANTAGE LAW (stance-control.md, *A guest's view*, jakob 2026-10-13/14;
  // readme §13; TagPage.md:57-59, ProfileOther.md:51-53).
  describe("a guest's wide anchor names the borrowed view", () => {
    const words = () => screen.getByTestId(`${PREFIX}-words`);
    const guestWide = async (options: StubStanceOptions = {}) => {
      renderWithProviders(<StanceControl target={TARGET} testIdPrefix={PREFIX} wide />, {
        stanceData: createStubStanceData(options),
      });
      await settle();
    };

    it("stance_control_md_116_a_guest_reads_the_viewpoints_name_never_your_opinion", async () => {
      await guestWide({ borrowedView: "genesismod" });
      expect(words()).toHaveTextContent("@genesismod's opinion");
      expect(control()).not.toHaveTextContent("Your opinion");
      // Beside the hollow face.
      expect(screen.getByTestId(`${PREFIX}-resting-face`)).toHaveTextContent("🫥");
    });

    it("stance_control_md_116_the_name_comes_from_the_borrowed_view_never_a_fixed_one", async () => {
      await guestWide({ borrowedView: "mira" });
      expect(words()).toHaveTextContent("@mira's opinion");
      expect(control()).toHaveAccessibleName("@mira's opinion on this post");
    });

    it("stance_control_md_116_the_handle_truncates_before_its_s_opinion_which_stays_whole", async () => {
      await guestWide({ borrowedView: "genesismod" });
      const handle = screen.getByTestId(`${PREFIX}-words-handle`);
      const suffix = screen.getByTestId(`${PREFIX}-words-suffix`);
      expect(handle).toHaveTextContent(/^@genesismod$/);
      expect(suffix).toHaveTextContent(/^'s opinion$/);
      // The handle is the one part that gives: it shrinks and ellipsizes…
      expect(handle.className).toContain("truncate");
      expect(handle.className).toContain("min-w-0");
      // …and the suffix never does, so the words always name whose view it is.
      expect(suffix.className).toContain("flex-none");
      expect(words().className).toContain("min-w-0");
      // The row stays one line.
      expect(words().className).toContain("whitespace-nowrap");
    });

    it("stance_control_md_118_the_ellipsis_is_print_only_the_accessible_name_keeps_the_full_handle", async () => {
      const long = "genesismoderator_of_the_whole_graph";
      await guestWide({ borrowedView: long });
      expect(control()).toHaveAccessibleName(`@${long}'s opinion on this post`);
      // Drawn, never a second name.
      expect(words()).toHaveAttribute("aria-hidden", "true");
    });

    it("a_read_that_names_nobody_draws_the_face_alone_never_your_opinion", async () => {
      await guestWide({ borrowedView: null });
      expect(screen.queryByTestId(`${PREFIX}-words`)).toBeNull();
      expect(control()).not.toHaveTextContent("Your opinion");
    });

    it("a_server_render_draws_no_words_until_the_reader_is_known", async () => {
      renderWithProviders(<StanceControl target={TARGET} testIdPrefix={PREFIX} wide />, {
        stanceData: createStubStanceData({ borrowedView: "genesismod" }),
        hydrate: true,
      });
      // The first commit reads the session's server snapshot (`resolving`).
      expect(screen.queryByText("Your opinion")).toBeNull();
      await settle();
      expect(words()).toHaveTextContent("@genesismod's opinion");
    });

    it("a_signed_in_readers_wide_anchor_keeps_your_opinion_whoever_their_feed_borrows", async () => {
      renderWithProviders(<StanceControl target={TARGET} testIdPrefix={PREFIX} wide />, {
        store: signedInStore(),
        stanceData: createStubStanceData({ borrowedView: "genesismod" }),
      });
      await settle();
      expect(words()).toHaveTextContent(/^Your opinion$/);
      expect(control()).toHaveAccessibleName("Give your opinion on this post");
    });

    it("a_guests_narrow_anchor_draws_no_words", async () => {
      renderWithProviders(<StanceControl target={TARGET} testIdPrefix={PREFIX} />, {
        stanceData: createStubStanceData({ borrowedView: "genesismod" }),
      });
      await settle();
      expect(screen.queryByTestId(`${PREFIX}-words`)).toBeNull();
    });
  });

  it("keeps the standing it has when a re-read faults", async () => {
    const data = mount({ seed: { "post-1": { records: [{ pDirected: 0.55, pInterest: 0.2 }] } } });
    await settle();
    const offline = createStubStanceData({ offline: true });
    data.bundle = offline.bundle;
    alreadyTaught();
    await hold();
    await settle();
    // A transient read fault must not blank a standing that is known.
    expect(control()).toHaveAccessibleName(/Like this/);
  });
});

describe("teaching the gesture", () => {
  // copy-voice "The first-ever pad's coaching stands behind its ?" (jakob
  // 2026-11-12; VouchBackPad.md:15): the account's first open ever says only
  // `Nothing is signed until Set.`; it closes with the pad and never shows
  // again. The shortcut is said in the vouch-back pad's "?".

  it("teaches on the first open ever, inside the pad, and stages nothing", async () => {
    const data = mount();
    await settle();
    await openPad();
    const pad = screen.getByTestId(`${PREFIX}-pad`);
    expect(pad).toContainElement(screen.getByTestId(`${PREFIX}-coaching`));
    expect(data.sent).toEqual([]);
    expect(screen.queryByTestId(`${PREFIX}-signed`)).toBeNull();
  });

  it("says only that nothing is signed until Set — never the shortcut, on the pad", async () => {
    mount();
    await settle();
    await openPad();
    const coaching = screen.getByTestId(`${PREFIX}-coaching`);
    expect(coaching.textContent).toBe("Nothing is signed until Set.");
    const pad = screen.getByTestId(`${PREFIX}-pad`);
    expect(pad).not.toHaveTextContent("Later, tap the small face");
    expect(pad).not.toHaveTextContent("Prefer sliders or exact numbers?");
  });

  it("never teaches twice: the lines close with the pad", async () => {
    const data = mount();
    await settle();
    await openPad();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-cancel`));
    });
    await openPad();
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
    expect(screen.queryByTestId(`${PREFIX}-coaching`)).toBeNull();
    expect(data.sent).toEqual([]);
  });

  it("stays as long as its pad does rather than timing out", async () => {
    mount();
    await settle();
    await openPad();
    await settle(60_000);
    expect(screen.getByTestId(`${PREFIX}-coaching`)).toBeInTheDocument();
    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    expect(screen.queryByTestId(`${PREFIX}-coaching`)).toBeNull();
  });

  it("is not spent by a hold, which opens nothing to teach in", async () => {
    const data = mount();
    await settle();
    await hold();
    expect(data.sent).toHaveLength(1);
    await openPad();
    expect(screen.getByTestId(`${PREFIX}-coaching`)).toBeInTheDocument();
  });

  it("is spent by a first open of the alternates, which carry no lines", async () => {
    mount();
    await settle();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-choose`));
    });
    expect(screen.queryByTestId(`${PREFIX}-coaching`)).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByTestId("stance-alt-cancel"));
    });
    await openPad();
    expect(screen.queryByTestId(`${PREFIX}-coaching`)).toBeNull();
  });

  it("speaks between the field and the landing line, where the pad parks", async () => {
    mount();
    await settle();
    await openPad();
    const coaching = screen.getByTestId(`${PREFIX}-coaching`);
    const field = screen.getByTestId(FIELD_ID);
    const landing = screen.getByTestId(`${PREFIX}-landing`);
    expect(field.compareDocumentPosition(coaching) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(coaching.compareDocumentPosition(landing) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("does not teach an anonymous reader, who is asked to join instead", async () => {
    const data = mount({}, { signedIn: false });
    await settle();
    await openPad();
    expect(screen.getByTestId("join-prompt")).toBeInTheDocument();
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-coaching`)).toBeNull();
    expect(data.sent).toEqual([]);
  });
});

describe("the tap", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  it("opens the pad and stages nothing", async () => {
    const data = mount({ seed: { "post-1": { records: [{ pDirected: 0.4, pInterest: -0.2 }] } } });
    await settle();
    await openPad();
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
    await settle(60_000);
    expect(data.sent).toEqual([]);
    expect(screen.queryByTestId(`${PREFIX}-signed`)).toBeNull();
    // The resting target still wears what was there before.
    expect(screen.getByTestId(`${PREFIX}-resting-exact`)).toHaveTextContent("+0.40 / −0.20");
  });

  it("opens the pad from a keyboard press too, which is a click without a pointer", async () => {
    const data = mount();
    await settle();
    await act(async () => {
      fireEvent.click(control());
    });
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
    expect(data.sent).toEqual([]);
  });

  it("opens even after a hold whose lift never became a click", async () => {
    // A long press can end without the browser's click — the platform
    // swallows it — and the swallow the hold armed must not eat the
    // next tap.
    const data = mount();
    await settle();
    fireEvent.pointerDown(control(), { pointerId: 1, clientX: 0, clientY: 0 });
    await settle(LONG_PRESS_MS + 1);
    await act(async () => {
      fireEvent.pointerUp(control(), { pointerId: 1 });
    });
    await settle();
    expect(data.sent).toHaveLength(1);
    await openPad();
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
  });
});

describe("the hold", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  it("commits the low default verbatim — no delta against the bundle", async () => {
    // A history is present, so a client that folded anything into the
    // written value would send something other than the default.
    const data = mount({ seed: { "post-1": { records: [{ pDirected: 0.4, pInterest: -0.2 }] } } });
    await settle();
    await hold();
    expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
  });

  it("opens nothing — neither during the hold nor on the lift after it", async () => {
    const data = mount();
    await settle();
    fireEvent.pointerDown(control(), { pointerId: 1, clientX: 0, clientY: 0 });
    await settle(LONG_PRESS_MS + 1);
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    await act(async () => {
      fireEvent.pointerUp(control(), { pointerId: 1 });
      fireEvent.click(control());
    });
    await settle();
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-scrim`)).toBeNull();
    expect(data.sent).toHaveLength(1);
  });

  it("goes inert at the hold, so a second press in the signature's gap arms nothing", async () => {
    // stance-control.md "Confirmation": the anchor goes inert at the
    // hold. The projection is held open here, so the gap is observable.
    const data = mount();
    await settle();
    const project = data.project;
    const held: (() => void)[] = [];
    data.project = (target, pick) =>
      new Promise((resolve) => {
        held.push(() => resolve(project(target, pick)));
      });
    await hold();
    fireEvent.pointerDown(control(), { pointerId: 1, clientX: 0, clientY: 0 });
    await settle(LONG_PRESS_MS + 1);
    await act(async () => {
      for (const open of held) open();
    });
    await settle();
    expect(data.sent).toHaveLength(1);
  });

  it("does not sign a press lifted before the threshold — that is a tap", async () => {
    const data = mount();
    await settle();
    fireEvent.pointerDown(control(), { pointerId: 1, clientX: 0, clientY: 0 });
    await settle(LONG_PRESS_MS - 50);
    await act(async () => {
      fireEvent.pointerUp(control(), { pointerId: 1 });
    });
    await settle(LONG_PRESS_MS * 4);
    expect(data.sent).toEqual([]);
  });

  it("does not sign a press that slid off the face before the threshold", async () => {
    // The target sits at (400, 500), 120×48. A thumb that travels off it
    // has stopped holding it, whatever it does afterwards.
    const data = mount();
    await settle();
    fireEvent.pointerDown(control(), { pointerId: 1, clientX: 420, clientY: 520 });
    fireEvent.pointerMove(control(), { pointerId: 1, clientX: 420, clientY: 300 });
    await settle(LONG_PRESS_MS * 4);
    expect(data.sent).toEqual([]);
  });

  it("still signs a hold whose thumb wobbles on the face", async () => {
    const data = mount();
    await settle();
    fireEvent.pointerDown(control(), { pointerId: 1, clientX: 420, clientY: 520 });
    fireEvent.pointerMove(control(), { pointerId: 1, clientX: 424, clientY: 523 });
    await settle(LONG_PRESS_MS + 1);
    expect(data.sent).toHaveLength(1);
  });

  it("moves the resting target to the pending-inclusive fold at once", async () => {
    // §8.3: the answer is visible before the record lands. The number is
    // the fold's projection, never arithmetic done in the control.
    const data = mount({ seed: { "post-1": { records: [{ pDirected: 0.45, pInterest: 0.1 }] } } });
    await settle();
    expect(screen.getByTestId(`${PREFIX}-resting-exact`)).toHaveTextContent("+0.45 / +0.10");
    await hold();
    expect(screen.getByTestId(`${PREFIX}-resting-exact`)).toHaveTextContent("+0.55 / +0.20");
    expect(control()).toHaveTextContent("😊");
    expect(data.sent).toHaveLength(1);
  });

  it("never moves the face before the signature is taken (RowSigning.md)", async () => {
    const data = mount({ seed: { "post-1": { records: [{ pDirected: 0.45, pInterest: 0.1 }] } } });
    await settle();
    const commit = data.commit;
    const held: (() => void)[] = [];
    data.commit = (target, pick) =>
      new Promise((resolve) => {
        held.push(() => resolve(commit(target, pick)));
      });
    fireEvent.pointerDown(control(), { pointerId: 1, clientX: 0, clientY: 0 });
    await settle(LONG_PRESS_MS + 1);
    expect(screen.getByTestId(`${PREFIX}-resting-exact`)).toHaveTextContent("+0.45 / +0.10");
    await act(async () => {
      for (const open of held) open();
    });
    await settle();
    expect(screen.getByTestId(`${PREFIX}-resting-exact`)).toHaveTextContent("+0.55 / +0.20");
  });

  // KeptPicksSeal.md:63: the kept picks' seal closed while its batch signs —
  // "each target's wait is carried by the closed ring around its face,
  // Signing… spoken from a visually hidden status and never drawn … AND NEVER
  // a line stands under a face for the wait".
  it("closes the ring and speaks Signing… unseen while a kept batch holding this target signs after its seal closed", async () => {
    resetKeptBatchForTests();
    mount();
    await settle();
    let answer: (outcome: Outcome<StanceCommit>) => void = () => {};
    const commit = () => new Promise<Outcome<StanceCommit>>((resolve) => (answer = resolve));
    await act(async () => {
      void signKeptBatch(commit, [{ target: { kind: "post", id: "post-1" }, pick: TAP_DEFAULT }]);
    });
    // The open seal carries its own wait.
    expect(screen.queryByTestId(`${PREFIX}-row-line`)).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-hold-ring`)).toBeNull();
    act(() => closeKeptBatchSeal());
    expect(screen.queryByTestId(`${PREFIX}-row-line`)).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-hold-ring`)).toBeInTheDocument();
    expect(screen.getByTestId(`${PREFIX}-signing`)).toHaveClass("sr-only");
    expect(screen.getByTestId(`${PREFIX}-signing`)).toHaveTextContent("Signing…");
    expect(control()).toHaveAttribute("aria-busy", "true");
    await act(async () => answer({ kind: "failed", cause: new Error("offline") }));
    // The failure stands as a row on DidntSign, never on the target's row.
    expect(screen.queryByTestId(`${PREFIX}-row-line`)).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-hold-ring`)).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-signing`)).toBeNull();
  });

  // RowSigning.md:5: "WHEN the hold's signing runs -> the ring that filled
  // during the hold stays closed around the face AND NEVER a line stands under
  // the face for the wait"; :9: "a visually hidden status speaks Signing… AND
  // NEVER Signing… is drawn"; :11: never within 200ms; :13: taken, the ring goes.
  it("keeps the ring closed around the face while the hold signs, and speaks Signing… unseen past 200ms", async () => {
    const data = mount();
    await settle();
    const commit = data.commit;
    const held: (() => void)[] = [];
    data.commit = (target, pick) =>
      new Promise((resolve) => {
        held.push(() => resolve(commit(target, pick)));
      });
    fireEvent.pointerDown(control(), { pointerId: 1, clientX: 0, clientY: 0 });
    await settle(LONG_PRESS_MS + 1);
    await act(async () => {
      fireEvent.pointerUp(control(), { pointerId: 1 });
      fireEvent.click(control());
    });
    // The lift does not clear it: the ring stands, closed and still.
    expectClosedRing();
    expect(screen.queryByTestId(`${PREFIX}-signing`)).toBeNull();
    expect(control()).toHaveAttribute("aria-busy", "true");
    await settle(SETTING_AFTER_MS);
    const status = screen.getByTestId(`${PREFIX}-signing`);
    expect(status).toHaveTextContent("Signing…");
    expect(status).toHaveAttribute("role", "status");
    expect(status).toHaveClass("sr-only");
    expect(screen.queryByTestId(`${PREFIX}-row-line`)).toBeNull();
    expectClosedRing();
    await act(async () => {
      for (const open of held) open();
    });
    await settle();
    expect(screen.queryByTestId(`${PREFIX}-hold-ring`)).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-signing`)).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-resting-exact`)).toHaveTextContent("+0.10 / +0.10");
  });

  // RowSigning.md:35: "WHEN the hold reaches 500ms -> the ring stays closed AND
  // the signing begins" — even while the key's answer is still coming, and
  // whatever the lift does meanwhile.
  it("keeps the ring closed from 500ms while the key is asked, the finger lifted", async () => {
    const data = mount();
    await settle();
    let keyAnswer: (present: boolean) => void = () => {};
    data.keyOnDevice = () => new Promise((resolve) => (keyAnswer = resolve));
    data.commit = () => new Promise(() => {});
    fireEvent.pointerDown(control(), { pointerId: 1, clientX: 0, clientY: 0 });
    await settle(LONG_PRESS_MS + 1);
    await act(async () => {
      fireEvent.pointerUp(control(), { pointerId: 1 });
      fireEvent.click(control());
    });
    expectClosedRing();
    await act(async () => keyAnswer(true));
    await settle();
    expectClosedRing();
    expect(control()).toHaveAttribute("aria-busy", "true");
  });

  // RowSigning.md:15: not taken, "the ring goes"; :23: Retry -> "the closed
  // ring stands around the face while it signs, as after the hold".
  it("takes the ring away when the hold does not sign, and closes it again around the Retry's signing", async () => {
    const data = mount();
    await settle();
    const commit = data.commit;
    const held: ((taken: boolean) => void)[] = [];
    data.commit = (target, pick) =>
      new Promise((resolve) => {
        held.push((taken) =>
          resolve(taken ? commit(target, pick) : createStubStanceData({ offline: true }).commit(target, pick)),
        );
      });
    await hold();
    expectClosedRing();
    await act(async () => held[0](false));
    await settle();
    expect(screen.queryByTestId(`${PREFIX}-hold-ring`)).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-row-line`)).toHaveTextContent("That didn't sign.");
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-row-line-retry`));
    });
    await settle();
    expectClosedRing();
    expect(screen.queryByTestId(`${PREFIX}-row-line`)).toBeNull();
    await act(async () => held[1](true));
    await settle();
    expect(screen.queryByTestId(`${PREFIX}-hold-ring`)).toBeNull();
  });

  // PadFailed.md:41: "WHEN tap Close GIVEN Set is waiting on its signing -> the
  // pad closes AND the act goes on AND the ring stands closed around the
  // target's face while it signs, as after a hold".
  it("closes the ring around the face when the pad is closed while Set signs", async () => {
    const data = mount();
    await settle();
    await openPad();
    const commit = data.commit;
    const held: (() => void)[] = [];
    data.commit = (target, pick) =>
      new Promise((resolve) => {
        held.push(() => resolve(commit(target, pick)));
      });
    await pressSet();
    expect(screen.queryByTestId(`${PREFIX}-hold-ring`)).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-cancel`));
    });
    expectClosedRing();
    await settle(SETTING_AFTER_MS);
    expect(screen.getByTestId(`${PREFIX}-signing`)).toHaveClass("sr-only");
    expect(screen.queryByTestId(`${PREFIX}-row-line`)).toBeNull();
    await act(async () => held[0]());
    await settle();
    expect(screen.queryByTestId(`${PREFIX}-hold-ring`)).toBeNull();
  });

  // SeveranceConfirm.md:53: "its wait carried by the closed ring around the
  // target's face, Signing… spoken from a visually hidden status and never drawn".
  it("closes the ring around the face when the walk-back's dialog is closed while it signs", async () => {
    const data = mount({ seed: { "post-1": { records: [{ pDirected: 0.5, pInterest: 0.5 }] } } });
    await settle();
    await openPad();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-sever`));
    });
    data.sever = () => new Promise(() => {});
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-proceed"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-cancel"));
    });
    expectClosedRing();
    await settle(SETTING_AFTER_MS);
    expect(screen.getByTestId(`${PREFIX}-signing`)).toHaveClass("sr-only");
    expect(screen.queryByTestId(`${PREFIX}-row-line`)).toBeNull();
  });

  it("never rings B's face for A's hold, and rings it again under A", async () => {
    const store = signedInStore();
    const data = createStubStanceData();
    data.commit = () => new Promise(() => {});
    renderWithProviders(<StanceControl target={TARGET} testIdPrefix={PREFIX} />, { store, stanceData: data });
    await settle();
    await hold();
    expectClosedRing();
    act(() => store.save({ accessToken: "access-u2", refreshToken: "refresh-u2", accountId: "u2" }));
    expect(screen.queryByTestId(`${PREFIX}-hold-ring`)).toBeNull();
    act(() => store.save({ accessToken: "access-u1", refreshToken: "refresh-u1", accountId: "u1" }));
    expectClosedRing();
  });

  it("rings the face while held, and clears the ring when the press lifts early", async () => {
    mount();
    await settle();
    fireEvent.pointerDown(control(), { pointerId: 1, clientX: 0, clientY: 0 });
    await settle(LONG_PRESS_MS / 2);
    const ring = screen.getByTestId(`${PREFIX}-hold-ring`);
    expect(ring.querySelector("circle")).toHaveAttribute("stroke", "var(--primary)");
    expect(ring).toHaveAttribute("width", "40");
    await act(async () => {
      fireEvent.pointerUp(control(), { pointerId: 1 });
    });
    expect(screen.queryByTestId(`${PREFIX}-hold-ring`)).toBeNull();
  });

  it("says the write rule's refusal quietly on the row, with no Retry", async () => {
    // RowWriteRule.md: a notice, not a fault — the quiet register, polite.
    const data = mount({ refuse: "WRITE_RULE_FAILED" });
    await settle();
    await hold();
    const line = screen.getByTestId(`${PREFIX}-row-line`);
    expect(line).toHaveTextContent("Signing limit reached for now.");
    expect(line).toHaveAttribute("role", "status");
    expect(screen.queryByTestId(`${PREFIX}-row-line-retry`)).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-resting-face`)).toHaveTextContent("🫥");
    expect(data.sent).toEqual([]);
  });

  it("confirms the signature on the platform's transient surface", async () => {
    mount();
    await settle();
    // The live region is mounted before it has anything to say, or the
    // announcement is not heard at all.
    expect(screen.getByTestId(`${PREFIX}-signed-region`)).toBeInTheDocument();
    expect(screen.queryByTestId(`${PREFIX}-signed`)).toBeNull();
    await hold();
    // What it says is where the gesture LEFT them, not what they picked
    // (Android's `stance_signed`, PR #443 item 7): the hold's own pair is
    // (+0.10, +0.10) and the standing here folds to the same, but the
    // sentence names the standing and would keep naming it if a prior
    // bundle made the two differ.
    expect(screen.getByTestId(`${PREFIX}-signed`)).toHaveTextContent(
      "Signed, still settling. Current opinion: Nice, For or against +0.10, How much reaches you +0.10",
    );
    // Built from spans (`signedLine`): the face is drawn and the digits ride
    // a geek-mode span behind it.
    const signed = screen.getByTestId(`${PREFIX}-signed`);
    expect(signed.querySelector(".cg-exact")).toHaveTextContent("(+0.10 / +0.10)");
  });

  it("names the standing the gesture produced, not the pick that produced it", async () => {
    const data = mount({ seed: { "post-1": { records: [{ pDirected: 0.5, pInterest: 0.4 }] } } });
    await settle();
    await hold();
    // The hold sends (+0.10, +0.10) and the fold answers (+0.60, +0.50) —
    // the receipt carries the second, which is the whole point of naming
    // the standing rather than echoing the pick back.
    expect(data.sent).toEqual([{ target: "post-1", pick: { pDirected: 0.1, pInterest: 0.1 } }]);
    expect(screen.getByTestId(`${PREFIX}-signed`)).toHaveTextContent(
      "Current opinion: Really into this, For or against +0.60, How much reaches you +0.50",
    );
  });

  it("clears the confirmation rather than leaving it on the screen", async () => {
    mount();
    await settle();
    await hold();
    await settle(4001);
    expect(screen.queryByTestId(`${PREFIX}-signed`)).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-signed-region`)).toBeInTheDocument();
  });

  it("re-reads the standing past whatever the last read left behind", async () => {
    // The standing read after a write must not be answered from the copy
    // taken before it, or the gesture reads as having done nothing.
    const data = mount();
    await settle();
    expect(data.freshFlags).toEqual([false]);
    await hold();
    await settle();
    expect(data.freshFlags.slice(1)).toEqual([true]);
  });

  it("leaves the face where it was when the hold does not sign, and offers Retry", async () => {
    // RowSigning.md: "the face stays where it was AND the line under it
    // reads That didn't sign. in the failure voice followed by Retry".
    const data = mount({ seed: { "post-1": { records: [{ pDirected: 0.45, pInterest: 0.1 }] } } });
    await settle();
    const commit = data.commit;
    const offline = createStubStanceData({ offline: true });
    data.commit = offline.commit;
    await hold();
    await settle();
    expect(screen.getByTestId(`${PREFIX}-resting-exact`)).toHaveTextContent("+0.45 / +0.10");
    const line = screen.getByTestId(`${PREFIX}-row-line`);
    expect(line).toHaveTextContent("That didn't sign.");
    expect(line).toHaveAttribute("role", "alert");
    // Retry asks the same hold again.
    data.commit = commit;
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-row-line-retry`));
    });
    await settle();
    expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
    expect(screen.queryByTestId(`${PREFIX}-row-line`)).toBeNull();
  });

  it("asks an anonymous reader to join instead of bouncing the read", async () => {
    const data = mount({}, { signedIn: false });
    await settle();
    await hold();
    expect(screen.getByTestId("join-prompt")).toBeInTheDocument();
    expect(data.sent).toEqual([]);
  });

  it("surfaces a failed write beside the control, not as a read fault", async () => {
    mount({ offline: true });
    await settle();
    await hold();
    expect(screen.getByTestId(`${PREFIX}-row-line`)).toBeInTheDocument();
    // Never a snackbar for a failure.
    expect(screen.queryByTestId(`${PREFIX}-signed`)).toBeNull();
  });
});

// THE ROW LINE IS THE PRESSING ACCOUNT'S (auth.md "Multi-account device
// custody": material bound "to the account it belongs to, never to a
// device-global slot"; RowSigning.md: "a row line stands until Retry is
// pressed, another act is made on the same anchor, or the surface's next fresh
// load" — an account change is none of these, so the line is HIDDEN under
// another account, never erased, the way #679 keeps a profile change's line).
// EACH SURFACE'S COMMITS ARE ITS OWN (stance-attempts.ts `claim`): the seam
// asks a Retry's own attempt only if the control names itself the same way on
// every commit, and two controls showing one target never alike.
describe("a control names itself as its commits' source", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  it("names the same source on its Retry as on the hold, and another control's apart", async () => {
    const data = createStubStanceData();
    const offline = createStubStanceData({ offline: true });
    const commit = vi.fn(offline.commit);
    data.commit = commit;
    renderWithProviders(
      <>
        <StanceControl target={TARGET} testIdPrefix={PREFIX} />
        <StanceControl target={TARGET} testIdPrefix="stance-other" />
      </>,
      { store: signedInStore(), stanceData: data },
    );
    await settle();
    await hold();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-row-line-retry`));
    });
    await settle();
    const other = screen.getByTestId("stance-other");
    // jsdom (31.1+) knows one active pointer, its mouse, id 1: capturing any
    // other id throws NotFoundError, as a browser does, and the hold never arms.
    fireEvent.pointerDown(other, { pointerId: 1, clientX: 0, clientY: 0 });
    await settle(LONG_PRESS_MS + 1);
    await act(async () => {
      fireEvent.pointerUp(other, { pointerId: 1 });
      fireEvent.click(other);
    });
    await settle();

    expect(commit).toHaveBeenCalledTimes(3);
    const [held, retried, elsewhere] = commit.mock.calls.map((call) => call[2]?.source);
    expect(held).toBeDefined();
    expect(retried).toBe(held);
    expect(elsewhere).toBeDefined();
    expect(elsewhere).not.toBe(held);
  });
});

describe("a failed row line keeps the account that pressed it", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  const line = () => screen.queryByTestId(`${PREFIX}-row-line`);
  const retry = () => screen.getByTestId(`${PREFIX}-row-line-retry`);

  function signInAs(store: ReturnType<typeof createTokenStore>, account: string) {
    store.save({ accessToken: `access-${account}`, refreshToken: `refresh-${account}`, accountId: account });
  }

  /** A hold by u1 that did not sign; the seam's commit answers again from then on. */
  async function failedUnderA() {
    const store = signedInStore();
    const data = createStubStanceData();
    renderWithProviders(<StanceControl target={TARGET} testIdPrefix={PREFIX} />, { store, stanceData: data });
    await settle();
    const commit = data.commit;
    data.commit = createStubStanceData({ offline: true }).commit;
    await hold();
    expect(line()).toHaveTextContent("That didn't sign.");
    data.commit = commit;
    return { store, data };
  }

  it("is hidden under another account, and stands again under its own", async () => {
    const { store } = await failedUnderA();
    act(() => signInAs(store, "u2"));
    expect(line()).toBeNull();
    act(() => signInAs(store, "u1"));
    expect(line()).toHaveTextContent("That didn't sign.");
  });

  it("signs nothing when its Retry is pressed once another account is active", async () => {
    const { store, data } = await failedUnderA();
    const pressed = retry();
    // The switch and the press in one turn: the press reaches the Retry
    // the line raised under u1 before the tab has drawn u2's anchor.
    await act(async () => {
      signInAs(store, "u2");
      fireEvent.click(pressed);
    });
    await settle();
    expect(data.sent).toEqual([]);
    act(() => signInAs(store, "u1"));
    expect(line()).toHaveTextContent("That didn't sign.");
  });

  it("signs the same hold once when its Retry is pressed back under its own account", async () => {
    const { store, data } = await failedUnderA();
    act(() => signInAs(store, "u2"));
    act(() => signInAs(store, "u1"));
    await act(async () => {
      fireEvent.click(retry());
    });
    await settle();
    expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
    expect(line()).toBeNull();
  });

  it("stands under the account that pressed when its answer comes after a switch", async () => {
    const store = signedInStore();
    const data = createStubStanceData();
    renderWithProviders(<StanceControl target={TARGET} testIdPrefix={PREFIX} />, { store, stanceData: data });
    await settle();
    let answer: (outcome: Outcome<StanceCommit>) => void = () => {};
    data.commit = () => new Promise((resolve) => (answer = resolve));
    await hold();
    act(() => signInAs(store, "u2"));
    await act(async () => answer(await createStubStanceData({ offline: true }).commit(TARGET, TAP_DEFAULT)));
    await settle();
    expect(line()).toBeNull();
    act(() => signInAs(store, "u1"));
    expect(line()).toHaveTextContent("That didn't sign.");
  });

  it("is not erased by another account's act on the same face", async () => {
    const { store, data } = await failedUnderA();
    act(() => signInAs(store, "u2"));
    await hold();
    expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
    expect(line()).toBeNull();
    act(() => signInAs(store, "u1"));
    expect(line()).toHaveTextContent("That didn't sign.");
  });
});

// AN ACT IN FLIGHT, AND A TAKEN ONE, ARE THE PRESSING ACCOUNT'S (auth.md
// "Multi-account device custody"), kept as the failed row line is: nothing of
// A's wait or of A's landing shows under B, and it is all there again under A.
describe("an act in flight and a taken act keep the account that pressed", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  const SEEDED = { seed: { "post-1": { records: [{ pDirected: 0.45, pInterest: 0.1 }] } } };
  const line = () => screen.queryByTestId(`${PREFIX}-signing`);
  const exact = () => screen.getByTestId(`${PREFIX}-resting-exact`);

  function signInAs(store: ReturnType<typeof createTokenStore>, account: string) {
    store.save({ accessToken: `access-${account}`, refreshToken: `refresh-${account}`, accountId: account });
  }

  /**
   * u1's control; the seam's FIRST commit waits for `answer`, and taken it
   * stores nothing, so only the control's own projection can show it. Every
   * later commit answers at once.
   */
  async function pressedByA() {
    const store = signedInStore();
    const data = createStubStanceData(SEEDED);
    const commit = data.commit;
    const gate: { answer: (taken: boolean) => void } = { answer: () => {} };
    let calls = 0;
    data.commit = (target, pick) => {
      calls += 1;
      if (calls > 1) return commit(target, pick);
      return new Promise((resolve) => {
        gate.answer = (taken) =>
          resolve(
            taken
              ? { kind: "success", value: { records: 1 } }
              : createStubStanceData({ offline: true }).commit(target, pick),
          );
      });
    };
    renderWithProviders(
      <>
        <StanceControl target={TARGET} testIdPrefix={PREFIX} />
        <CarriedSnackbar />
      </>,
      { store, stanceData: data },
    );
    await settle();
    return { store, data, gate };
  }

  it("never shows A's wait under B, and shows it again under A", async () => {
    // RowSigning.md:5: past 200ms the closed ring and `Signing…` stand on the row.
    const { store } = await pressedByA();
    await hold();
    await settle(SETTING_AFTER_MS);
    expect(line()).toHaveTextContent("Signing…");
    expect(control()).toHaveAttribute("aria-busy", "true");

    act(() => signInAs(store, "u2"));
    expect(line()).toBeNull();
    expect(control()).not.toHaveAttribute("aria-busy");

    act(() => signInAs(store, "u1"));
    expect(line()).toHaveTextContent("Signing…");
    expect(control()).toHaveAttribute("aria-busy", "true");
  });

  it("leaves B's anchor live while A's act signs, and A's wait outlasts B's act", async () => {
    // RowSigning.md:1: "the anchor refuses a second hold until the signing
    // answers" — the presser's anchor; B's is B's own.
    const { store, data } = await pressedByA();
    await hold();
    act(() => signInAs(store, "u2"));
    await hold();
    expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);

    act(() => signInAs(store, "u1"));
    await settle(SETTING_AFTER_MS);
    expect(line()).toHaveTextContent("Signing…");
  });

  it("lays A's taken act under A only: the face and the snackbar never move under B", async () => {
    // RowSigning.md:13: taken, "the face moves to the new opinion AND the
    // snackbar confirms the signature" — for the account that signed it.
    const { store, gate } = await pressedByA();
    await hold();
    act(() => signInAs(store, "u2"));
    await act(async () => gate.answer(true));
    await settle();
    expect(exact()).toHaveTextContent("+0.45 / +0.10");
    expect(screen.queryByTestId(`${PREFIX}-signed`)).toBeNull();

    act(() => signInAs(store, "u1"));
    expect(exact()).toHaveTextContent("+0.55 / +0.20");
    expect(screen.getByTestId(`${PREFIX}-signed`)).toBeInTheDocument();
  });

  it("closes an open pad at the switch, as Cancel does, its act's wait passing to its own row", async () => {
    // RowSigning.md:5 / PadFailed.md: a pad closed while its signing runs
    // passes the wait to the target's row; never a pad of A's pick under B.
    const { store } = await pressedByA();
    await openPad();
    layOutPad();
    moveKnob(0.3 * HALF, -0.2 * HALF);
    await settle();
    await release();
    await pressSet();
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();

    act(() => signInAs(store, "u2"));
    await settle(SETTING_AFTER_MS);
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    expect(line()).toBeNull();

    act(() => signInAs(store, "u1"));
    expect(line()).toHaveTextContent("Signing…");
  });
});

// THE CONTROL'S OWN READ IS THE READER'S (auth.md "Multi-account device
// custody"; StanceControl.prompt.md: the anchor is the reader's own opinion):
// through another tab's account change on a mounted page, the face reads the
// new account's standing — never the last account's, not even for a frame.
describe("the control's own read follows the account", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  function signInAs(store: ReturnType<typeof createTokenStore>, account: string) {
    store.save({ accessToken: `access-${account}`, refreshToken: `refresh-${account}`, accountId: account });
  }

  /** A seam whose standing is each account's own, as the server's is per session. */
  function perAccount(store: ReturnType<typeof createTokenStore>) {
    const a = createStubStanceData({ seed: { "post-1": { records: [{ pDirected: 0.45, pInterest: 0.1 }] } } });
    const b = createStubStanceData({ seed: { "post-1": { records: [{ pDirected: -0.3, pInterest: 0.2 }] } } });
    const reads: string[] = [];
    const data = {
      ...a,
      bundle: (target: Parameters<typeof a.bundle>[0], options?: Parameters<typeof a.bundle>[1]) => {
        const account = store.activeAccountId() ?? "none";
        reads.push(account);
        return (account === "u2" ? b : a).bundle(target, options);
      },
    };
    return { data, reads };
  }

  /** What the face's exact pair reads now — empty while nothing is read for the account. */
  const exact = () => screen.queryByTestId(`${PREFIX}-resting-exact`)?.textContent ?? "";

  it("reads the next account's standing, and never shows the last one's under it", async () => {
    const store = signedInStore();
    const { data, reads } = perAccount(store);
    renderWithProviders(<StanceControl target={TARGET} testIdPrefix={PREFIX} />, { store, stanceData: data });
    await settle();
    expect(exact()).toContain("+0.45 / +0.10");

    act(() => signInAs(store, "u2"));
    expect(exact()).not.toContain("+0.45 / +0.10");
    await settle();
    expect(reads).toContain("u2");
    expect(exact()).toContain("−0.30 / +0.20");

    act(() => signInAs(store, "u1"));
    expect(exact()).not.toContain("−0.30 / +0.20");
    await settle();
    expect(exact()).toContain("+0.45 / +0.10");
  });
});

// A DIALOG CLOSED WHILE ITS ACT SIGNS (SeveranceConfirm.md:47-55,
// EmptySignConfirm.md:45-53, RowSigning.md:7, PadFailed.md:47-51): Close —
// `Keep it`'s place from the press — the scrim, Back or Escape close the
// dialog AND the pad beneath it, the act goes on, its wait carried by the
// target's row, and it ends there as a hold's does: taken, the face moves
// and the snackbar confirms; not, the row says `That didn't sign.` with a
// Retry that asks the same act again.
describe("a dialog closed while its act signs", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  const STANDING = { seed: { "post-1": { records: [{ pDirected: 0.5, pInterest: 0.5 }] } } };
  const line = () => screen.queryByTestId(`${PREFIX}-row-line`);
  const exact = () => screen.getByTestId(`${PREFIX}-resting-exact`);

  type Answer = "taken" | "offline" | "writeRule";
  type Asked = {
    kind: "sever" | "commit";
    pick?: { pDirected: number; pInterest: number };
    shown?: unknown;
    source?: unknown;
  };

  /**
   * From here on the seam's `sever` and `commit` wait for `answer`; each call
   * is noted with what it was asked and the source it was pressed on.
   */
  function gateSeam(data: ReturnType<typeof mount>) {
    const { sever, commit } = data;
    const gate: { asked: Asked[]; answer: (how: Answer) => void } = { asked: [], answer: () => {} };
    const fault = (how: Answer) =>
      createStubStanceData(how === "writeRule" ? { refuse: "WRITE_RULE_FAILED" } : { offline: true });
    data.sever = (target, shown, options) => {
      gate.asked.push({ kind: "sever", shown, source: options?.source });
      return new Promise((resolve) => {
        gate.answer = (how) =>
          resolve(how === "taken" ? sever(target, shown, options) : fault(how).sever(target, shown));
      });
    };
    data.commit = (target, pick, options) => {
      gate.asked.push({ kind: "commit", pick, source: options?.source });
      return new Promise((resolve) => {
        gate.answer = (how) =>
          resolve(how === "taken" ? commit(target, pick, options) : fault(how).commit(target, pick));
      });
    };
    return gate;
  }

  /** The pad's Walk it back, its dialog's Walk it back pressed — the seam gated. */
  async function walkBackPressed(options: StubStanceOptions = STANDING) {
    const data = mount(options);
    await settle();
    await openPad();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-sever`));
    });
    const gate = gateSeam(data);
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-proceed"));
    });
    return { data, gate };
  }

  /** A pick landing (0, 0) over nothing standing, its ask's Set it anyway pressed. */
  async function emptySignPressed() {
    const data = mount();
    await settle();
    await openPad();
    await dragAndSet(-0.1 * HALF, 0.1 * HALF);
    expect(screen.getByTestId("empty-sign-confirm")).toBeInTheDocument();
    const gate = gateSeam(data);
    await act(async () => {
      fireEvent.click(screen.getByTestId("empty-sign-proceed"));
    });
    return { data, gate };
  }

  const closeWalkBack = async () => {
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-cancel"));
    });
  };

  it("closes the walk-back's dialog and the pad beneath on Close, and the walk-back goes on, carried by the row", async () => {
    const { data, gate } = await walkBackPressed();
    expect(screen.getByTestId("severance-cancel")).toHaveTextContent("Close");
    await closeWalkBack();
    expect(screen.queryByTestId("severance-confirm")).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    // Nothing cancels it: the one walk-back is still asking, the anchor
    // refuses a second hold, and the face waits for the signature.
    expect(gate.asked).toHaveLength(1);
    expect(control()).toHaveAttribute("aria-busy", "true");
    expect(exact()).toHaveTextContent("+0.50 / +0.50");
    await settle(SETTING_AFTER_MS);
    expect(screen.getByTestId(`${PREFIX}-signing`)).toHaveTextContent("Signing…");

    await act(async () => gate.answer("taken"));
    await settle();
    expect(data.severed).toEqual(["post-1"]);
    expect(screen.getByTestId(`${PREFIX}-signed`)).toHaveTextContent("You've walked this post back to nothing.");
    expect(control()).not.toHaveAttribute("aria-busy");
    expect(line()).toBeNull();
  });

  it("closes both on the scrim, Back or Escape too, even under 200ms after the press", async () => {
    const { gate } = await walkBackPressed();
    await act(async () => {
      fireEvent(screen.getByTestId("severance-confirm"), new Event("cancel", { cancelable: true }));
    });
    expect(screen.queryByTestId("severance-confirm")).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    expect(gate.asked).toHaveLength(1);
    expect(control()).toHaveAttribute("aria-busy", "true");
  });

  it("says That didn't sign. on the row when the walk-back fails after its close, and Retry asks the same walk-back", async () => {
    const { data, gate } = await walkBackPressed();
    await closeWalkBack();
    await act(async () => gate.answer("offline"));
    await settle();
    expect(line()).toHaveTextContent("That didn't sign.");
    expect(line()).toHaveAttribute("role", "alert");
    expect(screen.queryByTestId("severance-confirm")).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-signed`)).toBeNull();
    expect(exact()).toHaveTextContent("+0.50 / +0.50");

    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-row-line-retry`));
    });
    // The same walk-back — the batch over the standing the reader confirmed,
    // from the same surface — never a pick, never the hold's default.
    expect(gate.asked).toHaveLength(2);
    expect(gate.asked[1].kind).toBe("sever");
    expect(gate.asked[1].shown).toEqual(gate.asked[0].shown);
    expect(gate.asked[1].source).toBe(gate.asked[0].source);
    expect(line()).toBeNull();
    expect(control()).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByTestId("severance-confirm")).toBeNull();

    await act(async () => gate.answer("taken"));
    await settle();
    expect(data.severed).toEqual(["post-1"]);
    expect(data.sent).toEqual([]);
    expect(screen.getByTestId(`${PREFIX}-signed`)).toHaveTextContent("You've walked this post back to nothing.");
  });

  it("asks the same pick again from the row when a pick's walk-back fails after its close", async () => {
    const data = mount({ seed: { "post-1": { records: [{ pDirected: 1, pInterest: 1 }] } } });
    await settle();
    await openPad();
    await dragAndSet(-500, 700);
    expect(screen.getByTestId("severance-pick")).toBeInTheDocument();
    const gate = gateSeam(data);
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-proceed"));
    });
    await closeWalkBack();
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    await act(async () => gate.answer("offline"));
    await settle();
    expect(line()).toHaveTextContent("That didn't sign.");
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-row-line-retry`));
    });
    expect(gate.asked.map((asked) => asked.kind)).toEqual(["commit", "commit"]);
    expect(gate.asked[1].pick).toEqual({ pDirected: -1, pInterest: -1 });
    expect(gate.asked[1].source).toBe(gate.asked[0].source);
    // Confirmed once: the Retry signs, it never asks the dialog again.
    expect(screen.queryByTestId("severance-confirm")).toBeNull();
    await act(async () => gate.answer("taken"));
    await settle();
    expect(data.sent).toEqual([{ target: "post-1", pick: { pDirected: -1, pInterest: -1 } }]);
  });

  it("says the write rule's quiet line on the row when it refuses the walk-back after its close", async () => {
    const { gate } = await walkBackPressed();
    await closeWalkBack();
    await act(async () => gate.answer("writeRule"));
    await settle();
    expect(line()).toHaveTextContent("Signing limit reached for now.");
    expect(line()).toHaveAttribute("role", "status");
    expect(screen.queryByTestId(`${PREFIX}-row-line-retry`)).toBeNull();
  });

  it("closes the empty sign's ask and the pad on Close, and the act goes on to the ordinary snackbar", async () => {
    const { gate } = await emptySignPressed();
    expect(screen.getByTestId("empty-sign-keep")).toHaveTextContent("Close");
    await act(async () => {
      fireEvent.click(screen.getByTestId("empty-sign-keep"));
    });
    expect(screen.queryByTestId("empty-sign-confirm")).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    expect(control()).toHaveAttribute("aria-busy", "true");
    await settle(SETTING_AFTER_MS);
    expect(screen.getByTestId(`${PREFIX}-signing`)).toHaveTextContent("Signing…");
    await act(async () => gate.answer("taken"));
    await settle();
    expect(screen.getByTestId(`${PREFIX}-signed`)).toHaveTextContent("Signed, still settling.");
    expect(line()).toBeNull();
  });

  it("says That didn't sign. on the row when the empty sign fails after its close, and Retry asks the same pick", async () => {
    const { data, gate } = await emptySignPressed();
    await act(async () => {
      fireEvent(screen.getByTestId("empty-sign-confirm"), new Event("cancel", { cancelable: true }));
    });
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    await act(async () => gate.answer("offline"));
    await settle();
    expect(line()).toHaveTextContent("That didn't sign.");
    expect(screen.queryByTestId("empty-sign-confirm")).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-row-line-retry`));
    });
    expect(gate.asked).toHaveLength(2);
    expect(gate.asked[1].kind).toBe("commit");
    expect(gate.asked[1].pick).toEqual(gate.asked[0].pick);
    expect(gate.asked[1].pick).not.toEqual(TAP_DEFAULT);
    expect(gate.asked[1].source).toBe(gate.asked[0].source);
    expect(screen.queryByTestId("empty-sign-confirm")).toBeNull();
    await act(async () => gate.answer("taken"));
    await settle();
    expect(data.sent).toHaveLength(1);
    expect(screen.getByTestId(`${PREFIX}-signed`)).toHaveTextContent("Signed, still settling.");
  });

  it("keeps the dialog up with its own fault when the act fails before any close", async () => {
    const { gate } = await walkBackPressed();
    await act(async () => gate.answer("offline"));
    await settle();
    expect(screen.getByTestId("severance-failed")).toBeInTheDocument();
    expect(screen.getByTestId("severance-cancel")).toHaveTextContent("Keep it");
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
    expect(line()).toBeNull();
  });

  it("lays a walk-back that fails after the account changed on its own account's row only", async () => {
    // The account change closes the dialog as Close closes it (#703), so its
    // failure is A's row line — hidden under B, standing again under A.
    const store = signedInStore();
    const data = createStubStanceData(STANDING);
    renderWithProviders(<StanceControl target={TARGET} testIdPrefix={PREFIX} />, { store, stanceData: data });
    await settle();
    await openPad();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-sever`));
    });
    const gate = gateSeam(data);
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-proceed"));
    });
    act(() => store.save({ accessToken: "access-u2", refreshToken: "refresh-u2", accountId: "u2" }));
    expect(screen.queryByTestId("severance-confirm")).toBeNull();
    await act(async () => gate.answer("offline"));
    await settle();
    expect(line()).toBeNull();
    act(() => store.save({ accessToken: "access-u1", refreshToken: "refresh-u1", accountId: "u1" }));
    expect(line()).toHaveTextContent("That didn't sign.");
  });
});

describe("the pad the tap opens", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  it("blooms at the default, +0.10 / +0.10", async () => {
    // stance-control.md (jakob 2026-10-05): the hold's own modest
    // positive, so Set on a pick never moved signs exactly what the hold
    // would.
    mount();
    await settle();
    await openPad();
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
    expect(knob().style.left).toBe("55%");
    expect(knob().style.top).toBe("45%");
    expect(screen.getByTestId(`${PREFIX}-exact`)).toHaveTextContent("+0.10 / +0.10");
  });

  it("signs exactly what the hold would when Set meets an unmoved pick", async () => {
    const data = mount();
    await settle();
    await openPad();
    await pressSet();
    expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
  });

  it("does not open on a hold", async () => {
    mount();
    await settle();
    fireEvent.pointerDown(control(), { pointerId: 1, clientX: 0, clientY: 0 });
    await settle(LONG_PRESS_MS + 1);
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
  });

  it("maps horizontal to one parameter and vertical to the other", async () => {
    const data = mount();
    await settle();
    await openPad();
    await dragAndSet(HALF / 2, -HALF / 2);
    expect(data.sent).toHaveLength(1);
    // From the default: half a unit across, half a unit up.
    expect(data.sent[0].pick.pDirected).toBeCloseTo(0.6, 10);
    expect(data.sent[0].pick.pInterest).toBeCloseTo(0.6, 10);
  });

  it("reaches the corners at the drawn corners", async () => {
    // §8.3: the drawn field IS the value space, so the extreme values sit
    // where the drawing ends rather than somewhere past it.
    const data = mount();
    await settle();
    await openPad();
    layOutPad();
    // Past the corner from the default: the corner, and nothing beyond.
    moveKnob(-2 * HALF, 2 * HALF);
    await settle();
    expect(percent(knob().style.left)).toBeCloseTo(0, 10);
    expect(percent(knob().style.top)).toBeCloseTo(100, 10);
    await release();
    await pressSet();
    expect(data.sent[0].pick).toEqual({ pDirected: -1, pInterest: -1 });
  });

  it("keeps the knob on the drawing through any pointer sequence", async () => {
    // The adversarial case behind the escaping knob: a drag that leaves
    // the pad entirely, doubles back, and leaves again.
    mount();
    await settle();
    await openPad();
    layOutPad();
    const sequence: [number, number][] = [
      [10_000, 10_000],
      [-10_000, -10_000],
      [0, -10_000],
      [10_000, 0],
      [HALF, -HALF],
      [-3, 7],
      [-10_000, 10_000],
      [10_000, -10_000],
    ];
    for (const [clientX, clientY] of sequence) {
      moveKnob(clientX, clientY);
      await settle();
      const x = percent(knob().style.left);
      const y = percent(knob().style.top);
      expect(x, `left at ${clientX},${clientY}`).toBeGreaterThanOrEqual(0);
      expect(x, `left at ${clientX},${clientY}`).toBeLessThanOrEqual(100);
      expect(y, `top at ${clientX},${clientY}`).toBeGreaterThanOrEqual(0);
      expect(y, `top at ${clientX},${clientY}`).toBeLessThanOrEqual(100);
    }
  });

  it("draws the field as a rounded square and travels the knob inside it", async () => {
    mount();
    await settle();
    await openPad();
    const field = screen.getByTestId(FIELD_ID);
    expect(field.className).toContain("rounded-large");
    expect(field.className).not.toContain("rounded-full");
    // The knob's percentages are of a box inset from the field, which is
    // what keeps the knob itself inside the drawn corner.
    const travelBox = knob().parentElement;
    expect(travelBox?.style.inset).toBe(declared("inset", `${KNOB_TRAVEL_INSET_PX}px`));
  });

  it("measures the pick as travel from where the thumb went down", async () => {
    // An absolute mapping would read this as the pad's own centre and
    // pick something else entirely.
    const data = mount();
    await settle();
    await openPad();
    const field = layOutPad();
    fireEvent.pointerDown(field, { pointerId: 1, clientX: 640, clientY: 480 });
    fireEvent.pointerMove(field, { pointerId: 1, clientX: 640 + HALF / 2, clientY: 480 });
    await settle();
    await act(async () => {
      fireEvent.pointerUp(field, { pointerId: 1 });
    });
    await pressSet();
    expect(data.sent[0].pick.pDirected).toBeCloseTo(0.6, 10);
    expect(data.sent[0].pick.pInterest).toBeCloseTo(0.1, 10);
  });

  it("opens at the default wherever the tap landed", async () => {
    mount();
    await settle();
    await act(async () => {
      fireEvent.pointerDown(control(), { pointerId: 1, clientX: 640, clientY: 480 });
      fireEvent.pointerUp(control(), { pointerId: 1 });
      fireEvent.click(control(), { clientX: 640, clientY: 480 });
    });
    expect(knob().style.left).toBe("55%");
    expect(knob().style.top).toBe("45%");
  });

  it("cancels on Escape without writing anything", async () => {
    const data = mount();
    await settle();
    await openPad();
    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    expect(data.sent).toEqual([]);
  });
});

describe("the release that never commits", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  it("leaves the pick standing and the pad open, and signs nothing", async () => {
    // §8.3: "an accidental lift must never sign a priced act."
    const data = mount();
    await settle();
    await openPad();
    layOutPad();
    moveKnob(HALF, 0);
    await settle();
    await release();
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
    expect(screen.getByTestId(`${PREFIX}-exact`)).toHaveTextContent("+1.00 / +0.10");
    expect(data.sent).toEqual([]);
  });

  it("signs the standing pick when Set is pressed, and closes", async () => {
    const data = mount();
    await settle();
    await openPad();
    await dragAndSet(HALF, 0);
    expect(data.sent).toEqual([{ target: "post-1", pick: { pDirected: 1, pInterest: 0.1 } }]);
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
  });

  it("adjusts the standing pick on a second drag rather than starting over", async () => {
    // The pad parks, so the field is the surface a further adjustment
    // happens on — and it moves the knob by the same accumulated travel.
    const data = mount();
    await settle();
    await openPad();
    layOutPad();
    moveKnob(HALF / 2, 0);
    await settle();
    await release();
    const field = screen.getByTestId(FIELD_ID);
    fireEvent.pointerDown(field, { pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(field, { pointerId: 1, clientX: HALF / 4, clientY: 0 });
    await settle();
    await act(async () => {
      fireEvent.pointerUp(field, { pointerId: 1 });
    });
    await pressSet();
    // +0.10, then half a unit, then a quarter.
    expect(data.sent[0].pick.pDirected).toBeCloseTo(0.85, 10);
  });

  it("dismisses on Cancel and stages nothing", async () => {
    const data = mount();
    await settle();
    await openPad();
    layOutPad();
    moveKnob(HALF, 0);
    await settle();
    await release();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-cancel`));
    });
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    expect(data.sent).toEqual([]);
  });

  it("dismisses on a press outside and stages nothing", async () => {
    const data = mount();
    await settle();
    await openPad();
    await release();
    await act(async () => {
      fireEvent.pointerDown(screen.getByTestId(`${PREFIX}-scrim`), { pointerId: 3 });
    });
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    expect(data.sent).toEqual([]);
  });

  // A PRESS OUTSIDE ONLY EVER CLOSES (jakob, 2026-11-19; PadStanding.md:17):
  // the wash leaves on the press, so the gesture's lift and click land on
  // whatever it covered — here a picture's door — and must not open it.
  describe("the press outside keeps the rest of its gesture", () => {
    let beneath: HTMLButtonElement;
    let opened: number;
    beforeEach(() => {
      opened = 0;
      beneath = document.createElement("button");
      beneath.dataset.testid = "beneath";
      beneath.addEventListener("click", () => {
        opened += 1;
      });
      beneath.addEventListener("contextmenu", () => {
        opened += 1;
      });
      document.body.appendChild(beneath);
    });
    afterEach(() => beneath.remove());
    /** The gesture's tail as a browser dispatches it: a PointerEvent naming its pointer (Pointer Events 3). */
    const tail = (type: "click" | "contextmenu", pointerId: number) =>
      fireEvent(beneath, new PointerEvent(type, { bubbles: true, cancelable: true, pointerId }));

    it("never lets the tap that closed the pad open what lay beneath", async () => {
      mount();
      await settle();
      await openPad();
      await release();
      await act(async () => {
        fireEvent.pointerDown(screen.getByTestId(`${PREFIX}-scrim`), { pointerId: 3 });
      });
      expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
      // The wash is gone, so the lift and the click are hit-tested afresh.
      await act(async () => {
        fireEvent.pointerUp(beneath, { pointerId: 3 });
        tail("click", 3);
      });
      expect(opened).toBe(0);
    });

    // NOTHING BENEATH LIGHTS FROM THAT PRESS (jakob, 2026-11-23: the share
    // button beneath lit as if pressed and stayed lit). A touch browser moves
    // `:hover` to whatever it hit-tests at the tap, so the wash's place is held
    // by a transparent shield until the gesture's click (`outside-press.ts`).
    it("holds the wash's place until the gesture's click, so the tap lights nothing beneath", async () => {
      mount();
      await settle();
      await openPad();
      await release();
      await act(async () => {
        fireEvent.pointerDown(screen.getByTestId(`${PREFIX}-scrim`), { pointerId: 3 });
      });
      expect(screen.queryByTestId(`${PREFIX}-scrim`)).toBeNull();
      const shield = screen.getByTestId(SHIELD_TEST_ID);
      // The wash's own parent (the portal into the body), so its stacking.
      expect(shield.parentElement).toBe(document.body);
      await act(async () => {
        fireEvent.pointerUp(shield, { pointerId: 3 });
        fireEvent(shield, new PointerEvent("click", { bubbles: true, cancelable: true, pointerId: 3 }));
      });
      expect(screen.queryByTestId(SHIELD_TEST_ID)).toBeNull();
      expect(opened).toBe(0);
    });

    it("never lets a long press that closed the pad raise what lay beneath's menu", async () => {
      mount();
      await settle();
      await openPad();
      await release();
      await act(async () => {
        fireEvent.pointerDown(screen.getByTestId(`${PREFIX}-scrim`), { pointerId: 3 });
      });
      await act(async () => {
        tail("contextmenu", 3);
        fireEvent.pointerUp(beneath, { pointerId: 3 });
      });
      expect(opened).toBe(0);
    });

    it("hands the next tap back whole, so the surface beneath answers it", async () => {
      mount();
      await settle();
      await openPad();
      await release();
      await act(async () => {
        fireEvent.pointerDown(screen.getByTestId(`${PREFIX}-scrim`), { pointerId: 3 });
      });
      await act(async () => {
        fireEvent.pointerUp(beneath, { pointerId: 3 });
        tail("click", 3);
      });
      await act(async () => {
        fireEvent.pointerDown(beneath, { pointerId: 4 });
        fireEvent.pointerUp(beneath, { pointerId: 4 });
        tail("click", 4);
      });
      expect(opened).toBe(1);
    });

    it("drops the key-absent pick on that press exactly as before (PadKeyAbsent.md:33)", async () => {
      mount({ keyAbsent: true });
      await settle();
      await openPad();
      await settle();
      await act(async () => {
        fireEvent.pointerDown(screen.getByTestId(`${PREFIX}-scrim`), { pointerId: 3 });
      });
      await act(async () => {
        fireEvent.pointerUp(beneath, { pointerId: 3 });
        tail("click", 3);
      });
      expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
      expect(screen.queryByTestId(`${PREFIX}-kept`)).toBeNull();
      expect(opened).toBe(0);
    });
  });

  it("keeps the pad open on a lost pointer, so nothing is lost or signed", async () => {
    // A pointer the platform took away is not a decision. The pick
    // stands and the reader still has Set and Cancel in front of them.
    const data = mount();
    await settle();
    await openPad();
    layOutPad();
    moveKnob(HALF, 0);
    await settle();
    await act(async () => {
      fireEvent.pointerCancel(screen.getByTestId(FIELD_ID), { pointerId: 1 });
    });
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
    expect(screen.getByTestId(`${PREFIX}-exact`)).toHaveTextContent("+1.00 / +0.10");
    expect(data.sent).toEqual([]);
  });

  it("explains the gesture on demand, and says releasing changes nothing", async () => {
    // stance-control.md "The gesture": the `?` replaces the pad's body
    // with four lines of help (copy-voice.md "The pad's four help lines").
    mount();
    await settle();
    await openPad();
    await release();
    expect(screen.queryByTestId(`${PREFIX}-explanation`)).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-explain`));
    });
    const explanation = screen.getByTestId(`${PREFIX}-explanation`);
    expect(explanation.querySelectorAll("p")).toHaveLength(4);
    // Every text a `?` shows in place in a pad is content (design/readme.md:611,
    // round 87): each of its lines selectable, the pad's controls not.
    for (const line of explanation.querySelectorAll("p")) expect(line).toHaveClass("cg-selectable");
    expect(screen.getByTestId(`${PREFIX}-explain`).className).not.toContain("cg-selectable");
    expect(explanation).toHaveTextContent("Letting go changes nothing. Set signs it, Cancel leaves without signing.");
    expect(explanation).toHaveTextContent("that's why the two faces can differ.");
    expect(explanation).toHaveTextContent("Walk it back takes everything you've said to nothing.");
    expect(screen.getByTestId(`${PREFIX}-explain`)).toHaveAccessibleName("How opinions work");
  });

  it("replaces the pad's body with the help, and disables Set while it shows", async () => {
    const data = mount();
    await settle();
    await openPad();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-explain`));
    });
    // The field is not there to check against, so nothing signs through it.
    expect(screen.queryByTestId(`${PREFIX}-field`)).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-set`)).toBeDisabled();
    await pressSet();
    expect(data.sent).toEqual([]);
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-explain-back`));
    });
    expect(screen.getByTestId(FIELD_ID)).toBeInTheDocument();
    expect(screen.getByTestId(`${PREFIX}-set`)).toBeEnabled();
  });

  it("closes the explanation again rather than trapping the reader in it", async () => {
    mount();
    await settle();
    await openPad();
    await release();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-explain`));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-explain`));
    });
    expect(screen.queryByTestId(`${PREFIX}-explanation`)).toBeNull();
  });
});

// THE PAD AS ITS MASTERS DRAW IT (`StanceControl.jsx`, `StancePad.jsx`,
// PadStanding.md) — the shell, the field, the `?` and the commit row that
// jakob's round-6 hand test found far from the board.
describe("the pad as its masters draw it", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  const standingBundle = { seed: { "post-1": { records: [{ pDirected: 1, pInterest: 1 }] } } };

  it("is a modal dialog named for its target, 17rem wide, 12px between its parts", async () => {
    mount();
    await settle();
    await openPad();
    const pad = screen.getByTestId(`${PREFIX}-pad`);
    expect(pad).toHaveAttribute("role", "dialog");
    expect(pad).toHaveAttribute("aria-modal", "true");
    expect(pad).toHaveAccessibleName("Opinion pad for this post");
    expect(pad.className).toContain("w-[17rem]");
    // 17rem of CONTENT, as the master's inline style measures it: its 16px
    // padding comes on top (304px in all), not out of the 17rem.
    expect(pad.className).toContain("box-content");
    expect(pad.className).toContain("gap-3");
    expect(pad.className).toContain("p-4");
    expect(pad.className).toContain("rounded-extra-large");
    expect(pad.className).toContain("bg-surface-container-high");
  });

  it("moves focus into the pad on open and back to the face on close", async () => {
    mount();
    await settle();
    await openPad();
    expect(document.activeElement).toBe(screen.getByTestId(`${PREFIX}-pad`));
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-cancel`));
    });
    expect(document.activeElement).toBe(control());
  });

  it("keeps Tab inside the pad while it is up", async () => {
    mount();
    await settle();
    await openPad();
    const set = screen.getByTestId(`${PREFIX}-set`);
    set.focus();
    await act(async () => {
      fireEvent.keyDown(screen.getByTestId(`${PREFIX}-pad`), { key: "Tab" });
    });
    // Past the last control, Tab wraps to the first — the corner `?`.
    expect(document.activeElement).toBe(screen.getByTestId(`${PREFIX}-explain`));
  });

  it("names the field's four ends in gutters outside it, nothing inside", async () => {
    // StancePad.prompt.md: "The four pole words sit OUTSIDE the field, in
    // gutters the component reserves" — 56px either side, 20px above/below.
    mount();
    await settle();
    await openPad();
    expect(screen.getByTestId(`${PREFIX}-field-left`)).toHaveTextContent("Against");
    expect(screen.getByTestId(`${PREFIX}-field-right`)).toHaveTextContent("For");
    expect(screen.getByTestId(`${PREFIX}-field-top`)).toHaveTextContent("More");
    expect(screen.getByTestId(`${PREFIX}-field-bottom`)).toHaveTextContent("Less");
    const field = screen.getByTestId(`${PREFIX}-field`);
    expect(field.className).toContain("px-[56px]");
    expect(field.className).toContain("py-[20px]");
    const square = screen.getByTestId(FIELD_ID);
    expect(square).not.toHaveTextContent("Against");
    expect(square.className).toContain("bg-surface-container-highest");
    // The dead ground: both zero lines, in the hairline role.
    expect(screen.getByTestId(`${PREFIX}-field-zero-across`).className).toContain("bg-outline-variant");
    expect(screen.getByTestId(`${PREFIX}-field-zero-down`).className).toContain("bg-outline-variant");
  });

  it("draws a topic's own ends on the field", async () => {
    mount({}, { target: TOPIC_TARGET, axes: AFFINITY_AXES });
    await settle();
    await openPad();
    expect(screen.getByTestId(`${PREFIX}-field-left`)).toHaveTextContent("Dislike");
    expect(screen.getByTestId(`${PREFIX}-field-top`)).toHaveTextContent("Close to me");
  });

  it("puts the knob's pressed layer on while a pointer is down, and never scales it", async () => {
    mount();
    await settle();
    await openPad();
    const travel = knob().parentElement!;
    expect(travel.children).toHaveLength(1);
    fireEvent.pointerDown(screen.getByTestId(FIELD_ID), { pointerId: 1, clientX: 0, clientY: 0 });
    await settle();
    expect(travel.children).toHaveLength(2);
    const layer = travel.children[0] as HTMLElement;
    expect(layer.className).toContain("size-10");
    expect(layer.className).toContain("opacity-10");
    expect(knob().className).toContain("size-5");
    await release();
    expect(travel.children).toHaveLength(1);
  });

  it("carries a circled ? in its top-right corner, out of the commit row", async () => {
    mount();
    await settle();
    await openPad();
    const help = screen.getByTestId(`${PREFIX}-explain`);
    expect(help.className).toContain("absolute");
    expect(help.className).toContain("right-1");
    expect(help.className).toContain("top-1");
    const ring = help.firstElementChild as HTMLElement;
    expect(ring.className).toContain("size-8");
    expect(ring.className).toContain("rounded-full");
    expect(ring.className).toContain("border-outline-variant");
    expect(screen.getByTestId(`${PREFIX}-cancel`).parentElement).not.toContainElement(help);
  });

  it("sets Walk it back, Cancel and Set in ONE row, the walk-away pushed left", async () => {
    // PadStanding.md: "the pad carries four controls, Walk it back on the
    // left pushed away from Cancel and Set on the right".
    mount(standingBundle);
    await settle();
    await openPad();
    const sever = screen.getByTestId(`${PREFIX}-sever`);
    const cancel = screen.getByTestId(`${PREFIX}-cancel`);
    const set = screen.getByTestId(`${PREFIX}-set`);
    expect(sever.parentElement).toBe(cancel.parentElement);
    expect(set.parentElement).toBe(cancel.parentElement);
    expect([...cancel.parentElement!.children]).toEqual([sever, cancel, set]);
    expect(sever.className).toContain("mr-auto");
    expect(cancel.parentElement!.className).toContain("justify-end");
  });

  // jakob's hand test 2026-12-08 (1.3.6): "make it so it does not wrap. it
  // fits." The pad's content is 17rem; `Walk it back`, `Close` and
  // `Setting…` at their natural widths need 282px, so a wrapping label
  // broke `Walk it back` over two lines at Set's press (and `Cancel` +
  // `Retry` needs 273px). The row's labels never wrap: the text button gives
  // up a little of its transparent side padding instead. jsdom lays nothing
  // out, so this pins the cause — the row's `white-space` — and the headless
  // measurement in the PR holds the widths.
  it("keeps the commit row's labels on one line, Walk it back included", async () => {
    mount(standingBundle);
    await settle();
    await openPad();
    const row = screen.getByTestId(`${PREFIX}-cancel`).parentElement!;
    expect(row).toContainElement(screen.getByTestId(`${PREFIX}-sever`));
    expect(row.className.split(/\s+/)).toContain("whitespace-nowrap");
  });

  // PadFailed.md:37: "WHEN press Set -> Cancel reads Close in the same place
  // from the press itself ... AND Set keeps its own label".
  it("reads Close in Cancel's place from Set's press itself, Set keeping its own label", async () => {
    const data = mount();
    await settle();
    await openPad();
    const cancel = screen.getByTestId(`${PREFIX}-cancel`);
    expect(cancel).toHaveTextContent(/^Cancel$/);
    const commit = data.commit;
    const held: (() => void)[] = [];
    data.commit = (target, pick) =>
      new Promise((resolve) => {
        held.push(() => resolve(commit(target, pick)));
      });
    await pressSet();
    // The same element, in the same place, before any 200ms pass.
    expect(screen.getByTestId(`${PREFIX}-cancel`)).toBe(cancel);
    expect(cancel).toHaveTextContent(/^Close$/);
    expect(screen.getByRole("button", { name: "Close" })).toBe(cancel);
    expect(screen.getByTestId(`${PREFIX}-set`)).toHaveTextContent(/^Set$/);
    await settle(SETTING_AFTER_MS);
    expect(cancel).toHaveTextContent(/^Close$/);
    await act(async () => {
      for (const open of held) open();
    });
    await settle();
    expect(data.sent).toHaveLength(1);
  });

  // PadFailed.md:35, :45: nothing cancels the act once Set was pressed, a
  // Close under 200ms after the press included — the read before the
  // signing among it.
  it("lets the act go on when Close is pressed while the pick's landing is still being read", async () => {
    const data = mount();
    await settle();
    await openPad();
    const project = data.project;
    const held: (() => void)[] = [];
    data.project = (target, pick) =>
      new Promise((resolve) => {
        held.push(() => resolve(project(target, pick)));
      });
    await pressSet();
    expect(screen.getByTestId(`${PREFIX}-cancel`)).toHaveTextContent("Close");
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-cancel`));
    });
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    await act(async () => {
      for (const open of held) open();
    });
    await settle();
    expect(data.sent).toHaveLength(1);
  });

  it("keeps the pad open while Set's signing waits, saying Setting… past 200ms", async () => {
    // PadStanding.md: Set refuses a second press, the pad stays open, never
    // dims, and reads Setting… only once 200ms pass unanswered.
    const data = mount();
    await settle();
    await openPad();
    const commit = data.commit;
    const held: (() => void)[] = [];
    data.commit = (target, pick) =>
      new Promise((resolve) => {
        held.push(() => resolve(commit(target, pick)));
      });
    await pressSet();
    const set = screen.getByTestId(`${PREFIX}-set`);
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
    expect(set).toHaveTextContent("Set");
    expect(set).toHaveAttribute("aria-disabled", "true");
    expect(set).toBeEnabled();
    await settle(SETTING_AFTER_MS);
    expect(set).toHaveTextContent("Setting…");
    await pressSet();
    await act(async () => {
      for (const open of held) open();
    });
    await settle();
    expect(data.sent).toHaveLength(1);
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
  });

  it("keeps the pad at the pick with the fault and an outlined Retry when Set fails", async () => {
    // PadFailed.md.
    const data = mount();
    await settle();
    await openPad();
    const commit = data.commit;
    data.commit = createStubStanceData({ offline: true }).commit;
    await pressSet();
    await settle();
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
    const fault = screen.getByTestId(`${PREFIX}-pad-failed`);
    expect(fault).toHaveTextContent("That didn't send. Try again.");
    expect(fault).toHaveAttribute("role", "alert");
    const retry = screen.getByTestId(`${PREFIX}-set`);
    expect(retry).toHaveTextContent("Retry");
    expect(retry.className).toContain("border-outline");
    // Never on the snackbar, and nothing on the row.
    expect(screen.queryByTestId(`${PREFIX}-signed`)).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-row-line`)).toBeNull();
    data.commit = commit;
    await pressSet();
    await settle();
    expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
  });

  // NetworkError.md:13 with copy-voice's pad placement: a FORBIDDEN answer
  // reads the not-through line, never the no-answer line.
  it("keeps the pad at the pick with That didn't go through. and an outlined Retry on a FORBIDDEN", async () => {
    const data = mount();
    await settle();
    await openPad();
    data.commit = createStubStanceData({ refuse: "FORBIDDEN" }).commit;
    await pressSet();
    await settle();
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
    const fault = screen.getByTestId(`${PREFIX}-pad-failed`);
    expect(fault).toHaveTextContent("That didn't go through. Try again.");
    expect(fault).not.toHaveTextContent(/didn't send|reach the server/);
    const retry = screen.getByTestId(`${PREFIX}-set`);
    expect(retry).toHaveTextContent("Retry");
    expect(retry.className).toContain("border-outline");
    expect(screen.queryByTestId(`${PREFIX}-write-rule`)).toBeNull();
  });

  // NetworkError.md:13-19 — the rest of the answered whole-act faults on the
  // pad, each in its own line above the commit row, Retry in Set's slot.
  it.each([
    ["INTERNAL", "That didn't go through. Try again."],
    ["SIGNATURE_INVALID", "That didn't go through. Try again."],
    ["EMAIL_NOT_VERIFIED", "Verify your email first — the link is in your inbox."],
  ] as const)("keeps the pad at the pick with its line and an outlined Retry on a %s", async (code, line) => {
    const data = mount();
    await settle();
    await openPad();
    data.commit = createStubStanceData({ refuse: code }).commit;
    await pressSet();
    await settle();
    const fault = screen.getByTestId(`${PREFIX}-pad-failed`);
    expect(fault).toHaveTextContent(line);
    expect(fault).not.toHaveTextContent(/didn't send|reach the server/);
    expect(screen.getByTestId(`${PREFIX}-set`)).toHaveTextContent("Retry");
  });

  it("reads an INTERNAL the signing was answered with as not through, never the no-answer line", async () => {
    const data = mount();
    await settle();
    await openPad();
    const internal = new CombinedGraphQLErrors({ errors: [{ message: "no", extensions: { code: "INTERNAL" } }] });
    data.commit = async () => ({ kind: "failed", cause: internal });
    await pressSet();
    await settle();
    expect(screen.getByTestId(`${PREFIX}-pad-failed`)).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.getByTestId(`${PREFIX}-set`)).toHaveTextContent("Retry");
  });

  it("stands the write rule's notice where the landing and the commit row were", async () => {
    // PadWriteRule.md.
    const data = mount({ refuse: "WRITE_RULE_FAILED" });
    await settle();
    await openPad();
    await pressSet();
    await settle();
    const notice = screen.getByTestId(`${PREFIX}-write-rule`);
    expect(notice).toHaveTextContent("You've reached the signing limit");
    expect(notice).toHaveTextContent(
      "Only so much can be signed in a short time. Nothing was signed.",
    );
    expect(notice.className).toContain("bg-tertiary-container");
    expect(screen.queryByTestId(`${PREFIX}-set`)).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-cancel`)).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-landing`)).toBeNull();
    // The field and the standing stay where they were.
    expect(screen.getByTestId(FIELD_ID)).toBeInTheDocument();
    // Its own ? opens Why signing waits.
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-write-rule-help`));
    });
    expect(screen.getByTestId(`${PREFIX}-notice-help`)).toHaveAttribute("aria-label", "Why signing waits");
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-not-now`));
    });
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    expect(data.sent).toEqual([]);
  });

  it("asks the walk-back over the parked pad, and Keep it returns to the pick", async () => {
    // PadStanding.md: "the dialog Walk it all back? opens over the pad, which
    // stays parked beneath it".
    mount(standingBundle);
    await settle();
    await openPad();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-sever`));
    });
    expect(screen.getByTestId("severance-confirm")).toHaveTextContent("Walk it all back?");
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-cancel"));
    });
    expect(screen.queryByTestId("severance-confirm")).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
  });
});

// THE KEY ELSEWHERE (PadKeyAbsent.md, PadPending.md) — drawn against stubbed
// data only: no real key, no restore ever runs here.
describe("the pad with the signing key elsewhere", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  const keepPending = async () => {
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-keep-pending`));
    });
  };

  it("opens anyway, carrying the key notice where the landing and the actions would", async () => {
    const data = mount({ keyAbsent: true });
    await settle();
    await openPad();
    await settle();
    const notice = screen.getByTestId(`${PREFIX}-key-absent`);
    expect(notice).toHaveTextContent("Your key isn't on this browser");
    expect(notice).toHaveTextContent(
      "Signing needs your key, which isn't in this browser — the write waits as pending.",
    );
    expect(notice).toHaveTextContent("Restore the key with your recovery code to finish.");
    expect(notice.className).toContain("bg-tertiary-container");
    expect(notice.innerHTML).not.toContain("error");
    expect(screen.getByTestId(`${PREFIX}-restore`)).toHaveAttribute("href", "/restore");
    expect(screen.getByTestId(`${PREFIX}-key-help`)).toHaveAccessibleName("Your key");
    // No Set, no Cancel, no Walk it back, no landing line.
    for (const gone of ["set", "cancel", "sever", "landing"]) {
      expect(screen.queryByTestId(`${PREFIX}-${gone}`)).toBeNull();
    }
    // The standing, the pick's readout and the field still stand.
    expect(screen.getByTestId(`${PREFIX}-standing`)).toBeInTheDocument();
    expect(screen.getByTestId(`${PREFIX}-pick`)).toBeInTheDocument();
    expect(screen.getByTestId(FIELD_ID)).toBeInTheDocument();
    expect(data.sent).toEqual([]);
  });

  it("opens the pad on a hold too, and signs nothing", async () => {
    const data = mount({ keyAbsent: true });
    await settle();
    await hold();
    await settle();
    expect(screen.getByTestId(`${PREFIX}-key-absent`)).toBeInTheDocument();
    expect(data.sent).toEqual([]);
  });

  it("moves the pick under a drag, and still signs nothing", async () => {
    const data = mount({ keyAbsent: true });
    await settle();
    await openPad();
    await settle();
    layOutPad();
    moveKnob(HALF / 2, 0);
    await settle();
    await release();
    expect(screen.getByTestId(`${PREFIX}-exact`)).toHaveTextContent("+0.60 / +0.10");
    expect(data.sent).toEqual([]);
  });

  it("keeps the pick only by its own words, and the anchor then wears it", async () => {
    // PadPending.md: the kept pick's face, `Waiting for your key` under it,
    // and an accessible name that says what it waits on.
    const data = mount({ keyAbsent: true });
    await settle();
    await openPad();
    await settle();
    layOutPad();
    moveKnob(HALF * 0.45, -HALF * 0.1);
    await settle();
    await release();
    await keepPending();
    await settle();
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-resting-face`)).toHaveTextContent("😊");
    expect(screen.getByTestId(`${PREFIX}-kept`)).toHaveTextContent("Waiting for your key");
    expect(screen.getByTestId(`${PREFIX}-kept`)).not.toHaveTextContent("Still settling");
    expect(control()).toHaveAccessibleName(
      "Your opinion on this post, waiting for your key: Like this, +0.55 / +0.20.",
    );
    expect(data.sent).toEqual([]);
    // Tapping the kept face opens the pad again, holding the kept pick.
    await openPad();
    await settle();
    expect(screen.getByTestId(`${PREFIX}-exact`)).toHaveTextContent("+0.55 / +0.20");
    expect(screen.getByTestId(`${PREFIX}-key-absent`)).toBeInTheDocument();
  });

  it("drops the pick on a press outside, as a Cancel would", async () => {
    mount({ keyAbsent: true });
    await settle();
    await openPad();
    await settle();
    await act(async () => {
      fireEvent.pointerDown(screen.getByTestId(`${PREFIX}-scrim`), { pointerId: 3 });
    });
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-kept`)).toBeNull();
  });

  it("carries the pad's one ?: the notice's, never the pad's own beside it", async () => {
    // PadKeyAbsent draws no pad "?" over the notice's — at most one per screen.
    mount({ keyAbsent: true });
    await settle();
    await openPad();
    await settle();
    expect(screen.getByTestId(`${PREFIX}-key-help`)).toBeInTheDocument();
    expect(screen.queryByTestId(`${PREFIX}-explain`)).toBeNull();
  });

  it("opens the Your key text from the notice's ?", async () => {
    mount({ keyAbsent: true });
    await settle();
    await openPad();
    await settle();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-key-help`));
    });
    const help = screen.getByTestId(`${PREFIX}-notice-help`);
    expect(help).toHaveTextContent("Your key");
    // PadKeyAbsent.md (round 21): the pad's dialog says only what the notice
    // does not — never again that signing needs the key.
    expect(help).toHaveTextContent(
      "Your key lives where you made it or last restored it, never held by CoGra — nothing is signed in your name without it.",
    );
    expect(help).toHaveTextContent(
      "Your recovery code brings it here. A pick you keep waits on this browser until then, and you review every kept pick before it's signed.",
    );
    expect(help).not.toHaveTextContent("Signing needs your key");
  });

  it("replaces a pick kept on the same target, and keeps several targets at once", async () => {
    // PadKeyAbsent.md:31,35.
    await keepPick("u1", { kind: "post", id: "other" }, { pDirected: 0.3, pInterest: 0.3 });
    await keepPick("u1", { kind: "post", id: "post-1" }, { pDirected: 0.1, pInterest: 0.1 });
    mount({ keyAbsent: true });
    await settle();
    await openPad();
    await settle();
    expect(screen.getByTestId(`${PREFIX}-exact`)).toHaveTextContent("+0.10 / +0.10");
    layOutPad();
    moveKnob(HALF * 0.45, -HALF * 0.1);
    await settle();
    await release();
    await keepPending();
    await settle();
    const kept = await listKeptPicks("u1");
    expect(kept.map((k) => [k.target.id, k.pick])).toEqual([
      ["other", { pDirected: 0.3, pInterest: 0.3 }],
      ["post-1", { pDirected: 0.55, pInterest: 0.2 }],
    ]);
  });

  it("drops Restore the key and says so when the account has no backup, keeping Keep it pending", async () => {
    // PadKeyAbsent.md:49; KeyElsewhereNoBackup.md:15-17.
    mount({ keyAbsent: true, noBackup: true });
    await settle();
    await openPad();
    await settle();
    const notice = screen.getByTestId(`${PREFIX}-key-absent`);
    expect(notice).toHaveTextContent(
      "This account has no backup, so the key can't be brought here yet. Make a recovery code on the device that holds it, then restore it here. Until then, anything you sign waits as pending.",
    );
    expect(notice).not.toHaveTextContent("Restore the key with your recovery code to finish.");
    expect(screen.queryByTestId(`${PREFIX}-restore`)).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-keep-pending`)).toHaveTextContent("Keep it pending, restore later");
  });

  it("carries the same notice in the alternates, in place of the landing and the actions", async () => {
    // §8.6: the alternates replace the pad everywhere, the key notice included.
    const data = mount({ keyAbsent: true }, { mode: "sliders" });
    await settle();
    await openPad();
    await settle();
    const dialog = screen.getByTestId("stance-alternates");
    expect(dialog).toContainElement(screen.getByTestId(`${PREFIX}-key-absent`));
    for (const gone of ["stance-alt-commit", "stance-alt-cancel", "stance-alt-help"]) {
      expect(screen.queryByTestId(gone)).toBeNull();
    }
    await keepPending();
    await settle();
    expect(screen.queryByTestId("stance-alternates")).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-kept`)).toHaveTextContent("Waiting for your key");
    expect(data.sent).toEqual([]);
  });

  // PadKeyAbsent.md:23 WHEN the alternates open GIVEN the signing key is not
  // on this device -> the pad's key notice where the landing line and the
  // action row were, Your key isn't on this browser over its two lines and
  // Restore the key, with Keep it pending, restore later under it AND NEVER
  // Sign it, Cancel or Walk it back stands.
  it("draws the alternates' keyAbsent face: the notice over Restore, Keep it pending under it, no commit row", async () => {
    mount({ keyAbsent: true, seed: { "post-1": { records: [{ pDirected: 0.5, pInterest: 0.5 }] } } }, { mode: "sliders" });
    await settle();
    await openPad();
    await settle();
    const dialog = screen.getByTestId("stance-alternates");
    const notice = within(dialog).getByTestId(`${PREFIX}-key-absent`);
    expect(notice).toHaveTextContent("Your key isn't on this browser");
    expect(notice).toHaveTextContent(
      "Signing needs your key, which isn't in this browser — the write waits as pending.",
    );
    expect(notice).toHaveTextContent("Restore the key with your recovery code to finish.");
    expect(within(notice).getByTestId(`${PREFIX}-restore`)).toHaveTextContent("Restore the key");
    const keep = within(dialog).getByTestId(`${PREFIX}-keep-pending`);
    expect(keep).toHaveTextContent("Keep it pending, restore later");
    expect(notice.compareDocumentPosition(keep) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const gone of ["stance-alt-commit", "stance-alt-cancel", "stance-alt-sever", `${PREFIX}-landing`]) {
      expect(screen.queryByTestId(gone)).toBeNull();
    }
  });

  // PadKeyAbsent.md:27 WHEN press outside the alternates or press the system's
  // Back GIVEN the signing key is not on this device -> the alternates close
  // AND the pick is dropped AND NEVER the pick is kept.
  it("drops the pick when the alternates are left by the scrim, keeping nothing", async () => {
    const data = mount({ keyAbsent: true }, { mode: "sliders" });
    await settle();
    await openPad();
    await settle();
    const dialog = screen.getByTestId("stance-alternates");
    await act(async () => {
      fireEvent.click(dialog);
    });
    await settle();
    expect(screen.queryByTestId("stance-alternates")).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-kept`)).toBeNull();
    expect(data.sent).toEqual([]);
  });
});

// PadPending.md — the anchor while the key is elsewhere and a pick waits.
describe("a pick kept pending, the key elsewhere", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  it("wears the kept pick's face and Waiting for your key, the bundle untouched", async () => {
    await keepPick("u1", { kind: "post", id: "post-1" }, { pDirected: 0.55, pInterest: 0.2 });
    const data = mount({ keyAbsent: true });
    await settle();
    expect(screen.getByTestId(`${PREFIX}-resting-face`)).toHaveTextContent("😊");
    expect(screen.getByTestId(`${PREFIX}-kept`)).toHaveTextContent("Waiting for your key");
    expect(control()).toHaveAccessibleName(
      "Your opinion on this post, waiting for your key: Like this, +0.55 / +0.20.",
    );
    expect(data.recordsOf("post-1")).toEqual([]);
  });

  it("opens the pad holding the kept pick on a hold, and signs nothing", async () => {
    await keepPick("u1", { kind: "post", id: "post-1" }, { pDirected: 0.55, pInterest: 0.2 });
    const data = mount({ keyAbsent: true });
    await settle();
    await hold();
    await settle();
    expect(screen.getByTestId(`${PREFIX}-key-absent`)).toBeInTheDocument();
    expect(screen.getByTestId(`${PREFIX}-exact`)).toHaveTextContent("+0.55 / +0.20");
    expect(data.sent).toEqual([]);
  });
});

// PadPendingReview.md — the anchor once the key is back and the review was left unsigned.
describe("a pick kept pending, the key back", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  it("wears the kept pick's face and Waiting for your review, never Still settling", async () => {
    await keepPick("u1", { kind: "post", id: "post-1" }, { pDirected: 0.55, pInterest: 0.2 });
    mount();
    await settle();
    expect(screen.getByTestId(`${PREFIX}-resting-face`)).toHaveTextContent("😊");
    const line = screen.getByTestId(`${PREFIX}-kept`);
    expect(line).toHaveTextContent("Waiting for your review");
    expect(line).not.toHaveTextContent("Waiting for your key");
    expect(line).not.toHaveTextContent("Still settling");
    expect(control()).toHaveAccessibleName(
      "Your opinion on this post, waiting for your review: Like this, +0.55 / +0.20.",
    );
  });

  it("opens the kept picks' review on a tap — never the key notice, never a pad", async () => {
    await keepPick("u1", { kind: "post", id: "post-1" }, { pDirected: 0.55, pInterest: 0.2 });
    mount();
    await settle();
    await openPad();
    await settle();
    expect(navigated).toEqual(["/kept-picks?from=%2F"]);
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-key-absent`)).toBeNull();
  });

  it("opens the review on a hold too, and the hold signs nothing", async () => {
    await keepPick("u1", { kind: "post", id: "post-1" }, { pDirected: 0.55, pInterest: 0.2 });
    const data = mount();
    await settle();
    await hold();
    await settle();
    expect(navigated).toEqual(["/kept-picks?from=%2F"]);
    expect(data.sent).toEqual([]);
  });

  it("waits for the key again once the key leaves this device", async () => {
    // PadPendingReview.md:19 / PadPending.md:21.
    await keepPick("u1", { kind: "post", id: "post-1" }, { pDirected: 0.55, pInterest: 0.2 });
    mount({ keyAbsent: true });
    await settle();
    expect(screen.getByTestId(`${PREFIX}-kept`)).toHaveTextContent("Waiting for your key");
    await openPad();
    await settle();
    expect(screen.getByTestId(`${PREFIX}-key-absent`)).toBeInTheDocument();
    expect(navigated).toEqual([]);
  });

  it("wears Still settling under the face once the batch is signed, until the record is ordered", async () => {
    // PadPendingReview.md:21 — `Still settling`, never `Waiting for your review`.
    markSettling([{ kind: "post", id: "post-1" }]);
    mount({
      seed: { "post-1": { records: [{ pDirected: 0.55, pInterest: 0.2 }] } },
      unorderedRecords: 1,
    });
    await settle();
    expect(screen.queryByTestId(`${PREFIX}-kept`)).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-settling`)).toHaveTextContent("Still settling");
  });

  it("drops Still settling once the ordered read counts the record", async () => {
    markSettling([{ kind: "post", id: "post-1" }]);
    mount({ seed: { "post-1": { records: [{ pDirected: 0.55, pInterest: 0.2 }] } } });
    await settle();
    await settle();
    expect(screen.queryByTestId(`${PREFIX}-settling`)).toBeNull();
  });
});

describe("the touch path", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  it("keeps the browser from claiming the drag as a scroll", async () => {
    mount();
    await settle();
    expect(control().className).toContain("touch-none");
    await openPad();
    expect(screen.getByTestId(`${PREFIX}-pad`).className).toContain("touch-none");
    expect(screen.getByTestId(FIELD_ID).className).toContain("touch-none");
  });

  it("keeps a long press from becoming a context menu instead of a gesture", async () => {
    mount();
    await settle();
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    await act(async () => {
      control().dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    // The selection callout is the same interruption by another name: the
    // app's root takes selection from all chrome (globals.css, seam 631,
    // pinned in `selectable-content.test.tsx`), and the control never opts in.
    expect(control().className).not.toContain("cg-selectable");
  });
});

describe("the touches the control owns", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  /**
   * The control inside a surface that acts on the same events — a feed
   * card wrapping its content in a link is the real case. §8.3: opening
   * the pad must never also open the post, and dismissing it must never
   * navigate.
   */
  function mountInHost() {
    const data = createStubStanceData();
    const host = vi.fn();
    renderWithProviders(
      <div data-testid="host-surface" onClick={host} onPointerDown={host} onPointerUp={host}>
        <StanceControl target={TARGET} testIdPrefix={PREFIX} />
      </div>,
      { store: signedInStore(), stanceData: data },
    );
    return { data, host };
  }

  it("keeps a tap on the resting target off the surface underneath", async () => {
    const { host } = mountInHost();
    await settle();
    await act(async () => {
      fireEvent.pointerDown(control(), { pointerId: 1, clientX: 0, clientY: 0 });
      fireEvent.pointerUp(control(), { pointerId: 1 });
      fireEvent.click(control());
    });
    expect(host).not.toHaveBeenCalled();
  });

  it("keeps the tap that opens the pad off the surface underneath", async () => {
    const { host } = mountInHost();
    await settle();
    await openPad();
    await release();
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
    expect(host).not.toHaveBeenCalled();
  });

  it("keeps the hold that signs, and its lift, off the surface underneath", async () => {
    const { data, host } = mountInHost();
    await settle();
    await hold();
    expect(data.sent).toHaveLength(1);
    expect(host).not.toHaveBeenCalled();
  });

  it("keeps the open pad's own touches off the surface underneath", async () => {
    const { host } = mountInHost();
    await settle();
    await openPad();
    await release();
    const field = screen.getByTestId(FIELD_ID);
    await act(async () => {
      fireEvent.pointerDown(field, { pointerId: 1, clientX: 0, clientY: 0 });
      fireEvent.pointerUp(field, { pointerId: 1 });
    });
    expect(host).not.toHaveBeenCalled();
  });

  it("keeps the dismissal off the surface underneath", async () => {
    const { host } = mountInHost();
    await settle();
    await openPad();
    await release();
    await act(async () => {
      fireEvent.pointerDown(screen.getByTestId(`${PREFIX}-scrim`), { pointerId: 3 });
    });
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    expect(host).not.toHaveBeenCalled();
  });

  it("covers everything behind the open pad rather than a patch of it", async () => {
    mount();
    await settle();
    await openPad();
    const scrim = screen.getByTestId(`${PREFIX}-scrim`);
    expect(scrim.className).toContain("fixed");
    expect(scrim.className).toContain("inset-0");
    // Over the band and the bar too (z-40, above both), the pad after it.
    expect(scrim.className).toContain("z-40");
    expect(screen.getByTestId(`${PREFIX}-pad`).className).toContain("z-40");
    expect(scrim.compareDocumentPosition(screen.getByTestId(`${PREFIX}-pad`)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("dims what it covers with the dialog's wash (PadStanding.jsx)", async () => {
    // jakob's round-6 item 1: the ordinary pad drew no wash at all.
    mount();
    await settle();
    await openPad();
    const scrim = screen.getByTestId(`${PREFIX}-scrim`);
    expect(scrim.className).toContain("bg-scrim/50");
    expect(scrim.className).toContain("cg-scrim-in");
    // Portalled to the document, so no card's stacking context can hold it
    // under the band or the bar.
    expect(scrim.parentElement).toBe(document.body);
  });

  it("takes the scrim away with the pad, so a closed control blocks nothing", async () => {
    mount();
    await settle();
    await openPad();
    await release();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-cancel`));
    });
    expect(screen.queryByTestId(`${PREFIX}-scrim`)).toBeNull();
  });
});

describe("where the pad blooms", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  /** The parked spot: lower centre, whatever the viewport (§8.3). */
  const expectParked = () => {
    const pad = screen.getByTestId(`${PREFIX}-pad`);
    expect(pad.style.position).toBe("fixed");
    // Centred around its own width without a transform, so the bloom's
    // rise owns `transform` (`pad-parking.ts`).
    expect(pad.style.left).toBe("0px");
    expect(pad.style.right).toBe("0px");
    expect(pad.style.transform).toBe("");
    // The 16px count from the safe edge (pad-parking.ts: the inset rides every parking).
    expect(pad.style.bottom).toBe(`calc(${PAD_PARK_INSET_PX}px + env(safe-area-inset-bottom, 0px))`);
    // Nothing is anchored, so nothing measured a target into a `top`.
    expect(pad.style.top).toBe("");
  };

  it("parks 16px above the bottom bar where the surface has one (PadStanding.md)", async () => {
    mount({}, { barBeneath: true });
    await settle();
    await openPad();
    expect(screen.getByTestId(`${PREFIX}-pad`).style.bottom).toBe(
      "calc(80px + env(safe-area-inset-bottom, 0px))",
    );
  });

  it("parks at the lower centre on a desktop viewport", async () => {
    setViewport(1280, 800);
    mount();
    await settle();
    await openPad();
    expectParked();
  });

  it("parks at the same lower centre on a phone viewport", async () => {
    setViewport(360, 640);
    mount();
    await settle();
    await openPad();
    expectParked();
  });

  it("takes the same spot wherever the target and the press are", async () => {
    // §8.3: "the same place every time, regardless of which control
    // opened it" — muscle memory is part of the control.
    for (const [left, top] of [
      [0, 0],
      [1024 - BUTTON_BOX.width, 0],
      [0, 768 - BUTTON_BOX.height],
      [1024 - BUTTON_BOX.width, 768 - BUTTON_BOX.height],
    ] as const) {
      stubBox(PREFIX, { left, top, ...BUTTON_BOX });
      mount();
      await settle();
      // The tap lands far from the target the pad belongs to.
      await act(async () => {
        fireEvent.pointerDown(control(), { pointerId: 1, clientX: 900, clientY: 40 });
        fireEvent.pointerUp(control(), { pointerId: 1 });
        fireEvent.click(control(), { clientX: 900, clientY: 40 });
      });
      expectParked();
      await act(async () => {
        fireEvent.click(screen.getByTestId(`${PREFIX}-cancel`));
      });
      screen.getByTestId(PREFIX).remove();
    }
  });

  it("does not move when the viewport changes under it", async () => {
    // The keyboard, a rotation: an anchored pad re-measures and jumps.
    // A parked one has no measurement to invalidate.
    mount();
    await settle();
    await openPad();
    setViewport(360, 640);
    await act(async () => {
      window.dispatchEvent(new Event("resize"));
    });
    expectParked();
  });

  it("keeps a pad taller than the screen scrollable rather than off it", async () => {
    setViewport(360, 380);
    mount();
    await settle();
    await openPad();
    const pad = screen.getByTestId(`${PREFIX}-pad`);
    expect(pad.style.maxHeight).toBe(`calc(100dvh - ${PAD_PARK_INSET_PX * 2}px)`);
    expect(pad.className).toContain("overflow-y-auto");
  });
});

describe("the readout", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  // A fold that is deliberately NOT a sum: any client-side arithmetic
  // would disagree with it, so these assertions fail if the control ever
  // computes standing or a landing instead of reading them.
  const lastWins: StubStanceOptions["fold"] = (records) =>
    records.length === 0 ? ORIGIN : records[records.length - 1];

  it("shows the standing the fold reports, not one it derived", async () => {
    mount({
      fold: lastWins,
      seed: {
        "post-1": {
          records: [
            { pDirected: 0.9, pInterest: 0.9 },
            { pDirected: -0.9, pInterest: -0.9 },
          ],
        },
      },
    });
    // A summing client would read (0, 0) — severed. The fold says
    // otherwise, and the fold is what the readout shows.
    await settle();
    expect(control()).toHaveAccessibleName(/Absolutely not/);
    expect(control()).toHaveTextContent("💀");
  });

  it("shows the pick's face and its geek pair live with the drag, never its words", async () => {
    // StanceReadout.prompt.md: "Face and pair — never the anchor's words as
    // well"; the pair always in the markup, in a `cg-exact` span.
    mount({ fold: lastWins });
    await settle();
    await openPad();
    layOutPad();
    expect(screen.getByTestId(`${PREFIX}-exact`)).toHaveTextContent("+0.10 / +0.10");
    expect(screen.getByTestId(`${PREFIX}-exact`).className).toContain("cg-exact");
    moveKnob(HALF * 0.3, -HALF * 0.1);
    await settle();
    expect(screen.getByTestId(`${PREFIX}-exact`)).toHaveTextContent("+0.40 / +0.20");
    expect(screen.getByTestId(`${PREFIX}-face`)).toHaveTextContent("😊");
    expect(screen.getByTestId(`${PREFIX}-face`)).not.toHaveTextContent("Like this");
  });

  it("labels the three readouts Current opinion, Your pick and Resulting opinion", async () => {
    mount({ seed: { "post-1": { records: [{ pDirected: 0.3, pInterest: 0.2 }] } } });
    await settle();
    await openPad();
    expect(screen.getByTestId(`${PREFIX}-standing-label`)).toHaveTextContent("Current opinion");
    expect(screen.getByTestId(`${PREFIX}-pick-label`)).toHaveTextContent("Your pick");
    expect(screen.getByTestId(`${PREFIX}-landing-label`)).toHaveTextContent("Resulting opinion");
    // Each pair is the geek reading; the faces are what paint by default.
    for (const part of ["standing-exact", "exact", "landing-exact"]) {
      expect(screen.getByTestId(`${PREFIX}-${part}`).className).toContain("cg-exact");
    }
  });

  it("names the opinion and the axes for a reader with no field in front of them", async () => {
    mount({ fold: lastWins });
    await settle();
    await openPad();
    expect(screen.getByTestId(`${PREFIX}-pick`)).toHaveTextContent(
      "Your pick: Nice, For or against +0.10, How much reaches you +0.10",
    );
  });

  it("speaks a moving pick only once it has rested 500ms", async () => {
    mount();
    await settle();
    await openPad();
    layOutPad();
    const spoken = () => screen.getByTestId(`${PREFIX}-pick`).querySelector(".sr-only");
    moveKnob(HALF * 0.3, -HALF * 0.1);
    await settle(100);
    // Drawn at once, spoken once it rests.
    expect(screen.getByTestId(`${PREFIX}-exact`)).toHaveTextContent("+0.40 / +0.20");
    expect(spoken()).toHaveTextContent("+0.10");
    await settle(500);
    expect(spoken()).toHaveTextContent("For or against +0.40, How much reaches you +0.20");
  });

  it("shows where the pick lands the bundle, as its own line", async () => {
    mount({ fold: lastWins, seed: { "post-1": { records: [{ pDirected: 0.9, pInterest: 0.9 }] } } });
    await settle();
    await openPad();
    layOutPad();
    moveKnob(-2 * HALF, 2 * HALF);
    await act(async () => {});
    // The PICK's face, from the anchor table (§8.4).
    expect(screen.getByTestId(`${PREFIX}-face`)).toHaveTextContent("💀");
    // The LANDING is its own readout and its own number: the raw sums are
    // (+0.90, +0.90), so a (−1, −1) pick lands at (−0.10, −0.10).
    expect(screen.getByTestId(`${PREFIX}-landing-label`)).toHaveTextContent("Resulting opinion");
    expect(screen.getByTestId(`${PREFIX}-landing-face`)).toHaveTextContent("😑");
    expect(screen.getByTestId(`${PREFIX}-landing-exact`)).toHaveTextContent("−0.10 / −0.10");
    // The word reaches a screen reader only (StanceReadout.prompt.md), once
    // the pick has rested.
    await settle(500);
    expect(screen.getByTestId(`${PREFIX}-landing`).querySelector(".sr-only")).toHaveTextContent(
      "Resulting opinion: Meh",
    );
    // The STANDING is still the fold's own answer, never derived here.
    expect(screen.getByTestId(`${PREFIX}-standing-label`)).toHaveTextContent("Current opinion");
    expect(screen.getByTestId(`${PREFIX}-standing-face`)).toHaveTextContent("🔥");
    expect(screen.getByTestId(`${PREFIX}-standing-exact`)).toHaveTextContent("+0.90 / +0.90");
  });

  it("keeps the two lines apart, one above the field and one below it", async () => {
    mount({ fold: lastWins, seed: { "post-1": { records: [{ pDirected: 0.9, pInterest: 0.9 }] } } });
    await settle();
    await openPad();
    const field = screen.getByTestId(FIELD_ID);
    const standing = screen.getByTestId(`${PREFIX}-standing`);
    const landing = screen.getByTestId(`${PREFIX}-landing`);
    expect(standing).not.toBe(landing);
    // DOCUMENT_POSITION_FOLLOWING: the field comes after the standing,
    // and the landing after the field.
    expect(standing.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(field.compareDocumentPosition(landing) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("reads a one-zero landing as its state under 🤔 (jakob 2026-10-20)", async () => {
    // Raw sums that the default's +0.10 cancels on the first axis exactly.
    mount({ rawSum: () => ({ pDirected: -0.1, pInterest: 0 }), seed: { "post-1": { records: [ORIGIN] } } });
    await settle();
    await openPad();
    layOutPad();
    // Valence at zero, connection alive: the axis wording follows.
    moveKnob(0, -HALF);
    expect(screen.getByTestId(`${PREFIX}-landing-label`)).toHaveTextContent("Resulting opinion");
    expect(screen.getByTestId(`${PREFIX}-landing-zero`)).toHaveTextContent("🤔");
    expect(screen.getByTestId(`${PREFIX}-landing`)).toHaveTextContent(
      "Interested, no side taken — this won't shape anyone's feed.",
    );
  });

  it("opens the 🤔's three lines in place, Set waiting while they show", async () => {
    // PadStanding.md: "WHEN tap the landing's 🤔 -> its three lines replace
    // the pad's body in place, Back to the pad under them AND Set is
    // disabled while they show AND NEVER a dialog opens".
    const data = mount({ rawSum: () => ({ pDirected: -0.1, pInterest: 0 }), seed: { "post-1": { records: [ORIGIN] } } });
    await settle();
    await openPad();
    layOutPad();
    moveKnob(0, -HALF);
    await release();
    const door = screen.getByTestId(`${PREFIX}-landing-zero`);
    expect(door).toHaveAccessibleName("Interested, no side taken");
    await act(async () => {
      fireEvent.click(door);
    });
    const lines = screen.getByTestId(`${PREFIX}-explanation`);
    expect(lines.querySelectorAll("p")).toHaveLength(3);
    expect(lines).toHaveTextContent("It still counts among your opinions.");
    expect(lines).toHaveTextContent("It shapes no one's feed, and nothing passes on through you.");
    expect(lines).toHaveTextContent("Walk it back is different: its own act, confirmed, that leaves a clean slate.");
    expect(screen.queryByTestId(FIELD_ID)).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-set`)).toBeDisabled();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-explain-back`));
    });
    expect(screen.getByTestId(FIELD_ID)).toBeInTheDocument();
    expect(data.sent).toEqual([]);
  });

  it("reads the other axis's zero by the sign of the number that stands", async () => {
    mount({ rawSum: () => ({ pDirected: 0, pInterest: -0.1 }), seed: { "post-1": { records: [ORIGIN] } } });
    await settle();
    await openPad();
    layOutPad();
    moveKnob(HALF, 0);
    expect(screen.getByTestId(`${PREFIX}-landing`)).toHaveTextContent(
      "For it, no interest either way — this won't shape anyone's feed.",
    );
  });

  it("moves the landing with the drag, without waiting on a round trip", async () => {
    // §8.3: "the landing is a local fold (clip of sum plus pick)
    // recomputed live under the drag, with no round trip and no visible
    // lag." No timer is advanced anywhere in this test.
    mount({ seed: { "post-1": { records: [{ pDirected: 0.3, pInterest: 0.2 }] } } });
    await settle();
    await openPad();
    layOutPad();
    // (+0.30, +0.20) plus the default moved to (+0.50, +0.30), then (+0.70, +0.50).
    moveKnob(HALF * 0.4, -HALF * 0.2);
    await act(async () => {});
    expect(screen.getByTestId(`${PREFIX}-landing`)).toHaveTextContent("+0.80 / +0.50");
    moveKnob(HALF * 0.6, -HALF * 0.4);
    await act(async () => {});
    expect(screen.getByTestId(`${PREFIX}-landing`)).toHaveTextContent("+1.00 / +0.70");
  });

  it("folds against the served RAW sums, not the fold the standing shows", async () => {
    // The guard: raw sums that no client-side arithmetic on `current`
    // could produce. The standing is the LAST record, the raw sum is a
    // different number again, and only one of them gives this landing.
    mount({
      fold: lastWins,
      rawSum: () => ({ pDirected: 0.25, pInterest: -0.5 }),
      seed: {
        "post-1": {
          records: [
            { pDirected: 0.9, pInterest: 0.9 },
            { pDirected: -0.8, pInterest: 0.1 },
          ],
        },
      },
    });
    await settle();
    await openPad();
    layOutPad();
    moveKnob(HALF * 0.5, 0);
    await act(async () => {});
    // 0.25 + 0.60 and −0.50 + 0.10 — neither the standing (−0.80, +0.10)
    // nor a sum of the records (+0.10, +1.00) lands here.
    expect(screen.getByTestId(`${PREFIX}-landing`)).toHaveTextContent("+0.85 / −0.40");
  });

  it("clips a landing the raw sums push past the edge", async () => {
    // "Clipped is not hidden" (§8.3): the raw sum carries the history,
    // and the landing shows the fold the graph actually reads.
    mount({ rawSum: () => ({ pDirected: 4, pInterest: 4 }), seed: { "post-1": { records: [ORIGIN] } } });
    await settle();
    await openPad();
    layOutPad();
    moveKnob(HALF, -HALF);
    await act(async () => {});
    expect(screen.getByTestId(`${PREFIX}-landing`)).toHaveTextContent("+1.00 / +1.00");
  });

  it("does not call a pick severance when the raw sums say it is nowhere near", async () => {
    // The bug raw sums exist to stop: against a CLIPPED (+1, +1) a
    // (−1, −1) pick reads as severance, while the graph lands at
    // (+4, +4) and nothing of the sort happens.
    mount({ rawSum: () => ({ pDirected: 5, pInterest: 5 }), seed: { "post-1": { records: [ORIGIN] } } });
    await settle();
    await openPad();
    layOutPad();
    moveKnob(-2 * HALF, 2 * HALF);
    await act(async () => {});
    const line = screen.getByTestId(`${PREFIX}-landing`);
    expect(line).not.toHaveTextContent("back to nothing");
    expect(line).toHaveTextContent("+1.00 / +1.00");
  });

  it("says nothing about a landing while the standing is still unknown", async () => {
    // A landing needs a bundle to land in; guessing at one is worse than
    // saying so.
    mount({ offline: true });
    await settle();
    await openPad();
    expect(screen.getByTestId(`${PREFIX}-landing`)).toHaveTextContent(
      "Adding it up…",
    );
  });

  it("names a landing that reaches severance as what it nets, not as a reading", async () => {
    // Raw sums the default's (+0.10, +0.10) nets to exactly the origin:
    // both axes at zero, which the fold flags as severance.
    mount({
      rawSum: () => ({ pDirected: -0.1, pInterest: -0.1 }),
      seed: { "post-1": { records: [ORIGIN] } },
    });
    await settle();
    await openPad();
    layOutPad();
    expect(screen.getByTestId(`${PREFIX}-landing`)).toHaveTextContent(
      "This takes you back to zero.",
    );
  });

  it("counts pending stances in every read it makes", async () => {
    const data = mount({ seed: { "post-1": { records: [TAP_DEFAULT] } } });
    await settle();
    await openPad();
    expect(data.pendingFlags.length).toBeGreaterThan(0);
    expect(data.pendingFlags.every((flag) => flag)).toBe(true);
  });
});

describe("severance", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  // Dragging past the field clamps to exactly ±1, so the stand-in's sum
  // against a (+1, +1) history is exactly (0, 0) — the assertion is about
  // the branch, not about floating point.
  const dragToFarCorner = async () => {
    await dragAndSet(-500, 700);
  };

  it("confirms a pick that lands at zero rather than refusing it", async () => {
    const data = mount({ seed: { "post-1": { records: [{ pDirected: 1, pInterest: 1 }] } } });
    await settle();
    await openPad();
    await dragToFarCorner();
    expect(screen.getByTestId("severance-confirm")).toBeInTheDocument();
    expect(data.sent).toEqual([]);
  });

  /** Holds every landing read the control makes until the test lets it go. */
  const holdProjections = (data: ReturnType<typeof mount>) => {
    const project = data.project;
    const held: (() => void)[] = [];
    data.project = (target, pick) =>
      new Promise((resolve) => {
        held.push(() => resolve(project(target, pick)));
      });
    return held;
  };

  /** Drag to a landing and let go, the pad parked on it, Set not yet pressed. */
  const parkAt = async (clientX: number, clientY: number) => {
    layOutPad();
    moveKnob(clientX, clientY);
    await settle();
    await release();
  };

  // SeveranceConfirm.md:3: "WHEN tap Set GIVEN the pick lands at (0, 0)" —
  // the pad's line already reads This takes you back to zero. (PadStanding.md:79),
  // so the dialog rises at the tap from what the pad shows, and the pad's
  // Cancel stays Cancel: Set signs nothing here, it asks (:49).
  it("opens the walk-back's dialog at Set's tap when the pad's line already says zero", async () => {
    const data = mount({ seed: { "post-1": { records: [{ pDirected: 1, pInterest: 1 }] } } });
    await settle();
    await openPad();
    await parkAt(-500, 700);
    expect(screen.getByTestId(`${PREFIX}-landing`)).toHaveTextContent("This takes you back to zero.");
    const held = holdProjections(data);
    await pressSet();
    expect(screen.getByTestId("severance-confirm")).toBeInTheDocument();
    expect(screen.getByTestId(`${PREFIX}-cancel`)).toHaveTextContent(/^Cancel$/);
    await act(async () => {
      for (const open of held) open();
    });
    await settle();
    expect(screen.getByTestId("severance-confirm")).toBeInTheDocument();
    expect(screen.getByTestId(`${PREFIX}-cancel`)).toHaveTextContent(/^Cancel$/);
    expect(data.sent).toEqual([]);
  });

  // EmptySignConfirm.md:3, :7: the pad's line already reads Says nothing., so
  // Set's tap raises the ask at once, and Cancel stays Cancel (:47).
  it("opens the empty sign's ask at Set's tap when the pad's line already says nothing", async () => {
    const data = mount();
    await settle();
    await openPad();
    await parkAt(-0.1 * HALF, 0.1 * HALF);
    expect(screen.getByTestId(`${PREFIX}-landing`)).toHaveTextContent("Says nothing.");
    const held = holdProjections(data);
    await pressSet();
    expect(screen.getByTestId("empty-sign-confirm")).toBeInTheDocument();
    expect(screen.getByTestId(`${PREFIX}-cancel`)).toHaveTextContent(/^Cancel$/);
    await act(async () => {
      for (const open of held) open();
    });
    await settle();
    expect(screen.getByTestId("empty-sign-confirm")).toBeInTheDocument();
    expect(data.sent).toEqual([]);
  });

  // The served raw sums say the default lands at zero; the fresh read, folding
  // the records themselves, says it does not — the standing moved meanwhile.
  const staleZero = () =>
    mount({
      rawSum: () => ({ pDirected: -0.1, pInterest: -0.1 }),
      seed: { "post-1": { records: [ORIGIN] } },
    });

  it("takes the tap's dialog down over the parked pad when the fresh read lands elsewhere", async () => {
    const data = staleZero();
    await settle();
    await openPad();
    layOutPad();
    expect(screen.getByTestId(`${PREFIX}-landing`)).toHaveTextContent("This takes you back to zero.");
    await pressSet();
    await settle();
    expect(screen.queryByTestId("severance-confirm")).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
    expect(screen.getByTestId(`${PREFIX}-cancel`)).toHaveTextContent(/^Cancel$/);
    expect(data.sent).toEqual([]);
  });

  it("signs nothing from the tap's dialog pressed before a fresh read that disagrees", async () => {
    const data = staleZero();
    await settle();
    await openPad();
    layOutPad();
    const held = holdProjections(data);
    await pressSet();
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-proceed"));
    });
    await act(async () => {
      for (const open of held) open();
    });
    await settle();
    expect(data.sent).toEqual([]);
    expect(screen.queryByTestId("severance-confirm")).toBeNull();
  });

  it("signs the tap's dialog pressed before a fresh read that agrees, once", async () => {
    const data = mount({ seed: { "post-1": { records: [{ pDirected: 1, pInterest: 1 }] } } });
    await settle();
    await openPad();
    await parkAt(-500, 700);
    const held = holdProjections(data);
    await pressSet();
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-proceed"));
    });
    expect(data.sent).toEqual([]);
    await act(async () => {
      for (const open of held) open();
    });
    await settle();
    expect(data.sent).toHaveLength(1);
    expect(screen.queryByTestId("severance-confirm")).toBeNull();
  });

  /**
   * Answers each landing read the next way queued: offline, agreeing (the
   * real fold), or disagreeing (a landing away from zero).
   */
  const scriptProjections = (data: ReturnType<typeof mount>, answers: ("fail" | "real" | "away")[]) => {
    const project = data.project;
    data.project = async (target, pick) => {
      const next = answers.shift() ?? "real";
      // Each read answers 50ms on, so a press can land while it is out.
      await new Promise((resolve) => setTimeout(resolve, 50));
      if (next === "fail") return createStubStanceData({ offline: true }).project(target, pick);
      if (next === "away") return project(target, { pDirected: 1, pInterest: 1 });
      return project(target, pick);
    };
  };

  const proceed = async () => {
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-proceed"));
    });
    await settle(100);
  };

  const seversAtTap = async () => {
    const data = mount({ seed: { "post-1": { records: [{ pDirected: 1, pInterest: 1 }] } } });
    await settle();
    await openPad();
    await parkAt(-500, 700);
    return data;
  };

  // Nothing a tap raised signs without one fresh read that agrees: a failed
  // read is read again by the next press.
  it("signs the tap's dialog only once a read agrees after a failed one, Retry reading again", async () => {
    const data = await seversAtTap();
    scriptProjections(data, ["fail", "real"]);
    await pressSet();
    expect(screen.getByTestId("severance-confirm")).toBeInTheDocument();
    await proceed();
    expect(screen.getByTestId("severance-failed")).toBeInTheDocument();
    expect(data.sent).toEqual([]);
    await proceed();
    expect(data.sent).toHaveLength(1);
  });

  it("reads again for a first commit pressed after the tap's read failed", async () => {
    const data = await seversAtTap();
    scriptProjections(data, ["fail", "away"]);
    await pressSet();
    await settle(100);
    expect(screen.getByTestId("severance-confirm")).toBeInTheDocument();
    await proceed();
    expect(data.sent).toEqual([]);
    expect(screen.queryByTestId("severance-confirm")).toBeNull();
  });

  it("answers the fault again, nothing signed, when Retry's read fails too", async () => {
    const data = await seversAtTap();
    scriptProjections(data, ["fail", "fail"]);
    await pressSet();
    await proceed();
    expect(screen.getByTestId("severance-failed")).toBeInTheDocument();
    await proceed();
    expect(screen.getByTestId("severance-failed")).toBeInTheDocument();
    expect(data.sent).toEqual([]);
  });

  it("takes the tap's dialog down, nothing signed, when Retry's read lands elsewhere", async () => {
    const data = await seversAtTap();
    scriptProjections(data, ["fail", "away"]);
    await pressSet();
    await proceed();
    expect(screen.getByTestId("severance-failed")).toBeInTheDocument();
    await proceed();
    expect(data.sent).toEqual([]);
    expect(screen.queryByTestId("severance-confirm")).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
  });

  // PadFailed.md:53's Close is for a press that signs; the alternates' Sign it
  // over a landing their line already reads at zero asks at the press instead.
  it("asks at the alternates' Sign it press when their line already says zero", async () => {
    const data = staleZero();
    await settle();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-choose`));
    });
    expect(screen.getByTestId(`${PREFIX}-landing`)).toHaveTextContent("This takes you back to zero.");
    holdProjections(data);
    await act(async () => {
      fireEvent.click(screen.getByTestId("stance-alt-commit"));
    });
    expect(screen.getByTestId("severance-confirm")).toBeInTheDocument();
    expect(screen.getByTestId("stance-alt-cancel")).toHaveTextContent(/^Cancel$/);
    expect(data.sent).toEqual([]);
  });

  // THE RELEASE LANDS ON A HUNDREDTH: a drag a hair short of the raw sums'
  // opposite lands EXACTLY on it, so the pick that reads as netting 0.00 is
  // the severance the gate asks about — not a float a few thousandths off it
  // that would sign silently.
  it("asks about a near-zero landing once the release lands it on the grid", async () => {
    const data = mount({ seed: { "post-1": { records: [{ pDirected: 0.3, pInterest: 0.3 }] } } });
    await settle();
    await openPad();
    // From the pad's +0.10 / +0.10 to −0.296 / −0.303 under the thumb.
    await dragAndSet((-0.296 - 0.1) * HALF, (0.303 + 0.1) * HALF);
    expect(screen.getByTestId("severance-confirm")).toBeInTheDocument();
    expect(data.sent).toEqual([]);
  });

  it("lands the released pick on the nearest hundredths", async () => {
    const data = mount();
    await settle();
    await openPad();
    await dragAndSet((0.4371 - 0.1) * HALF, -(0.2049 - 0.1) * HALF);
    expect(data.sent).toEqual([{ target: "post-1", pick: { pDirected: 0.44, pInterest: 0.2 } }]);
  });

  it("leaves the resting target alone until severance is confirmed", async () => {
    mount({ seed: { "post-1": { records: [{ pDirected: 1, pInterest: 1 }] } } });
    await settle();
    await openPad();
    await dragToFarCorner();
    // Nothing was staged, so nothing may claim to have landed.
    expect(screen.getByTestId(`${PREFIX}-resting-exact`)).toHaveTextContent("+1.00 / +1.00");
  });

  it("writes the raw pick once that landing is confirmed", async () => {
    const data = mount({ seed: { "post-1": { records: [{ pDirected: 1, pInterest: 1 }] } } });
    await settle();
    await openPad();
    await dragToFarCorner();
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-proceed"));
    });
    // The raw edge, not the batch: an accidental landing writes the pick.
    expect(data.sent).toEqual([{ target: "post-1", pick: { pDirected: -1, pInterest: -1 } }]);
    expect(data.severed).toEqual([]);
  });

  it("offers the walk-away, named, once a record stands behind the bundle", async () => {
    mount({ seed: { "post-1": { records: [{ pDirected: 0.5, pInterest: 0.5 }] } } });
    await settle();
    await openPad();
    expect(screen.getByTestId(`${PREFIX}-sever`)).toHaveTextContent("Walk it back");
  });

  it("is findable from the open pad, and states what reaching zero takes", async () => {
    mount({
      seed: {
        "post-1": {
          records: [
            { pDirected: 0.5, pInterest: 0.5 },
            { pDirected: 0.2, pInterest: 0.1 },
          ],
        },
      },
    });
    await settle();
    await openPad();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-sever`));
    });
    expect(screen.getByTestId("severance-cost")).toHaveTextContent(
      "It signs 2 things.",
    );
  });

  it("stages the counter-record batch once confirmed", async () => {
    const data = mount({
      seed: {
        "post-1": {
          records: [
            { pDirected: 0.5, pInterest: 0.5 },
            { pDirected: 0.2, pInterest: 0.1 },
          ],
        },
      },
    });
    await settle();
    await openPad();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-sever`));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-proceed"));
    });
    expect(data.severed).toEqual(["post-1"]);
    // The batch count stays in the receipt — the cost the reader agreed
    // to is part of what completed — and severance says itself rather
    // than reading out a face and a pair at the origin.
    expect(screen.getByTestId(`${PREFIX}-signed`)).toHaveTextContent(
      "Signed 2 things, still settling. You've walked this post back to nothing.",
    );
  });

  it("writes nothing when the confirmation is declined", async () => {
    const data = mount({ seed: { "post-1": { records: [{ pDirected: 0.5, pInterest: 0.5 }] } } });
    await settle();
    await openPad();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-sever`));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-cancel"));
    });
    expect(data.severed).toEqual([]);
    expect(data.sent).toEqual([]);
  });

  it("offers no route at all with nothing to walk back", async () => {
    // §8.5 wants severance findable from the open pad, and the route
    // used to stand with no standing behind it — leading only to a
    // dialog saying there was nothing to bill for. The master closed
    // that (`design/components/stance/StanceControl.jsx`, "SEVER NEEDS
    // SOMETHING TO SEVER … It arrives with the first stance"), and the
    // pair `TagPage` / `TagPageHeldPad` draws the two states: three
    // controls over a topic nobody holds, four over a held one.
    const data = mount();
    await settle();
    await openPad();
    expect(screen.queryByTestId(`${PREFIX}-sever`)).not.toBeInTheDocument();
    expect(data.severed).toEqual([]);
  });

  it("keeps the confirmation up and says so when the batch does not go through", async () => {
    const data = mount({
      seed: { "post-1": { records: [{ pDirected: 0.5, pInterest: 0.5 }] } },
    });
    await settle();
    await openPad();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-sever`));
    });
    // The seam goes down between opening the dialog and confirming.
    const offline = createStubStanceData({ offline: true });
    data.sever = offline.sever;
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-proceed"));
    });
    expect(screen.getByTestId("severance-failed")).toBeInTheDocument();
    expect(screen.getByTestId<HTMLDialogElement>("severance-confirm").open).toBe(true);
  });

  it("says That didn't go through. in the walk-back's dialog, Walk it back reading Retry, on a FORBIDDEN", async () => {
    // NetworkError.md:13; copy-voice: a dialog keeps its pair, its commitment reads Retry.
    const data = mount({
      seed: { "post-1": { records: [{ pDirected: 0.5, pInterest: 0.5 }] } },
    });
    await settle();
    await openPad();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-sever`));
    });
    data.sever = createStubStanceData({ refuse: "FORBIDDEN" }).sever;
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-proceed"));
    });
    expect(screen.getByTestId("severance-failed")).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.getByTestId("severance-proceed")).toHaveTextContent("Retry");
    expect(screen.getByTestId<HTMLDialogElement>("severance-confirm").open).toBe(true);
  });

  // Seam 355: on a dialog too the words follow the answer.
  it.each([
    ["SIGNATURE_INVALID", "That didn't go through. Try again."],
    ["EMAIL_NOT_VERIFIED", "Verify your email first — the link is in your inbox."],
  ] as const)("says the %s answer's line in the walk-back's dialog, Walk it back reading Retry", async (code, line) => {
    const data = mount({
      seed: { "post-1": { records: [{ pDirected: 0.5, pInterest: 0.5 }] } },
    });
    await settle();
    await openPad();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-sever`));
    });
    data.sever = createStubStanceData({ refuse: code }).sever;
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-proceed"));
    });
    expect(screen.getByTestId("severance-failed")).toHaveTextContent(line);
    expect(screen.getByTestId("severance-proceed")).toHaveTextContent("Retry");
  });
});

// THE EMPTY SIGN (EmptySignConfirm.md, PadStanding.md:71; jakob 2026-10-21,
// seam 242/243): a (0, 0) landing over NOTHING standing — no record, or a
// bundle already walked back — asks its own question, never the walk-back's;
// over anything standing, an empty sign's standing included, it is the
// walk-back's.
describe("the empty sign", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  /** From the pad's +0.10 / +0.10 to exactly (0, 0), then Set. */
  const dragToNothing = async () => {
    await dragAndSet(-0.1 * HALF, 0.1 * HALF);
  };
  const isZero = (value: number) => value + 0 === 0;

  it("asks Sign an empty opinion?, never the walk-back, with nothing standing", async () => {
    const data = mount();
    await settle();
    await openPad();
    await dragToNothing();
    expect(screen.getByTestId<HTMLDialogElement>("empty-sign-confirm").open).toBe(true);
    expect(screen.queryByTestId("severance-confirm")).not.toBeInTheDocument();
    expect(screen.getByTestId("empty-sign-confirm")).toHaveTextContent(
      "This says nothing about this post, shapes no feed, and leaves you where you are.",
    );
    // An ask, never a block: Set stayed enabled and nothing is signed yet.
    expect(screen.getByTestId<HTMLButtonElement>(`${PREFIX}-set`).disabled).toBe(false);
    expect(data.sent).toEqual([]);
  });

  it("asks the same over a bundle already walked back to nothing", async () => {
    mount({
      seed: { "post-1": { records: [{ pDirected: 0.5, pInterest: 0.5 }, { pDirected: -0.5, pInterest: -0.5 }] } },
    });
    await settle();
    await openPad();
    await dragToNothing();
    expect(screen.getByTestId("empty-sign-confirm")).toBeInTheDocument();
    expect(screen.queryByTestId("severance-confirm")).not.toBeInTheDocument();
  });

  it("opens the walk-back, not the ask, over an empty sign's standing (seam 243)", async () => {
    // records > 0 and not severed: something stands, saying nothing.
    mount({ seed: { "post-1": { records: [ORIGIN] } } });
    await settle();
    await openPad();
    await dragToNothing();
    expect(screen.getByTestId("severance-confirm")).toBeInTheDocument();
    expect(screen.queryByTestId("empty-sign-confirm")).not.toBeInTheDocument();
  });

  it("signs the one record on Set it anyway and takes the ORDINARY path", async () => {
    const data = mount();
    await settle();
    await openPad();
    await dragToNothing();
    await act(async () => {
      fireEvent.click(screen.getByTestId("empty-sign-proceed"));
    });
    await settle();
    // One ordinary record, the pick verbatim.
    expect(data.sent).toHaveLength(1);
    expect(isZero(data.sent[0].pick.pDirected) && isZero(data.sent[0].pick.pInterest)).toBe(true);
    expect(data.severed).toEqual([]);
    expect(screen.queryByTestId("empty-sign-confirm")).not.toBeInTheDocument();
    expect(screen.queryByTestId(`${PREFIX}-pad`)).not.toBeInTheDocument();
    // The ordinary snackbar, 🤷 speaking Says nothing (EmptySignConfirm.md:27).
    const snackbar = screen.getByTestId(`${PREFIX}-signed`);
    expect(snackbar).toHaveTextContent("Signed, still settling. Current opinion 🤷");
    expect(snackbar).toHaveTextContent("Current opinion: Says nothing");
    expect(snackbar).not.toHaveTextContent("walked");
    // At rest: 🤷 speaking Says nothing, never Walked back (:29).
    expect(screen.getByTestId(`${PREFIX}-resting-face`)).toHaveTextContent("🤷");
    expect(control()).toHaveAccessibleName(/Says nothing, \+0\.00 \/ \+0\.00/);
    // Walk it back stands on the pad over it, its cost 1 thing (:31).
    await openPad();
    expect(screen.getByTestId(`${PREFIX}-standing`).querySelector(".sr-only")).toHaveTextContent(
      "Current opinion: Says nothing",
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-sever`));
    });
    expect(screen.getByTestId("severance-cost")).toHaveTextContent("It signs 1 thing.");
  });

  it("returns to the parked pick on Keep it, and Escape over the ask keeps the pad", async () => {
    const data = mount();
    await settle();
    await openPad();
    await dragToNothing();
    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    // The pad's own Escape stands down while the ask is up.
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByTestId("empty-sign-keep"));
    });
    expect(screen.queryByTestId("empty-sign-confirm")).not.toBeInTheDocument();
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
    expect(screen.getByTestId(`${PREFIX}-exact`)).toHaveTextContent("+0.00 / +0.00");
    expect(data.sent).toEqual([]);
  });

  it("keeps the ask up with the fault line and Retry when the signing does not go through", async () => {
    const data = mount();
    await settle();
    await openPad();
    await dragToNothing();
    data.commit = createStubStanceData({ offline: true }).commit;
    await act(async () => {
      fireEvent.click(screen.getByTestId("empty-sign-proceed"));
    });
    expect(screen.getByTestId("empty-sign-failed")).toHaveTextContent("That didn't send. Try again.");
    expect(screen.getByTestId("empty-sign-proceed")).toHaveTextContent("Retry");
    expect(screen.getByTestId<HTMLDialogElement>("empty-sign-confirm").open).toBe(true);
  });

  it("keeps the ask up with That didn't go through. and Retry on a FORBIDDEN", async () => {
    // NetworkError.md:13.
    const data = mount();
    await settle();
    await openPad();
    await dragToNothing();
    data.commit = createStubStanceData({ refuse: "FORBIDDEN" }).commit;
    await act(async () => {
      fireEvent.click(screen.getByTestId("empty-sign-proceed"));
    });
    expect(screen.getByTestId("empty-sign-failed")).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.getByTestId("empty-sign-proceed")).toHaveTextContent("Retry");
    expect(screen.getByTestId<HTMLDialogElement>("empty-sign-confirm").open).toBe(true);
  });

  // EmptySignConfirm.md:47-51: Keep it reads Close from the press, and Close
  // leaves while the act goes on.
  it("reads Setting… past 200ms, and its Close leaves while the act goes on", async () => {
    const data = mount();
    await settle();
    await openPad();
    await dragToNothing();
    const gate: { answer?: () => void } = {};
    const commit = data.commit;
    data.commit = (target, pick) =>
      new Promise((resolve) => {
        gate.answer = () => resolve(commit(target, pick));
      });
    await act(async () => {
      fireEvent.click(screen.getByTestId("empty-sign-proceed"));
    });
    await settle(SETTING_AFTER_MS + 1);
    expect(screen.getByTestId("empty-sign-proceed")).toHaveTextContent("Setting…");
    expect(screen.getByTestId("empty-sign-keep")).toHaveTextContent("Close");
    await act(async () => {
      fireEvent.click(screen.getByTestId("empty-sign-keep"));
    });
    expect(screen.queryByTestId("empty-sign-confirm")).not.toBeInTheDocument();
    expect(data.sent).toEqual([]);
    await act(async () => {
      gate.answer?.();
    });
    await settle();
    expect(data.sent).toHaveLength(1);
    expect(screen.queryByTestId("empty-sign-confirm")).not.toBeInTheDocument();
  });
});

// THE VOUCH-IN RIDER (EmptySignConfirm.md:9/:11; ApprovePad.md:43-45,
// VouchAskPad.md:37-39): where the opinion vouches its target in, the ask's
// first line warns harder, and `Set it anyway` IS the act.
describe("the empty sign where the opinion vouches someone in", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  it("warns that they start cut off, and Set it anyway proceeds as the pad's Set", async () => {
    const onTaken = vi.fn();
    const data = createStubStanceData();
    renderWithProviders(
      <StanceControl
        target={{ id: "rafa", kind: "profile", label: "@rafa" }}
        testIdPrefix={PREFIX}
        vouchesIn
        variant={{ title: "Your vouch", help: ["Help."], note: "Vouching is the act.", onTaken }}
      />,
      { store: signedInStore(), stanceData: data },
    );
    await settle();
    await openPad();
    await dragAndSet(-0.1 * HALF, 0.1 * HALF);
    expect(screen.getByTestId("empty-sign-effect")).toHaveTextContent(
      "@rafa would be vouched in but start out cut off: no feed can carry them until someone gives them an opinion that says something.",
    );
    expect(screen.queryByTestId("severance-confirm")).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByTestId("empty-sign-proceed"));
    });
    await settle();
    expect(data.sent).toHaveLength(1);
    expect(onTaken).toHaveBeenCalledTimes(1);
  });

  it("keeps the ordinary first line on any other pad", async () => {
    mount();
    await settle();
    await openPad();
    await dragAndSet(-0.1 * HALF, 0.1 * HALF);
    expect(screen.getByTestId("empty-sign-effect")).toHaveTextContent(
      "This says nothing about this post, shapes no feed, and leaves you where you are.",
    );
  });
});

// jakob's I2 ruling (copy-voice.md "Awaiting blessing — the topic
// disconnects", 2026-09-15): a topic disconnects, never severs. Every
// other kind above (`describe("severance", ...)`, target kind "post")
// keeps the severance wording verbatim — the split is by record family,
// not by surface.
describe("a topic's own way out — disconnect, not sever", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  it("names the pad's way out Disconnect, never Walk it back", async () => {
    mount(
      { seed: { saltmaps: { records: [{ pDirected: 0.5, pInterest: 0.5 }] } } },
      { target: TOPIC_TARGET, axes: AFFINITY_AXES },
    );
    await settle();
    await openPad();
    expect(screen.getByTestId(`${PREFIX}-sever`)).toHaveTextContent("Disconnect");
  });

  it("passes the topic kind to the confirmation, which asks in the ruled words", async () => {
    mount(
      { seed: { saltmaps: { records: [{ pDirected: 0.5, pInterest: 0.5 }] } } },
      { target: TOPIC_TARGET, axes: AFFINITY_AXES },
    );
    await settle();
    await openPad();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-sever`));
    });
    expect(screen.getByTestId("severance-confirm")).toHaveTextContent(
      "Disconnect from #saltmaps?",
    );
    expect(screen.getByTestId("severance-proceed")).toHaveTextContent("Disconnect");
  });

  it("reads a disconnected topic as 'No opinion towards #saltmaps.' once signed", async () => {
    const data = mount(
      { seed: { saltmaps: { records: [{ pDirected: 0.5, pInterest: 0.5 }] } } },
      { target: TOPIC_TARGET, axes: AFFINITY_AXES },
    );
    await settle();
    await openPad();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-sever`));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-proceed"));
    });
    expect(data.severed).toEqual(["saltmaps"]);
    expect(screen.getByTestId(`${PREFIX}-signed`)).toHaveTextContent(
      "Signed, still settling. No opinion towards #saltmaps.",
    );
  });
});

describe("the alternate inputs", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  // StanceControl.prompt.md: `Choose your opinion on {targetLabel}`, visually
  // hidden until focused — one tab away, never printed beside every stance in
  // a feed, and named for its target so a page never repeats one name.
  it("stand behind a route that is named but not drawn", async () => {
    mount();
    await settle();
    const route = screen.getByTestId(`${PREFIX}-choose`);
    expect(route).toHaveTextContent("Choose your opinion on this post");
    // Hidden by a wrapper that is no `cg-state` surface: on the button itself
    // the unlayered `position: relative` outranked `sr-only` and the route
    // stood in flow (the harness measured it 70px beside the face).
    expect(route.className).not.toContain("sr-only");
    expect(route.parentElement?.className).toContain("sr-only");
    expect(route.parentElement?.className).toContain("focus-within:not-sr-only");
  });

  // The card's affordance row is one line that never wraps: the face and the
  // pair never shrink, and no word stands beside them to give way.
  it("keep the resting face and pair from shrinking, with no word beside them", async () => {
    mount({ seed: { "post-1": { records: [{ pDirected: 0.55, pInterest: 0.2 }] } } });
    await settle();
    expect(screen.getByTestId(`${PREFIX}-resting-exact`).className).toContain("flex-none");
    expect(screen.getByTestId(`${PREFIX}-resting-exact`).className).toContain("whitespace-nowrap");
    expect(control()).not.toHaveTextContent("Like this");
  });

  it("are reachable without ever dragging, one control at a time", async () => {
    // StanceAlternates.prompt.md: "Sliders lead; `Type exact values` swaps
    // to the typed fields and back. Never render both at once."
    mount();
    await settle();
    expect(DEFAULT_STANCE_INPUT_MODE).toBe("pad");
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-choose`));
    });
    expect(screen.getByTestId("stance-alternates")).toBeInTheDocument();
    expect(screen.getByTestId("stance-alt-directed")).toBeInTheDocument();
    expect(screen.queryByTestId("stance-entry-directed")).toBeNull();
    expect(screen.getByTestId("stance-alt-swap")).toHaveTextContent("Type exact values");
    await act(async () => {
      fireEvent.click(screen.getByTestId("stance-alt-swap"));
    });
    expect(screen.getByTestId("stance-entry-directed")).toBeInTheDocument();
    expect(screen.queryByTestId("stance-alt-directed")).toBeNull();
    expect(screen.getByTestId("stance-alt-swap")).toHaveTextContent("Use sliders");
  });

  it("name the poles under the sliders and paint the value only as the geek reading", async () => {
    mount();
    await settle();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-choose`));
    });
    expect(screen.getByTestId("stance-alt-directed-poles")).toHaveTextContent("AgainstFor");
    expect(screen.getByTestId("stance-alt-interest-poles")).toHaveTextContent("LessMore");
    const label = screen.getByText("For or against", { exact: false, selector: "label" });
    expect(label.querySelector(".cg-exact")).toHaveTextContent("+0.10");
  });

  it("carry the pad's own ? whose help replaces the body in place", async () => {
    mount();
    await settle();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-choose`));
    });
    const help = screen.getByTestId("stance-alt-help");
    expect(help).toHaveAccessibleName("How opinions work");
    await act(async () => {
      fireEvent.click(help);
    });
    const lines = screen.getByTestId("stance-alt-explanation");
    expect(lines.querySelectorAll("p")).toHaveLength(4);
    // Its help is content, as every `?` text is (design/readme.md:611, round 87).
    for (const line of lines.querySelectorAll("p")) expect(line).toHaveClass("cg-selectable");
    expect(lines).toHaveTextContent("Two values, not one.");
    expect(lines).toHaveTextContent("Nothing is signed until you press Sign it.");
  });

  it("write the picked pair verbatim", async () => {
    const data = mount();
    await settle();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-choose`));
    });
    fireEvent.change(screen.getByTestId("stance-alt-directed"), { target: { value: "-0.75" } });
    await act(async () => {
      fireEvent.click(screen.getByTestId("stance-alt-swap"));
    });
    fireEvent.change(screen.getByTestId("stance-entry-interest"), { target: { value: "0.25" } });
    await act(async () => {
      fireEvent.click(screen.getByTestId("stance-alt-commit"));
    });
    expect(data.sent).toEqual([
      { target: "post-1", pick: { pDirected: -0.75, pInterest: 0.25 } },
    ]);
  });

  it("bound direct entry to the field rather than trusting what was typed", async () => {
    const data = mount();
    await settle();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-choose`));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("stance-alt-swap"));
    });
    fireEvent.change(screen.getByTestId("stance-entry-directed"), { target: { value: "7" } });
    await act(async () => {
      fireEvent.click(screen.getByTestId("stance-alt-commit"));
    });
    expect(data.sent[0].pick.pDirected).toBe(1);
  });

  it("carry the same exact pair the pad shows", async () => {
    mount();
    await settle();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-choose`));
    });
    // The alternates open at the default too, as the pad does.
    expect(screen.getByTestId(`${PREFIX}-exact`)).toHaveTextContent("+0.10 / +0.10");
    expect(screen.getByTestId(`${PREFIX}-pick`)).toHaveTextContent(
      "For or against +0.10, How much reaches you +0.10",
    );
  });

  it("replace the pad everywhere once chosen, the tap that opens it included", async () => {
    writeStanceInputMode("u1", "sliders");
    mount();
    await settle();
    await openPad();
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    expect(screen.getByTestId("stance-alternates")).toBeInTheDocument();
    expect(screen.queryByTestId("stance-entry-directed")).toBeNull();
  });

  it("open on the typed fields for a reader who chose them in settings", async () => {
    writeStanceInputMode("u1", "entry");
    mount();
    await settle();
    await openPad();
    expect(screen.getByTestId("stance-entry-directed")).toBeInTheDocument();
    expect(screen.queryByTestId("stance-alt-directed")).toBeNull();
  });
});

describe("a supplied bundle", () => {
  it("is used as-is, so the hosting read is not asked twice", async () => {
    const data = createStubStanceData();
    renderWithProviders(
      <StanceControl
        target={TARGET}
        bundle={{
          current: { pDirected: 0.9, pInterest: 0.25 },
          rawSum: { pDirected: 0.9, pInterest: 0.25 },
          records: 3,
          inert: false,
          severed: false,
          severance: { records: 3 },
        }}
        testIdPrefix={PREFIX}
      />,
      { store: signedInStore(), stanceData: data },
    );
    await settle();
    expect(control()).toHaveAccessibleName(/Love this/);
    expect(control()).toHaveTextContent("😍");
    expect(screen.getByTestId(`${PREFIX}-resting-exact`)).toHaveTextContent("+0.90 / +0.25");
    expect(data.pendingFlags).toEqual([]);
  });

  it("still answers a hold of its own, past the copy the host read", async () => {
    alreadyTaught();
    const data = createStubStanceData({
      seed: { "post-1": { records: [{ pDirected: 0.4, pInterest: 0.1 }] } },
    });
    renderWithProviders(
      <StanceControl
        target={TARGET}
        bundle={{
          current: { pDirected: 0.4, pInterest: 0.1 },
          rawSum: { pDirected: 0.4, pInterest: 0.1 },
          records: 1,
          inert: false,
          severed: false,
          severance: { records: 1 },
        }}
        testIdPrefix={PREFIX}
      />,
      { store: signedInStore(), stanceData: data },
    );
    await settle();
    await hold();
    await settle();
    expect(screen.getByTestId(`${PREFIX}-resting-exact`)).toHaveTextContent("+0.50 / +0.20");
    expect(data.freshFlags).toEqual([true]);
  });
});

describe("the pick that never happened", () => {
  it("leaves the pad closed and the seam untouched while at rest", async () => {
    const data = mount();
    await settle(1000);
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    expect(data.sent).toEqual([]);
    expect(data.severed).toEqual([]);
  });

  it("reads the standing once, however often the host re-renders it", async () => {
    // The hosts build `target` inline, so a read keyed on the prop's
    // identity rather than on its fields would re-run on every render.
    const data = createStubStanceData();
    renderWithProviders(<Host />, { store: signedInStore(), stanceData: data });
    await settle();
    for (let i = 0; i < 3; i += 1) {
      await act(async () => {
        fireEvent.click(screen.getByTestId("host-rerender"));
      });
      await settle();
    }
    expect(data.pendingFlags).toHaveLength(1);
  });
});

// THE OPINION PAD PAUSES, IT DOES NOT SUSPEND (Feed.md:39/41): the control
// announces its pad — and the alternates that replace it — as a `pause`
// layer, which is what the stage reads (`covering-layer.tsx`).
describe("the pad as a covering layer", () => {
  it("announces the open pad as a pause, and stops announcing it once closed", async () => {
    alreadyTaught();
    mount();
    await settle();
    expect(raisedLayersForTests()).toEqual([]);

    await openPad();
    expect(raisedLayersForTests()).toEqual(["pause"]);

    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    expect(raisedLayersForTests()).toEqual([]);
  });

  it("announces the alternates as a pause too — they are the pad in its other form", async () => {
    mount();
    await settle();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-choose`));
    });
    expect(raisedLayersForTests()).toEqual(["pause"]);
  });
});

// ROUND 21, THE PAD'S FABRIC (seam 247 riders 3 and 5): the alternates wait as
// Set does, both dialogs answer the write rule in the olive band, Cancel
// during Set closes the pad and never the act, a row's Retry asks the SENT
// pick, and a typed value that does not parse moves nothing.
describe("round 21's waits, write rule and typed input", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  /** Holds every commit until `answer` is called with how it ends. */
  function holdCommits(data: ReturnType<typeof mount>) {
    const commit = data.commit;
    const gate: {
      answer?: (ok: boolean) => void;
      picks: { pDirected: number; pInterest: number }[];
    } = { picks: [] };
    data.commit = (target, pick) =>
      new Promise((resolve) => {
        gate.picks.push(pick);
        gate.answer = (ok) =>
          resolve(ok ? commit(target, pick) : createStubStanceData({ offline: true }).commit(target, pick));
      });
    return gate;
  }

  async function openAlternates() {
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-choose`));
    });
  }

  async function typeExact() {
    await openAlternates();
    await act(async () => {
      fireEvent.click(screen.getByTestId("stance-alt-swap"));
    });
  }

  // PadStanding.md: "WHEN a typed field is emptied or holds no number ->
  // NEVER the pick moves AND NEVER the pick reads 0".
  it("moves nothing when a typed field is emptied, and reads the pick back on blur", async () => {
    mount();
    await settle();
    await typeExact();
    const field = screen.getByTestId<HTMLInputElement>("stance-entry-directed");
    fireEvent.change(field, { target: { value: "0.4" } });
    // The readouts speak once the value rests (`useSettled`, 500ms).
    await settle(600);
    expect(screen.getByTestId(`${PREFIX}-pick`)).toHaveTextContent("For or against +0.40");
    fireEvent.change(field, { target: { value: "" } });
    await settle(600);
    expect(screen.getByTestId(`${PREFIX}-pick`)).toHaveTextContent("For or against +0.40");
    expect(screen.getByTestId(`${PREFIX}-pick`)).not.toHaveTextContent("For or against +0.00");
    expect(field.value).toBe("");
    fireEvent.blur(field);
    expect(field.value).toBe("0.4");
  });

  // PadStanding.md: "ALWAYS a typed value past a field's bound picks the
  // nearest value the bound allows, read back in Your pick before anything
  // is signed, and never a refusal line".
  it("clamps a typed value past the bound and reads it back before signing", async () => {
    const data = mount();
    await settle();
    await typeExact();
    const field = screen.getByTestId<HTMLInputElement>("stance-entry-directed");
    fireEvent.change(field, { target: { value: "1.5" } });
    expect(field.value).toBe("1.5");
    await settle(600);
    expect(screen.getByTestId(`${PREFIX}-pick`)).toHaveTextContent("For or against +1.00");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(data.sent).toEqual([]);
  });

  // PadFailed.md: the alternates' commit reads Signing… past 200ms, refuses a
  // second press, never dims; Cancel stays live and closes the dialog, never
  // the act — the row carries the wait.
  // PadFailed.md:53: "WHEN press Sign it ... -> Cancel reads Close in the same
  // place from the press itself AND Sign it keeps its own label".
  it("reads Close in the alternates' Cancel place from Sign it's press itself", async () => {
    const data = mount();
    await settle();
    await openAlternates();
    const cancel = screen.getByTestId("stance-alt-cancel");
    expect(cancel).toHaveTextContent(/^Cancel$/);
    const gate = holdCommits(data);
    await act(async () => {
      fireEvent.click(screen.getByTestId("stance-alt-commit"));
    });
    expect(screen.getByTestId("stance-alt-cancel")).toBe(cancel);
    expect(cancel).toHaveTextContent(/^Close$/);
    expect(screen.getByTestId("stance-alt-commit")).toHaveTextContent(/^Sign it$/);
    await act(async () => {
      gate.answer?.(true);
    });
    await settle();
    expect(data.sent).toHaveLength(1);
  });

  it("lets the alternates' commit wait as Set does, Cancel passing the wait to the row", async () => {
    const data = mount();
    await settle();
    await openAlternates();
    const gate = holdCommits(data);
    await act(async () => {
      fireEvent.click(screen.getByTestId("stance-alt-commit"));
    });
    const commit = screen.getByTestId("stance-alt-commit");
    expect(commit).toHaveAttribute("aria-disabled", "true");
    expect(commit).toBeEnabled();
    expect(commit).toHaveTextContent("Sign it");
    await settle(SETTING_AFTER_MS);
    expect(commit).toHaveTextContent("Signing…");
    await act(async () => {
      fireEvent.click(commit);
    });
    expect(gate.picks).toHaveLength(1);
    await act(async () => {
      fireEvent.click(screen.getByTestId("stance-alt-cancel"));
    });
    expect(screen.queryByTestId("stance-alternates")).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-signing`)).toHaveTextContent("Signing…");
    await act(async () => {
      gate.answer?.(true);
    });
    await settle();
    expect(data.sent).toHaveLength(1);
    expect(screen.queryByTestId(`${PREFIX}-row-line`)).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-signed`)).toBeInTheDocument();
  });

  // PadFailed.md: "the dialog stays up at the pick AND the line That didn't
  // send. Try again. stands above its action row AND an outlined Retry takes
  // Sign it's slot AND Cancel and Walk it back keep their places".
  it("keeps the alternates at the pick with That didn't go through. and an outlined Retry on a FORBIDDEN", async () => {
    // NetworkError.md:13.
    const data = mount({ seed: { "post-1": { records: [{ pDirected: 0.5, pInterest: 0.5 }] } } });
    await settle();
    await openAlternates();
    data.commit = createStubStanceData({ refuse: "FORBIDDEN" }).commit;
    await act(async () => {
      fireEvent.click(screen.getByTestId("stance-alt-commit"));
    });
    await settle();
    expect(screen.getByTestId("stance-alt-failed")).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.getByTestId("stance-alt-commit")).toHaveTextContent("Retry");
  });

  it("keeps the alternates at the pick with the fault and an outlined Retry", async () => {
    const data = mount({ seed: { "post-1": { records: [{ pDirected: 0.5, pInterest: 0.5 }] } } });
    await settle();
    await openAlternates();
    const commit = data.commit;
    data.commit = createStubStanceData({ offline: true }).commit;
    await act(async () => {
      fireEvent.click(screen.getByTestId("stance-alt-commit"));
    });
    await settle();
    expect(screen.getByTestId("stance-alternates")).toBeInTheDocument();
    expect(screen.getByTestId("stance-alt-failed")).toHaveTextContent("That didn't send. Try again.");
    const retry = screen.getByTestId("stance-alt-commit");
    expect(retry).toHaveTextContent("Retry");
    expect(retry.className).toContain("border-outline");
    expect(screen.getByTestId("stance-alt-cancel")).toBeInTheDocument();
    expect(screen.getByTestId("stance-alt-sever")).toBeInTheDocument();
    data.commit = commit;
    await act(async () => {
      fireEvent.click(retry);
    });
    await settle();
    expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
  });

  // PadWriteRule.md: "the same notice stands where the landing line and the
  // action row were, with its own ? AND Not now stands under it AND NEVER a
  // Retry, Sign it, Cancel or Walk it back stands".
  it("stands the write rule's notice and Not now in the alternates' action row", async () => {
    mount({
      seed: { "post-1": { records: [{ pDirected: 0.5, pInterest: 0.5 }] } },
      refuse: "WRITE_RULE_FAILED",
    });
    await settle();
    await openAlternates();
    await act(async () => {
      fireEvent.click(screen.getByTestId("stance-alt-commit"));
    });
    await settle();
    const notice = screen.getByTestId("stance-alt-write-rule");
    expect(notice).toHaveTextContent("You've reached the signing limit");
    expect(notice).toHaveTextContent("Nothing was signed.");
    expect(notice.className).toContain("bg-tertiary-container");
    expect(screen.getByTestId("stance-alt-write-rule-help")).toHaveAccessibleName("Why signing waits");
    for (const gone of ["stance-alt-commit", "stance-alt-cancel", "stance-alt-sever", `${PREFIX}-landing`]) {
      expect(screen.queryByTestId(gone)).toBeNull();
    }
    // The readouts and the tracks stay where they were.
    expect(screen.getByTestId("stance-alt-directed")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByTestId("stance-alt-not-now"));
    });
    expect(screen.queryByTestId("stance-alternates")).toBeNull();
  });

  // PadFailed.md, the cancelled moment: "WHEN tap Cancel GIVEN Set is waiting
  // on its signing -> the pad closes AND the signing goes on AND the line
  // under the target's face reads Signing…"; "WHEN tap Retry on the row line
  // GIVEN the pad was cancelled while it signed -> the same pick is signed
  // again AND NEVER the hold's +0.10 / +0.10 is signed in its place".
  it("closes the pad on Cancel while Set signs, and the row's Retry re-signs the sent pick", async () => {
    const data = mount();
    await settle();
    await openPad();
    layOutPad();
    moveKnob(0.3 * HALF, -0.2 * HALF);
    await settle();
    await release();
    const gate = holdCommits(data);
    await pressSet();
    await settle(SETTING_AFTER_MS);
    expect(screen.getByTestId(`${PREFIX}-set`)).toHaveTextContent("Setting…");
    // Cancel stays live while Set signs.
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-cancel`));
    });
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-signing`)).toHaveTextContent("Signing…");
    expect(control()).toHaveAttribute("aria-busy", "true");
    const sentPick = gate.picks[0];
    expect(sentPick).not.toEqual(TAP_DEFAULT);
    await act(async () => {
      gate.answer?.(false);
    });
    await settle();
    expect(screen.getByTestId(`${PREFIX}-row-line`)).toHaveTextContent("That didn't sign.");
    expect(screen.queryByTestId(`${PREFIX}-signed`)).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-row-line-retry`));
    });
    await settle();
    expect(gate.picks[1]).toEqual(sentPick);
    await act(async () => {
      gate.answer?.(true);
    });
    await settle();
    expect(data.sent).toEqual([{ target: "post-1", pick: sentPick }]);
  });

  // EmptySignConfirm.md: the pad's landing under a (0, 0) pick with nothing
  // standing reads Resulting opinion 🤷 Says nothing., never the walk-back's.
  it("reads the empty sign's landing on the pad where nothing stands", async () => {
    mount();
    await settle();
    await openPad();
    layOutPad();
    moveKnob(-0.1 * HALF, 0.1 * HALF);
    await settle();
    const line = screen.getByTestId(`${PREFIX}-landing`);
    expect(line).toHaveTextContent("Resulting opinion");
    expect(line).toHaveTextContent("Says nothing.");
    expect(line).not.toHaveTextContent("This takes you back to zero.");
    expect(screen.queryByTestId(`${PREFIX}-landing-zero`)).toBeNull();
  });

  // The write rule's line in both dialogs stands in the notice's olive band in
  // small (NoticeBand; jakob 2026-12-15): the tertiary container's ground and
  // ink, 12 by 16 padding, the medium corner, no type size of its own, no
  // headline, no "?", no glyph, announced politely and never as an alert.
  const expectOliveBand = (band: HTMLElement) => {
    expect(band).toHaveTextContent("Signing limit reached for now. Nothing was signed.");
    expect(band).toHaveAttribute("role", "status");
    for (const cls of ["bg-tertiary-container", "text-on-tertiary-container", "px-4", "py-3", "rounded-medium"]) {
      expect(band.className.split(" ")).toContain(cls);
    }
    expect(band.className).not.toMatch(/text-error|text-on-surface-variant|text-(body|title|label|headline)-/);
    expect(band.querySelector("button, h1, h2, h3, h4, svg, img")).toBeNull();
    expect(band.children).toHaveLength(0);
  };

  // SeveranceConfirm.md:49: "ALWAYS the write rule's line stands in the
  // notice's olive band, the tertiary container's ground and its ink, at the
  // dialog body's own size with no headline, no ? and no glyph, and is
  // announced politely, never the error colour and never as an alert"; the
  // walk-back's WHEN line: the line stands where the fault line would AND Walk
  // it back dims AND NEVER a Retry stands.
  it("answers the write rule inside the walk-back in the olive band, the act dimmed", async () => {
    mount({
      seed: { "post-1": { records: [{ pDirected: 1, pInterest: 1 }] } },
      refuse: "WRITE_RULE_FAILED",
    });
    await settle();
    await openPad();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-sever`));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-proceed"));
    });
    await settle();
    expectOliveBand(screen.getByTestId("severance-write-rule"));
    const proceed = screen.getByTestId("severance-proceed");
    expect(proceed).toBeDisabled();
    expect(proceed).not.toHaveTextContent("Retry");
    expect(screen.queryByTestId("severance-failed")).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByTestId("severance-cancel"));
    });
    expect(screen.queryByTestId("severance-confirm")).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
  });

  // EmptySignConfirm.md:39: "WHEN the write rule refuses the empty sign -> the
  // dialog stays up AND the line Signing limit reached for now. Nothing was
  // signed. stands where the fault line would, in the notice's olive
  // band, ... announced politely and never as an alert (jakob 2026-12-15) AND
  // Set it anyway dims AND NEVER a Retry stands".
  it("answers the write rule inside the empty sign the same way", async () => {
    mount({ refuse: "WRITE_RULE_FAILED" });
    await settle();
    await openPad();
    await dragAndSet(-0.1 * HALF, 0.1 * HALF);
    await act(async () => {
      fireEvent.click(screen.getByTestId("empty-sign-proceed"));
    });
    await settle();
    expectOliveBand(screen.getByTestId("empty-sign-write-rule"));
    const proceed = screen.getByTestId("empty-sign-proceed");
    expect(proceed).toBeDisabled();
    expect(proceed).toHaveTextContent("Set it anyway");
    expect(screen.queryByTestId("empty-sign-failed")).toBeNull();
  });
});

// THE STREAM'S RAIL DRESS (`StanceControl.jsx` `overMedia`) and THE HOST'S
// LINE (`onLine`): on the stream no line stands beside the face, the error
// snackbar says it (Reel.md, ReelSensitive.md; jakob 2026-12-09), so the
// control hands its row line to the host and draws none. The snackbar itself
// is held by `reel-view.test.tsx`, "the error snackbar".
describe("the stance control over media (the stream's rail)", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  it("wears the line face unset, at the rail's 28px", async () => {
    mount({}, { overMedia: true });
    await settle();
    const face = screen.getByTestId(`${PREFIX}-resting-face`);
    expect(face.querySelector("svg")).toHaveAttribute("width", "28");
    expect(face).not.toHaveTextContent("🫥");
    expect(control()).toHaveStyle({ width: "56px", height: "44px", color: "#fff" });
    // Reel.md:297: the 48 target is the unseen overlay, never the drawn box.
    expect(control()).toHaveClass("cg-hit");
  });

  it("an_unsigned_hold_hands_that_didnt_sign_and_its_retry_to_the_host_and_draws_no_line", async () => {
    const lines: (RowLineState | null)[] = [];
    const data = mount({}, { overMedia: true, onLine: (line) => lines.push(line) });
    await settle();
    const commit = data.commit;
    data.commit = createStubStanceData({ offline: true }).commit;
    await hold();
    await settle();
    // Reel.md: the face stays where it was AND NEVER a line stands beside it.
    const raised = lines.at(-1);
    expect(raised?.kind).toBe("didntSign");
    expect(screen.queryByTestId(`${PREFIX}-row-line`)).toBeNull();
    expect(screen.queryByText("That didn't sign.")).toBeNull();
    // The host's Retry is the line's: the same hold signed again, and the
    // line goes.
    data.commit = commit;
    await act(async () => {
      if (raised?.kind === "didntSign") raised.onRetry();
    });
    await settle();
    expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
    expect(lines.at(-1)).toBeNull();
  });

  it("a_refused_hold_hands_the_write_rules_refusal_to_the_host", async () => {
    const lines: (RowLineState | null)[] = [];
    mount({ refuse: "WRITE_RULE_FAILED" }, { overMedia: true, onLine: (line) => lines.push(line) });
    await settle();
    await hold();
    expect(lines.at(-1)).toEqual({ kind: "writeRule" });
    expect(screen.queryByTestId(`${PREFIX}-row-line`)).toBeNull();
    expect(screen.queryByText("Signing limit reached for now.")).toBeNull();
  });

  it("a_control_that_goes_takes_its_line_with_it", async () => {
    const lines: (RowLineState | null)[] = [];
    mount({ refuse: "WRITE_RULE_FAILED" }, { overMedia: true, onLine: (line) => lines.push(line) });
    await settle();
    await hold();
    expect(lines.at(-1)).toEqual({ kind: "writeRule" });
    cleanup();
    expect(lines.at(-1)).toBeNull();
  });
});

// AN APPLICANT'S FACE IS LOCKED, NOT GONE (ruling PR-103; ApplicantFeed.md:45-53,
// ApplicantWaiting.md:23-29, ProfileOther.md:45-49): the lock is the control's
// own, so every host's face answers alike.
describe("an applicant's stance face", () => {
  beforeEach(() => {
    alreadyTaught();
  });
  const carried = () => screen.queryByTestId("carried-snackbar");

  // :53 — visibly inactive at the disabled opacity and still tappable.
  it("wears_the_locked_look_and_stays_tappable", async () => {
    mount({}, { reader: "APPLICANT" });
    await settle();
    expect(control().className).toContain("opacity-[var(--state-disabled)]");
    expect(control()).not.toBeDisabled();
  });

  // :45 — WHEN tap a stance face -> the snackbar reads … AND NEVER the pad blooms.
  it("a_tap_says_give_your_opinion_once_in_and_the_pad_never_blooms", async () => {
    const data = mount({}, { reader: "APPLICANT" });
    await settle();
    await openPad();
    expect(carried()).toHaveTextContent("You can give your opinion once you're in.");
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    expect(data.sent).toEqual([]);
  });

  // :47 — WHEN press-and-hold a stance face -> the snackbar reads … AND NEVER anything is signed or staged.
  it("a_hold_says_give_your_opinion_once_in_and_nothing_is_signed_or_staged", async () => {
    const data = mount({}, { reader: "APPLICANT" });
    await settle();
    await hold();
    expect(carried()).toHaveTextContent("You can give your opinion once you're in.");
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-hold-ring`)).toBeNull();
    await settle(60_000);
    expect(data.sent).toEqual([]);
    expect(await listKeptPicks("u1")).toEqual([]);
  });

  // The accessible route answers as the tap does.
  it("the_choose_route_says_it_too_and_opens_nothing", async () => {
    mount({}, { reader: "APPLICANT" });
    await settle();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`${PREFIX}-choose`));
    });
    expect(carried()).toHaveTextContent("You can give your opinion once you're in.");
    expect(screen.queryByTestId("stance-alternates")).toBeNull();
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
  });

  // PR-103's carve-out: the vouch flow stays live (VouchAsk, ApprovePad).
  it("a_vouching_face_stays_live", async () => {
    mount({}, { reader: "APPLICANT", vouchesIn: true });
    await settle();
    expect(control().className).not.toContain("opacity-[var(--state-disabled)]");
    await openPad();
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
    expect(carried()).toBeNull();
  });

  it("a_members_tap_opens_the_pad_as_before", async () => {
    mount({}, { reader: "MEMBER" });
    await settle();
    expect(control().className).not.toContain("opacity-[var(--state-disabled)]");
    await openPad();
    expect(screen.getByTestId(`${PREFIX}-pad`)).toBeInTheDocument();
    expect(carried()).toBeNull();
  });

  it("a_guests_tap_still_asks_to_join", async () => {
    mount({}, { signedIn: false });
    await settle();
    await openPad();
    expect(screen.getByTestId("join-prompt")).toBeInTheDocument();
    expect(carried()).toBeNull();
  });
});

// A GUEST'S FACES WEAR THE BORROWED VIEW'S OWN STANCE (FeedBare.md:7-9,
// TagPage.md:75-83, GuestGate.md:11; the master's `anchorName`), read-only:
// display, never a bundle, a projection, a severance, a kept pick or a write.
describe("a guest's face wears the borrowed view's stance", () => {
  const HELD = { current: { pDirected: 0.55, pInterest: 0.2 }, records: 2, inert: false, severed: false };
  const face = () => screen.getByTestId(`${PREFIX}-resting-face`);
  const guestMount = (options: StubStanceOptions = {}, wide = false) => {
    const data = createStubStanceData(options);
    renderWithProviders(<StanceControl target={TARGET} testIdPrefix={PREFIX} wide={wide} />, {
      stanceData: data,
    });
    return data;
  };

  it("feedbare_md_7_a_held_borrowed_stance_wears_its_face_and_exact_pair", async () => {
    guestMount({ borrowed: { "post-1": HELD } });
    await settle();
    expect(face()).toHaveTextContent("😊");
    expect(face().className).not.toContain("grayscale");
    expect(screen.getByTestId(`${PREFIX}-resting-exact`)).toHaveTextContent("+0.55 / +0.20");
  });

  it("feedbare_md_9_a_held_borrowed_stance_is_spoken_as_the_views_opinion_with_its_reading", async () => {
    guestMount({ borrowed: { "post-1": HELD } });
    await settle();
    expect(control()).toHaveAccessibleName(/^@genesismod's opinion on this post: .+, \+0\.55 \/ \+0\.20\.$/);
    expect(control()).not.toHaveAccessibleName(/Press and hold/);
  });

  it("feedbare_md_7_no_borrowed_stance_is_the_hollow_face", async () => {
    guestMount();
    await settle();
    expect(face()).toHaveTextContent("🫥");
    expect(face().className).toContain("grayscale");
    expect(screen.queryByTestId(`${PREFIX}-resting-exact`)).toBeNull();
    expect(control()).toHaveAccessibleName("@genesismod's opinion on this post");
  });

  it("feedbare_md_9_a_narrow_anchor_speaks_the_views_name_and_draws_no_words", async () => {
    guestMount();
    await settle();
    expect(control()).toHaveAccessibleName("@genesismod's opinion on this post");
    expect(screen.queryByTestId(`${PREFIX}-words`)).toBeNull();
  });

  it("an_inert_borrowed_stance_reads_as_a_members_own_unreachable_face", async () => {
    guestMount({ borrowed: { "post-1": { current: { pDirected: 0, pInterest: 0.4 }, records: 1, inert: true, severed: false } } });
    await settle();
    expect(face()).toHaveTextContent("🤔");
  });

  it("a_severed_borrowed_stance_reads_as_a_members_own_walked_back_face", async () => {
    guestMount({ borrowed: { "post-1": { current: ORIGIN, records: 3, inert: true, severed: true } } });
    await settle();
    expect(face()).toHaveTextContent("🤷");
    expect(control()).toHaveAccessibleName(`@genesismod's opinion on this post: ${SEVERED_LABEL}, ${formatStancePair(ORIGIN)}.`);
  });

  it("tagpage_md_75_a_held_borrowed_stance_on_the_wide_anchor_draws_its_pair_not_the_words", async () => {
    guestMount({ borrowed: { "post-1": HELD } }, true);
    await settle();
    expect(screen.queryByTestId(`${PREFIX}-words`)).toBeNull();
    expect(screen.getByTestId(`${PREFIX}-resting-exact`)).toHaveTextContent("+0.55 / +0.20");
  });

  it("a_view_nobody_named_keeps_the_hollow_face", async () => {
    guestMount({ borrowed: { "post-1": HELD }, borrowedView: null });
    await settle();
    expect(face()).toHaveTextContent("🫥");
  });

  it("guestgate_md_11_feedbare_md_27_a_tap_raises_the_guest_gate_and_stages_nothing", async () => {
    const data = guestMount({ borrowed: { "post-1": HELD } });
    await settle();
    await openPad();
    await settle();
    expect(screen.getByTestId("join-prompt")).toBeInTheDocument();
    expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    // NOTHING IS READ AS THE READER'S OWN, PROJECTED, SEVERED, KEPT OR SIGNED.
    expect(data.viewerCalls).toEqual([]);
    expect(data.sent).toEqual([]);
    expect(data.severed).toEqual([]);
  });

  it("a_hold_signs_nothing_for_a_guest", async () => {
    const data = guestMount({ borrowed: { "post-1": HELD } });
    await settle();
    await hold();
    expect(data.viewerCalls).toEqual([]);
    expect(data.sent).toEqual([]);
  });

  it("a_signed_in_reader_never_asks_for_a_borrowed_stance", async () => {
    const data = mount({ borrowed: { "post-1": HELD } });
    await settle();
    expect(data.borrowedReads).toEqual([]);
    expect(face()).toHaveTextContent("🫥");
    expect(control()).toHaveAccessibleName("Give your opinion on this post");
  });

  it("signing_in_afterwards_shows_the_members_own_stance_never_the_borrowed_one", async () => {
    const store = createTokenStore();
    const data = createStubStanceData({
      borrowed: { "post-1": HELD },
      seed: { "post-1": { records: [{ pDirected: -0.6, pInterest: 0.5 }] } },
    });
    renderWithProviders(<StanceControl target={TARGET} testIdPrefix={PREFIX} />, { store, stanceData: data });
    await settle();
    expect(face()).toHaveTextContent("😊");
    await act(async () => {
      store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "u1" });
    });
    await settle();
    expect(screen.getByTestId(`${PREFIX}-resting-exact`)).toHaveTextContent(formatStancePair({ pDirected: -0.6, pInterest: 0.5 }));
    expect(control()).toHaveAccessibleName(/^Your opinion on this post: /);
    expect(control()).not.toHaveAccessibleName(/genesismod/);
    // The member's tab never kept anything the guest saw.
    expect(await listKeptPicks("u1")).toEqual([]);
  });

  it("a_guests_vouching_face_borrows_nothing_and_keeps_its_own_name", async () => {
    const data = createStubStanceData({ borrowed: { "post-1": HELD } });
    renderWithProviders(<StanceControl target={TARGET} testIdPrefix={PREFIX} vouchesIn />, { stanceData: data });
    await settle();
    expect(data.borrowedReads).toEqual([]);
    expect(face()).toHaveTextContent("🫥");
    expect(control()).toHaveAccessibleName("Give your opinion on this post");
  });

  it("a_signed_in_member_with_no_stance_never_sees_the_borrowed_face", async () => {
    const store = createTokenStore();
    renderWithProviders(<StanceControl target={TARGET} testIdPrefix={PREFIX} />, {
      store,
      stanceData: createStubStanceData({ borrowed: { "post-1": HELD } }),
    });
    await settle();
    await act(async () => {
      store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "u1" });
    });
    await settle();
    expect(face()).toHaveTextContent("🫥");
    expect(screen.queryByTestId(`${PREFIX}-resting-exact`)).toBeNull();
  });
});

// PadKeyAbsent.md:61-:65, given an account that can never sign again.
describe("the pad of an account that can never sign again", () => {
  beforeEach(() => {
    alreadyTaught();
    loseTheLock("u1");
  });
  afterEach(() => forgetTheLostLock("u1"));

  it.each(["pad", "sliders"] as const)("%s: the standing card's words alone, and nothing kept on the way out", async (mode) => {
    const data = mount({ keyAbsent: true, noBackup: true }, { mode });
    await settle();
    await openPad();
    await settle();
    const notice = screen.getByTestId(`${PREFIX}-key-absent`);
    expect(notice.textContent).toBe(KEY_GONE_LAW);
    expect(notice.querySelectorAll("a, button")).toHaveLength(0);
    expect(notice.className).toContain("bg-tertiary-container");
    expect(screen.queryByTestId(`${PREFIX}-keep-pending`)).toBeNull();
    for (const gone of ["set", "cancel", "sever", "landing"]) {
      expect(screen.queryByTestId(`${PREFIX}-${gone}`)).toBeNull();
    }
    expect(screen.queryByTestId("stance-alt-commit")).toBeNull();
    // PadKeyAbsent.md:63: the way out drops the pick.
    fireEvent.keyDown(document, { key: "Escape" });
    await settle();
    expect(await listKeptPicks("u1")).toEqual([]);
    expect(data.sent).toEqual([]);
  });

  it("keeps the restore where the server names a backup", async () => {
    mount({ keyAbsent: true });
    await settle();
    await openPad();
    await settle();
    expect(screen.getByTestId(`${PREFIX}-key-absent`)).toHaveTextContent("Your key isn't on this browser");
    expect(screen.getByTestId(`${PREFIX}-restore`)).toBeInTheDocument();
    expect(screen.getByTestId(`${PREFIX}-keep-pending`)).toBeInTheDocument();
  });
});

// WHAT A PRESS SIGNS, whatever else moved meanwhile: a signing is a record
// that sums into the opinion and costs the reader, so each of these asserts
// the pair, the walk-back or the nothing that reached the seam.
describe("a press signs what it said, once", () => {
  beforeEach(() => {
    alreadyTaught();
  });

  type Pair = { pDirected: number; pInterest: number };
  const HALF_UP: Pair = { pDirected: 0.5, pInterest: 0.5 };
  const STANDING = { seed: { "post-1": { records: [HALF_UP] } } };
  const press = async (testId: string) => {
    await act(async () => {
      fireEvent.click(screen.getByTestId(testId));
    });
    await settle();
  };
  const signedText = () => screen.queryByTestId(`${PREFIX}-signed`)?.textContent ?? "";

  function signInAs(store: ReturnType<typeof createTokenStore>, account: string) {
    store.save({ accessToken: `access-${account}`, refreshToken: `refresh-${account}`, accountId: account });
  }

  /** Every commit waits until the test answers it; `picks` is what each one was asked to sign. */
  function gateCommits(data: ReturnType<typeof mount>) {
    const commit = data.commit;
    const gate: { picks: Pair[]; answer: (taken: boolean) => void } = { picks: [], answer: () => {} };
    data.commit = (target, pick) =>
      new Promise((resolve) => {
        gate.picks.push(pick);
        gate.answer = (taken) =>
          resolve(taken ? commit(target, pick) : createStubStanceData({ offline: true }).commit(target, pick));
      });
    return gate;
  }

  // SeveranceConfirm.md:7, :13, :17: the dialog states the raw total and the
  // cost, "the larger of the two raw sums rounded up", and the press signs
  // that walk-back.
  describe("the walk-back's dialog states one standing and signs that one", () => {
    /**
     * A hold's record is taken over +0.50 and its re-read is held, so the
     * dialog opens over the standing before it: +0.50, 1 thing.
     */
    async function openedBeforeTheReRead() {
      const data = mount(STANDING);
      await settle();
      const sever = vi.fn(data.sever);
      data.sever = sever;
      const bundle = data.bundle;
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      data.bundle = async (target, options) => {
        await held;
        return bundle(target, options);
      };
      await hold();
      expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
      await openPad();
      await press(`${PREFIX}-sever`);
      expect(screen.getByTestId("severance-raw")).toHaveTextContent("+0.50 / +0.50");
      expect(screen.getByTestId("severance-cost")).toHaveTextContent("It signs 1 thing.");
      const reRead = async () => {
        release();
        await settle();
      };
      return { data, sever, release: reRead };
    }

    it("SeveranceConfirm_md_17_a_standing_that_changed_under_the_dialog_is_never_signed_at_the_old_cost", async () => {
      const { data, sever, release } = await openedBeforeTheReRead();
      await release();
      const stated = ["severance-raw", "severance-cost"].map((id) => screen.getByTestId(id).textContent);
      await press("severance-proceed");
      expect(sever).not.toHaveBeenCalled();
      expect(data.severed).toEqual([]);
      // The total and the cost are one reading, before the press and after it.
      expect(stated[0]).toContain("+0.50 / +0.50");
      expect(stated[1]).toBe("It signs 1 thing.");
      expect(screen.getByTestId("severance-raw")).toHaveTextContent("+0.60 / +0.60");
      expect(screen.getByTestId("severance-cost")).toHaveTextContent("It signs 2 things.");

      // The next press signs the walk-back now stated.
      await press("severance-proceed");
      expect(sever).toHaveBeenCalledTimes(1);
      expect(sever.mock.calls[0][1].rawSum).toEqual({ pDirected: 0.6, pInterest: 0.6 });
      expect(sever.mock.calls[0][1].severance).toEqual({ records: 2 });
      expect(data.severed).toEqual(["post-1"]);
    });

    it("an_unchanged_standing_is_walked_back_at_the_first_press", async () => {
      const data = mount(STANDING);
      await settle();
      const sever = vi.fn(data.sever);
      data.sever = sever;
      await openPad();
      await press(`${PREFIX}-sever`);
      await press("severance-proceed");
      expect(sever).toHaveBeenCalledTimes(1);
      expect(sever.mock.calls[0][1].rawSum).toEqual(HALF_UP);
      expect(data.severed).toEqual(["post-1"]);
    });
  });

  // VouchBackPad.md:35: "WHEN tap Set GIVEN the pad opened as the vouch-back
  // and the signing is taken -> the ceremony opens". Until the route change
  // renders the control still stands.
  describe("a variant's control signs once", () => {
    async function mountVariant(data = createStubStanceData(), mode: StanceInputMode = "pad") {
      if (mode !== "pad") writeStanceInputMode("u1", mode);
      const store = signedInStore();
      const onTaken = vi.fn();
      renderWithProviders(
        <StanceControl
          target={TARGET}
          testIdPrefix={PREFIX}
          variant={{ title: "Your vouch back", help: [], note: "A note", onTaken }}
        />,
        { store, stanceData: data },
      );
      await settle();
      return { data, onTaken, store };
    }

    it("VouchBackPad_md_35_set_pressed_again_before_the_ceremony_opens_signs_nothing_more", async () => {
      const { data, onTaken } = await mountVariant();
      await openPad();
      await pressSet();
      await settle();
      expect(onTaken).toHaveBeenCalledTimes(1);
      await pressSet();
      await settle();
      expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
      expect(onTaken).toHaveBeenCalledTimes(1);
    });

    it("VouchBackPad_md_35_a_second_hold_after_a_taken_one_signs_nothing_more", async () => {
      const { data, onTaken } = await mountVariant();
      await hold();
      expect(onTaken).toHaveBeenCalledTimes(1);
      await hold();
      expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
      expect(onTaken).toHaveBeenCalledTimes(1);
    });

    it("VouchBackPad_md_35_the_alternates_sign_it_pressed_again_signs_nothing_more", async () => {
      const { data } = await mountVariant(createStubStanceData(), "sliders");
      await openPad();
      await press("stance-alt-commit");
      await press("stance-alt-commit");
      expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
    });

    it("VouchBackPad_md_45_after_a_taken_empty_sign_neither_set_nor_its_ask_signs_again", async () => {
      const { data, onTaken } = await mountVariant();
      await openPad();
      await dragAndSet(-0.1 * HALF, 0.1 * HALF);
      await press("empty-sign-proceed");
      expect(data.sent).toHaveLength(1);
      expect(onTaken).toHaveBeenCalledTimes(1);
      await pressSet();
      await settle();
      // Over the record now standing, Set would ask the walk-back instead.
      for (const ask of ["empty-sign-proceed", "severance-proceed"]) {
        if (screen.queryByTestId(ask) !== null) await press(ask);
      }
      expect(data.sent).toEqual([{ target: "post-1", pick: ORIGIN }]);
      expect(onTaken).toHaveBeenCalledTimes(1);
    });

    it("a_signing_that_failed_leaves_its_retry_live", async () => {
      const data = createStubStanceData();
      const commit = data.commit;
      data.commit = createStubStanceData({ offline: true }).commit;
      const { onTaken } = await mountVariant(data);
      await openPad();
      await pressSet();
      await settle();
      expect(onTaken).not.toHaveBeenCalled();
      data.commit = commit;
      await pressSet();
      await settle();
      expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
      expect(onTaken).toHaveBeenCalledTimes(1);
    });

    it("an_act_that_took_another_road_and_signed_nothing_leaves_the_control_live", async () => {
      // The ask link's detour answers taken with no record signed.
      const data = createStubStanceData();
      const commit = data.commit;
      data.commit = async () => ({ kind: "success", value: { records: 0 } });
      const { onTaken } = await mountVariant(data);
      await openPad();
      await pressSet();
      await settle();
      expect(onTaken).toHaveBeenCalledTimes(1);
      expect(data.sent).toEqual([]);
      data.commit = commit;
      await pressSet();
      await settle();
      expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
    });

    it("another_account_on_the_same_control_signs_its_own", async () => {
      const { data, store } = await mountVariant();
      await hold();
      act(() => signInAs(store, "u2"));
      await settle();
      await hold();
      await hold();
      expect(data.sent).toEqual([
        { target: "post-1", pick: TAP_DEFAULT },
        { target: "post-1", pick: TAP_DEFAULT },
      ]);
    });
  });

  // NetworkError.md:11: "still working, read in the commit's wait and the
  // slow line with nothing free to change"; PadFailed.md:37: "the pick, the
  // field and the landing line stay as they were".
  describe("nothing of a target is free to change while it signs", () => {
    it("PadFailed_md_37_the_field_ignores_a_drag_while_set_signs_and_retry_signs_the_sent_pick", async () => {
      const data = mount();
      await settle();
      await openPad();
      const gate = gateCommits(data);
      await pressSet();
      await settle();
      layOutPad();
      moveKnob(0.3 * HALF, -0.2 * HALF);
      await settle();
      await release();
      fireEvent.keyDown(screen.getByTestId(FIELD_ID), { key: "ArrowUp" });
      await act(async () => gate.answer(false));
      await settle();
      await pressSet();
      await settle();
      expect(gate.picks).toEqual([TAP_DEFAULT, TAP_DEFAULT]);
      await act(async () => gate.answer(true));
      await settle();
      expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
    });

    it("PadFailed_md_15_once_the_signing_failed_the_pick_moves_again_and_retry_signs_the_pick_shown", async () => {
      const data = mount();
      await settle();
      await openPad();
      const gate = gateCommits(data);
      await pressSet();
      await settle();
      await act(async () => gate.answer(false));
      await settle();
      layOutPad();
      moveKnob(0.3 * HALF, -0.2 * HALF);
      await settle();
      await release();
      await pressSet();
      await settle();
      expect(gate.picks).toEqual([TAP_DEFAULT, { pDirected: 0.4, pInterest: 0.3 }]);
    });

    it("NetworkError_md_11_the_sliders_and_the_typed_fields_ignore_input_while_sign_it_signs", async () => {
      const data = mount({}, { mode: "sliders" });
      await settle();
      await openPad();
      const gate = gateCommits(data);
      await press("stance-alt-commit");
      fireEvent.change(screen.getByTestId("stance-alt-directed"), { target: { value: "0.9" } });
      await press("stance-alt-swap");
      const typed = screen.getByTestId<HTMLInputElement>("stance-entry-interest");
      fireEvent.change(typed, { target: { value: "0.8" } });
      // The field never reads a number that is not the pick being signed.
      expect(typed.value).toBe("0.1");
      await act(async () => gate.answer(false));
      await settle();
      await press("stance-alt-commit");
      expect(gate.picks).toEqual([TAP_DEFAULT, TAP_DEFAULT]);
    });

    it("NetworkError_md_11_walk_it_back_asks_nothing_while_set_signs", async () => {
      const data = mount(STANDING);
      await settle();
      const sever = vi.fn(data.sever);
      data.sever = sever;
      await openPad();
      const gate = gateCommits(data);
      await pressSet();
      await settle();
      await press(`${PREFIX}-sever`);
      await act(async () => gate.answer(true));
      await settle();
      const left = screen.queryByTestId("severance-proceed");
      if (left !== null) await press("severance-proceed");
      expect(sever).not.toHaveBeenCalled();
      expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
    });

    it("NetworkError_md_11_the_alternates_walk_it_back_asks_nothing_while_sign_it_signs", async () => {
      const data = mount(STANDING, { mode: "sliders" });
      await settle();
      await openPad();
      const gate = gateCommits(data);
      await press("stance-alt-commit");
      await press("stance-alt-sever");
      await act(async () => gate.answer(true));
      await settle();
      const left = screen.queryByTestId("severance-proceed");
      if (left !== null) await press("severance-proceed");
      expect(data.severed).toEqual([]);
      expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
    });

    it("PadFailed_md_27_walk_it_back_asks_again_once_the_signing_failed", async () => {
      const data = mount(STANDING);
      await settle();
      await openPad();
      const gate = gateCommits(data);
      await pressSet();
      await settle();
      await act(async () => gate.answer(false));
      await settle();
      await press(`${PREFIX}-sever`);
      await press("severance-proceed");
      expect(data.severed).toEqual(["post-1"]);
      expect(data.sent).toEqual([]);
    });
  });

  // RowSigning.md:3: the hold signs at 500ms. auth.md "Multi-account device
  // custody": the act is the account's that pressed.
  describe("a hold is signed by the account that held, or by nobody", () => {
    async function held() {
      const store = signedInStore();
      const data = createStubStanceData();
      renderWithProviders(<StanceControl target={TARGET} testIdPrefix={PREFIX} />, { store, stanceData: data });
      await settle();
      return { store, data };
    }

    it("RowSigning_md_3_a_switch_while_the_ring_fills_signs_nothing", async () => {
      const { store, data } = await held();
      fireEvent.pointerDown(control(), { pointerId: 1, clientX: 0, clientY: 0 });
      await settle(LONG_PRESS_MS / 2);
      act(() => signInAs(store, "u2"));
      await settle(LONG_PRESS_MS);
      expect(data.sent).toEqual([]);
      expect(data.viewerCalls).not.toContain("commit:post-1");
      expect(screen.queryByTestId(`${PREFIX}-hold-ring`)).toBeNull();
    });

    it("RowSigning_md_3_a_switch_while_the_key_is_asked_signs_nothing", async () => {
      const { store, data } = await held();
      let answer: (present: boolean) => void = () => {};
      data.keyOnDevice = () => new Promise((resolve) => (answer = resolve));
      fireEvent.pointerDown(control(), { pointerId: 1, clientX: 0, clientY: 0 });
      await settle(LONG_PRESS_MS + 1);
      act(() => signInAs(store, "u2"));
      await act(async () => answer(true));
      await settle();
      expect(data.sent).toEqual([]);
      expect(screen.queryByTestId(`${PREFIX}-hold-ring`)).toBeNull();
    });

    it("RowSigning_md_3_a_switch_away_and_back_drops_the_hold_too", async () => {
      const { store, data } = await held();
      fireEvent.pointerDown(control(), { pointerId: 1, clientX: 0, clientY: 0 });
      await settle(100);
      act(() => signInAs(store, "u2"));
      act(() => signInAs(store, "u1"));
      await settle(LONG_PRESS_MS);
      expect(data.sent).toEqual([]);
    });

    it("SeveranceConfirm_md_63_a_switch_while_the_dialogs_check_is_read_signs_nothing_and_the_pressers_retry_signs_it", async () => {
      const store = signedInStore();
      const data = createStubStanceData(STANDING);
      renderWithProviders(<StanceControl target={TARGET} testIdPrefix={PREFIX} />, { store, stanceData: data });
      await settle();
      await openPad();
      const project = data.project;
      let answer = () => {};
      const held = new Promise<void>((resolve) => (answer = resolve));
      data.project = async (target, pick) => {
        await held;
        return project(target, pick);
      };
      await dragAndSet(-0.6 * HALF, 0.6 * HALF);
      await press("severance-proceed");
      act(() => signInAs(store, "u2"));
      await act(async () => answer());
      await settle();
      expect(data.sent).toEqual([]);
      expect(screen.queryByTestId(`${PREFIX}-row-line-retry`)).toBeNull();

      act(() => signInAs(store, "u1"));
      await settle();
      await press(`${PREFIX}-row-line-retry`);
      expect(data.sent).toEqual([{ target: "post-1", pick: { pDirected: -0.5, pInterest: -0.5 } }]);
    });

    it("a_dropped_hold_leaves_the_next_accounts_own_hold_live", async () => {
      const { store, data } = await held();
      fireEvent.pointerDown(control(), { pointerId: 1, clientX: 0, clientY: 0 });
      await settle(100);
      act(() => signInAs(store, "u2"));
      await act(async () => {
        fireEvent.pointerUp(control(), { pointerId: 1 });
      });
      await settle(LONG_PRESS_MS);
      await hold();
      expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
    });
  });

  // PadFailed.md:57, :59: "NEVER a second pick is signed" and "the face on the
  // target moves to the new opinion AND the snackbar confirms the signature":
  // the opinion that was taken.
  describe("a Retry that finds the first pick taken shows that pick, never the one it did not sign", () => {
    const POST_REF = { id: "post-1", kind: "post" } as const;

    /**
     * The first commit reaches the server and its answer is lost; the next one
     * answers that the first landed, as the seam's re-ask does.
     */
    function firstTakenAnswerLost(data: ReturnType<typeof mount>) {
      const commit = data.commit;
      const asked: Pair[] = [];
      data.commit = async (target, pick) => {
        asked.push(pick);
        if (asked.length === 1) {
          await commit(target, pick);
          return { kind: "failed", cause: new TypeError("Failed to fetch") };
        }
        return { kind: "success", value: { records: 1, landed: [{ target: POST_REF, pick: asked[0] }] } };
      };
      return asked;
    }
    it("PadFailed_md_59_the_snackbar_and_the_face_say_the_pick_that_landed", async () => {
      const data = mount();
      await settle();
      const asked = firstTakenAnswerLost(data);
      await openPad();
      await pressSet();
      await settle();
      await dragAndSet(0.3 * HALF, -0.3 * HALF);
      await settle();
      expect(asked).toEqual([TAP_DEFAULT, { pDirected: 0.4, pInterest: 0.4 }]);
      expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
      expect(signedText()).toContain("(+0.10 / +0.10)");
      expect(signedText()).not.toContain("+0.50");
      expect(screen.getByTestId(`${PREFIX}-resting-exact`)).toHaveTextContent("+0.10 / +0.10");
      expect(screen.queryByTestId(`${PREFIX}-pad`)).toBeNull();
    });

    it("PadFailed_md_59_a_pick_confirmed_at_zero_and_not_signed_never_says_walked_back", async () => {
      const data = mount();
      await settle();
      const asked = firstTakenAnswerLost(data);
      await openPad();
      await pressSet();
      await settle();
      // -0.10 over the +0.10 the server took: the walk-back's dialog, confirmed.
      await dragAndSet(-0.2 * HALF, 0.2 * HALF);
      await settle();
      await press("severance-proceed");
      expect(asked).toHaveLength(2);
      expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
      expect(signedText()).not.toContain("walked");
      expect(signedText()).toContain("(+0.10 / +0.10)");
      expect(screen.queryByTestId("severance-confirm")).toBeNull();
    });

    it("PadFailed_md_57_where_the_standing_cannot_be_read_no_opinion_is_claimed", async () => {
      const data = mount();
      await settle();
      const asked = firstTakenAnswerLost(data);
      await openPad();
      await pressSet();
      await settle();
      data.bundle = createStubStanceData({ offline: true }).bundle;
      await dragAndSet(0.3 * HALF, -0.3 * HALF);
      await settle();
      expect(asked).toHaveLength(2);
      expect(data.sent).toEqual([{ target: "post-1", pick: TAP_DEFAULT }]);
      expect(signedText()).toBe("");
      expect(screen.queryByTestId(`${PREFIX}-resting-exact`)).toBeNull();
    });
  });

  // PadKeyAbsent.md:55: "NEVER a kept pick is signed silently". A pick signed on the pad
  // is spent, so the review never seals it a second time.
  describe("a kept pick signed on the pad is kept no longer", () => {
    const KEPT: Pair = { pDirected: 0.55, pInterest: 0.2 };
    const REF = { kind: "post", id: "post-1" } as const;

    /** The pad opens holding the kept pick, the key having come back unseen. */
    async function padHoldingKept() {
      await keepPick("u1", REF, KEPT);
      const data = mount({ keyAbsent: true });
      await settle();
      data.setKeyAbsent(false);
      await openPad();
      await settle();
      return data;
    }

    it("PadKeyAbsent_md_55_set_signs_the_kept_pick_once_and_the_review_holds_it_no_more", async () => {
      const data = await padHoldingKept();
      await pressSet();
      await settle();
      expect(data.sent).toEqual([{ target: "post-1", pick: KEPT }]);
      expect(await listKeptPicks("u1")).toEqual([]);
      expect(screen.queryByTestId(`${PREFIX}-kept`)).toBeNull();
    });

    it("another_pick_signed_there_leaves_the_kept_one_kept", async () => {
      const data = await padHoldingKept();
      await dragAndSet(0.2 * HALF, 0);
      await settle();
      expect(data.sent).toHaveLength(1);
      expect(data.sent[0].pick).not.toEqual(KEPT);
      expect((await listKeptPicks("u1")).map((kept) => kept.pick)).toEqual([KEPT]);
    });

    it("a_kept_pick_whose_signing_failed_stays_kept", async () => {
      const data = await padHoldingKept();
      data.commit = createStubStanceData({ offline: true }).commit;
      await pressSet();
      await settle();
      expect(data.sent).toEqual([]);
      expect((await listKeptPicks("u1")).map((kept) => kept.pick)).toEqual([KEPT]);
    });
  });
});
