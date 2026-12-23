import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DIALOG_SURFACE_BOX } from "./dialog-surface";
import { HelpDialog, HELP_TOPICS } from "./help-dialog";

describe("HelpDialog", () => {
  // The seal's "?" (copy-voice, *How signing works*), the post's and the reply's.
  it("is named by its topic, so a reader knows what opened", () => {
    render(<HelpDialog open onClose={vi.fn()} topic={HELP_TOPICS.howSigningWorks} />);
    expect(screen.getByTestId("help-dialog")).toHaveAttribute("aria-label", "How signing works");
    expect(screen.getByText(/every tag, every citation — is signed on its own/)).toBeInTheDocument();
    // Nothing is paid now: no line says a signing is paid for (jakob 2026-12-04).
    expect(screen.getByText("An edit is signed too — the new version is a new record in your name.")).toBeInTheDocument();
  });

  it("carries the copy-voice text verbatim", () => {
    render(<HelpDialog open onClose={vi.fn()} topic={HELP_TOPICS.describingPictures} />);
    expect(
      screen.getByText(/a picture without a description is skipped by screen readers/),
    ).toBeInTheDocument();
    expect(screen.getByText(/A video takes one description for the whole clip/)).toBeInTheDocument();
  });

  it("names the license terms, not the picture you made it with", () => {
    render(<HelpDialog open onClose={vi.fn()} topic={HELP_TOPICS.license} />);
    expect(screen.getByTestId("help-dialog")).toHaveAttribute("aria-label", "License");
    expect(screen.getByText(/can never change, not even by an edit/)).toBeInTheDocument();
  });

  it("says the mark veils the pictures and the words", () => {
    render(<HelpDialog open onClose={vi.fn()} topic={HELP_TOPICS.markingAsSensitive} />);
    expect(screen.getByText(/veils the pictures and the words until a reader/)).toBeInTheDocument();
  });

  // The key-loss round's one text for all four key-absent surfaces.
  it("names the key story and carries copy-voice's browser wording verbatim", () => {
    render(<HelpDialog open onClose={vi.fn()} topic={HELP_TOPICS.yourKey} />);
    expect(screen.getByTestId("help-dialog")).toHaveAttribute("aria-label", "Your key");
    expect(
      screen.getByText("Signing needs your key, and it isn't on this browser — nothing is signed without it."),
    ).toBeInTheDocument();
    expect(screen.getByText(/A recovery code brings the key to any device/)).toBeInTheDocument();
  });

  // Round 15 (copy-voice, *Your backing on your post*, blessed 2026-10-16):
  // the authoring number is BACKING, title included; "opinion" is the face's.
  it("names the one-axis pad's help Your backing on your post, in backing's words", () => {
    render(<HelpDialog open onClose={vi.fn()} topic={HELP_TOPICS.yourBackingOnYourPost} />);
    expect(screen.getByTestId("help-dialog")).toHaveAttribute("aria-label", "Your backing on your post");
    expect(
      screen.getByText(/^Publishing also signs your backing of your own post — for or against/),
    ).toBeInTheDocument();
    expect(screen.getByText(/An edit adds to it, starting at nothing/)).toBeInTheDocument();
    expect(screen.getByText(/give it an opinion on its face, like anyone's/)).toBeInTheDocument();
    expect(screen.queryByText(/signs your opinion on your own post/)).not.toBeInTheDocument();
  });

  // The italic `(+0.10)` is a `cg-exact` tail (readme §13): the face is drawn
  // either way, the digits only in exact mode, the spoken twin says both.
  it("draws the default backing's digits as an exact-mode tail with a spoken twin", () => {
    render(<HelpDialog open onClose={vi.fn()} topic={HELP_TOPICS.yourBackingOnYourPost} />);
    const tail = screen.getByText("(+0.10)", { exact: false });
    expect(tail).toHaveClass("cg-exact");
    expect(tail).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("Nice, For or against +0.10")).toHaveClass("sr-only");
  });

  it("says at most two things, per the copy rule", () => {
    for (const topic of Object.values(HELP_TOPICS)) {
      expect(topic.paragraphs.length).toBeLessThanOrEqual(2);
    }
  });

  // History.dc.html / Saved.dc.html help=open draw `DialogSurface`
  // (JoinPrompt.jsx): min(100vw − 2 × --dialog-inset, --dialog-max-width),
  // the body in --text-secondary, the answers `margin-top: var(--space-6)`.
  it("stands on the dialog surface's own box, body ink and answer row", () => {
    render(<HelpDialog open onClose={vi.fn()} topic={HELP_TOPICS.history} />);
    const dialog = screen.getByTestId("help-dialog");
    for (const token of DIALOG_SURFACE_BOX.split(" ")) expect(dialog).toHaveClass(token);
    expect(dialog).toHaveClass("w-[min(calc(100vw_-_4rem),20rem)]");
    expect(dialog.className).not.toMatch(/max-w-\[22rem\]|3\.375rem/);
    const body = screen.getByTestId("help-dialog-body");
    expect(body).toHaveClass("text-on-surface-variant", "mt-4", "gap-4");
    expect(body.querySelectorAll("p")).toHaveLength(2);
    expect(screen.getByTestId("help-dialog-close").parentElement).toHaveClass("mt-6", "justify-end");
  });

  describe("focus and the long text (HelpDialog.md:11, :15-:19)", () => {
    // jsdom has no modal dialog (setup.ts fills `open` only), so the two steps
    // of the HTML standard focus rides on are stood in here: `showModal()`
    // remembers what held focus, `close()` hands it back ("close the dialog").
    // Chromium 153 does both natively (lane w-fix88b's platform probe).
    const proto = HTMLDialogElement.prototype;
    const native = { showModal: proto.showModal, close: proto.close };
    const showModal = vi.fn();
    beforeEach(() => {
      const previous = new WeakMap<HTMLDialogElement, Element | null>();
      showModal.mockReset();
      proto.showModal = function (this: HTMLDialogElement) {
        showModal();
        previous.set(this, document.activeElement);
        this.open = true;
      };
      proto.close = function (this: HTMLDialogElement) {
        if (!this.open) return;
        this.open = false;
        const element = previous.get(this);
        previous.delete(this);
        if (element instanceof HTMLElement) element.focus();
        this.dispatchEvent(new Event("close"));
      };
    });
    afterEach(() => {
      proto.showModal = native.showModal;
      proto.close = native.close;
    });

    function Asker() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            ?
          </button>
          <HelpDialog open={open} onClose={() => setOpen(false)} topic={HELP_TOPICS.history} />
        </>
      );
    }

    function openFromTheAsker() {
      const asker = screen.getByRole("button", { name: "?" });
      asker.focus();
      fireEvent.click(asker);
      return asker;
    }

    it(":15 opens modally with focus on its title, never on Close, and keeps its name", () => {
      render(<Asker />);
      openFromTheAsker();
      // Modal, so the page beneath is inert and focus stays inside until it closes.
      expect(showModal).toHaveBeenCalledTimes(1);
      const title = screen.getByRole("heading", { level: 2, name: "History" });
      expect(title).toHaveFocus();
      expect(screen.getByTestId("help-dialog-close")).not.toHaveFocus();
      // A focus target, never a Tab stop, and no ring the boards do not draw.
      expect(title).toHaveAttribute("tabindex", "-1");
      expect(title).toHaveClass("outline-none");
      expect(screen.getByRole("dialog", { name: "History" })).toBe(screen.getByTestId("help-dialog"));
    });

    it(":15 lands on the title again at every opening", () => {
      render(<Asker />);
      openFromTheAsker();
      fireEvent.click(screen.getByTestId("help-dialog-close"));
      openFromTheAsker();
      expect(showModal).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("heading", { level: 2, name: "History" })).toHaveFocus();
    });

    it(":17 Close closes it and gives focus back to the ? that opened it", () => {
      render(<Asker />);
      const asker = openFromTheAsker();
      fireEvent.click(screen.getByTestId("help-dialog-close"));
      expect(screen.getByTestId("help-dialog")).not.toHaveAttribute("open");
      expect(asker).toHaveFocus();
    });

    it(":19 the scrim closes it and gives focus back to the ? that opened it", () => {
      render(<Asker />);
      const asker = openFromTheAsker();
      // A press on the dialog element itself is a press on its backdrop.
      fireEvent.click(screen.getByTestId("help-dialog"));
      expect(screen.getByTestId("help-dialog")).not.toHaveAttribute("open");
      expect(asker).toHaveFocus();
    });

    it(":11 scrolls its body alone, the title and Close held in view", () => {
      render(<HelpDialog open onClose={vi.fn()} topic={HELP_TOPICS.history} />);
      const dialog = screen.getByTestId("help-dialog");
      // A column only while open: a flex display on the closed dialog would show it.
      expect(dialog).toHaveClass("open:flex", "open:flex-col", "overflow-hidden");
      expect(dialog).not.toHaveClass("flex");
      expect(screen.getByTestId("help-dialog-body")).toHaveClass("min-h-0", "overflow-y-auto");
      expect(screen.getByRole("heading", { level: 2 })).toHaveClass("shrink-0");
      expect(screen.getByTestId("help-dialog-close").parentElement).toHaveClass("shrink-0");
    });
  });

  it("closes, and carries no other choice", () => {
    const onClose = vi.fn();
    render(<HelpDialog open onClose={onClose} topic={HELP_TOPICS.howSigningWorks} />);
    // It explains rather than asks: Close is the only control.
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(screen.getByTestId("help-dialog-close"));
    expect(onClose).toHaveBeenCalled();
  });
});

// The layer laid out at y=200..500, x=40..360: the scrim is everything outside it.
const PAD_POINT = { clientX: 200, clientY: 204 };
const SCRIM_POINT = { clientX: 200, clientY: 100 };

function layOut() {
  const onDrop = vi.fn();
  render(
    <HelpDialog open onClose={onDrop} topic={HELP_TOPICS.history} />,
  );
  const dialog = screen.getByTestId("help-dialog");
  dialog.getBoundingClientRect = () => new DOMRect(40, 200, 320, 300);
  return { dialog, onDrop };
}

describe("HelpDialog's scrim press", () => {
  it("drops on a press that starts and ends on the scrim", () => {
    const { dialog, onDrop } = layOut();
    fireEvent.pointerDown(dialog, SCRIM_POINT);
    fireEvent.click(dialog, SCRIM_POINT);
    expect(onDrop).toHaveBeenCalledTimes(1);
  });

  it("stays up on a press on its own padding", () => {
    const { dialog, onDrop } = layOut();
    fireEvent.pointerDown(dialog, PAD_POINT);
    fireEvent.click(dialog, PAD_POINT);
    expect(onDrop).not.toHaveBeenCalled();
  });

  // A press and release on two elements click their common ancestor, so a
  // selection dragged out of the layer arrives as a click on the dialog.
  it("stays up when a press begun inside is released on the scrim", () => {
    const { dialog, onDrop } = layOut();
    fireEvent.pointerDown(screen.getByRole("heading", { level: 2 }), PAD_POINT);
    fireEvent.click(dialog, SCRIM_POINT);
    fireEvent.pointerDown(dialog, PAD_POINT);
    fireEvent.click(dialog, SCRIM_POINT);
    expect(onDrop).not.toHaveBeenCalled();

    // The next press is read on its own.
    fireEvent.pointerDown(dialog, SCRIM_POINT);
    fireEvent.click(dialog, SCRIM_POINT);
    expect(onDrop).toHaveBeenCalledTimes(1);
  });

  it("stays up when a press begun on the scrim is released inside", () => {
    const { dialog, onDrop } = layOut();
    fireEvent.pointerDown(dialog, SCRIM_POINT);
    fireEvent.click(dialog, PAD_POINT);
    expect(onDrop).not.toHaveBeenCalled();
  });
});
