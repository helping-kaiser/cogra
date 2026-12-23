// A VALUE TOO LONG FOR THE ROW IS CUT, THE LABEL KEEPS ITS ROOM
// (SettingsRow.jsx, round 62; jakob 2026-11-23, E10 (a)): the value is a
// one-line place that never wraps and ends in "…", and beside a value the
// label holds its whole width. jsdom lays nothing out: these pin the classes
// that make the value the row's one shrinking part; the phone-fit harness
// measures the boxes.

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SettingsGroup, SettingsRow } from "./settings-row";

const EMAIL = "a.very.long.address.for.the.settings.row@example.com";
const classes = (id: string) => screen.getByTestId(id).className.split(/\s+/);

describe("SettingsRow's value", () => {
  it("is the one shrinking part: one line, cut with an ellipsis", () => {
    render(<SettingsRow label="Email" value={EMAIL} node={{ path: "settings.row" }} />);
    const value = classes("settings.row.value");
    // flex: 0 1 auto with min-width 0 — it may shrink below its text
    expect(value).toEqual(expect.arrayContaining(["flex-initial", "min-w-0", "truncate"]));
    expect(value).not.toContain("flex-none");
    expect(screen.getByTestId("settings.row.value")).toHaveTextContent(EMAIL);
  });

  it("leaves the label its whole width beside a value", () => {
    render(<SettingsRow label="Email" value={EMAIL} node={{ path: "settings.row" }} />);
    expect(classes("settings.row.label")).toContain("min-w-max");
    // the words' column keeps its min-content (the label's whole width)
    expect(screen.getByTestId("settings.row.label").parentElement?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["flex-1", "min-w-min"]),
    );
    expect(classes("settings.row.chevron")).toContain("flex-none");
  });

  // SettingsRow.jsx `cut` (jakob 2026-12-21, long-text audit, Q2).
  it("cuts the label too where it is asked to, and nowhere else", () => {
    const { rerender } = render(<SettingsRow cut label={"W".repeat(100)} inert node={{ path: "settings.row" }} />);
    expect(classes("settings.row.label")).toContain("truncate");
    rerender(<SettingsRow label="Sign out" action node={{ path: "settings.row" }} />);
    expect(classes("settings.row.label")).not.toContain("truncate");
  });

  it("lets a row without a value shrink its words as before", () => {
    render(<SettingsRow label="Sign out" action node={{ path: "settings.row" }} />);
    expect(classes("settings.row.label")).not.toContain("min-w-max");
    expect(screen.getByTestId("settings.row.label").parentElement?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["flex-1", "min-w-0"]),
    );
  });
});

// SettingsRow.jsx `help` (jakob 2026-11-12): the heading and its "?" share a row.
describe("SettingsGroup's help", () => {
  it("trails the heading in its own row, the heading taking the room before it", () => {
    render(
      <SettingsGroup label="Reading" help={<button type="button">?</button>} node={{ path: "settings.group" }}>
        <SettingsRow label="A row" />
      </SettingsGroup>,
    );
    const heading = screen.getByRole("heading", { level: 2, name: "Reading" });
    expect(heading.nextElementSibling).toBe(screen.getByRole("button", { name: "?" }));
    expect(heading.parentElement).toHaveClass("mb-2", "flex", "items-center", "gap-2");
    expect(heading).toHaveClass("flex-1", "px-4");
    expect(heading).not.toHaveClass("mb-2");
  });

  it("leaves a heading without one alone above its card", () => {
    render(
      <SettingsGroup label="Reading" node={{ path: "settings.group" }}>
        <SettingsRow label="A row" />
      </SettingsGroup>,
    );
    const heading = screen.getByTestId("settings.group.label");
    expect(heading.parentElement).toBe(screen.getByTestId("settings.group"));
    expect(heading).toHaveClass("mb-2", "px-4");
  });
});
