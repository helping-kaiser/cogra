import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithProviders as render } from "@/test/providers";

import { AboutView, TOPICS, topicKey } from "./about-view";

let search = new URLSearchParams("from=settings");
vi.mock("next/navigation", () => ({ useSearchParams: () => search }));

const topic = (key: string) =>
  screen.getAllByTestId("about.topic").find((element) => element.getAttribute("data-testid-key") === key)!;
const row = (key: string) =>
  screen.getAllByTestId("about.topic.row").find((element) => element.getAttribute("data-testid-key") === key)!;

beforeEach(() => {
  search = new URLSearchParams("from=settings");
});

/**
 * The board's topics, read from `About.jsx` itself: each `<Topic title="…">`
 * and the string paragraphs of its answer, in the drawn order.
 */
function boardTopics(): { title: string; answer: string[] }[] {
  const board = readFileSync(
    join(process.cwd(), "..", "design", "designs", "canonical", "screens", "About.jsx"),
    "utf8",
  );
  const topics: { title: string; answer: string[] }[] = [];
  for (const found of board.matchAll(/<Topic title="([^"]+)"[^>]*>\s*\{\[([\s\S]*?)\]\}\s*<\/Topic>/g)) {
    // The answer's paragraphs are plain JS string literals, quotes escaped.
    const answer = [...found[2]!.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((line) => JSON.parse(`"${line[1]}"`) as string);
    topics.push({ title: found[1]!, answer });
  }
  return topics;
}

describe("About CoGra", () => {
  it("says every topic word for word as the board draws it, in its order", () => {
    const board = boardTopics();
    expect(board).toHaveLength(9);
    expect(TOPICS.map((t) => ({ title: t.title, answer: [...t.answer] }))).toEqual(board);
  });

  // About.jsx:203-204 — an applicant reads and waits; nothing of theirs waits
  // with the application (the once-each road was never offered).
  it("tells an applicant they post and give opinions once they're in", () => {
    render(<AboutView />);
    fireEvent.click(row("getting-in-and-being-let-in"));
    const words = topic("getting-in-and-being-let-in").textContent ?? "";
    expect(words).toContain(
      "you are an applicant: you can read everything, and you can post and give opinions once you're in.",
    );
    expect(words).toContain("If your application is closed, your account stays — anyone can still vouch you in.");
    expect(words).not.toContain("write one post");
    expect(words).not.toContain("These wait with your application");
  });

  it("keys every topic the way the registry does", () => {
    expect(TOPICS.map((t) => topicKey(t.title))).toEqual([
      "what-this-is",
      "your-feed-is-your-own-steps",
      "everything-here-is-public",
      "an-opinion-says-two-things",
      "nothing-is-lost",
      "money-follows-the-reach-you-made",
      "getting-in-and-being-let-in",
      "your-key-is-yours",
      "this-page-grows",
    ]);
  });

  it("opens_with_every_topic_closed", () => {
    render(<AboutView />);
    expect(screen.getAllByTestId("about.topic")).toHaveLength(9);
    expect(screen.queryByTestId("about.topic.answer")).not.toBeInTheDocument();
    for (const button of screen.getAllByTestId("about.topic.row")) {
      expect(button).toHaveAttribute("aria-expanded", "false");
    }
  });

  it("topics_open_and_fold_independently", () => {
    render(<AboutView />);
    fireEvent.click(row("what-this-is"));
    fireEvent.click(row("nothing-is-lost"));
    expect(row("what-this-is")).toHaveAttribute("aria-expanded", "true");
    expect(topic("what-this-is")).toHaveTextContent(
      "CoGra is a place to read and write in public",
    );
    expect(topic("nothing-is-lost")).toHaveTextContent("Nothing disappears quietly.");
    fireEvent.click(row("what-this-is"));
    expect(row("what-this-is")).toHaveAttribute("aria-expanded", "false");
    expect(row("nothing-is-lost")).toHaveAttribute("aria-expanded", "true");
  });

  it("back_reads_back_to_settings_from_settings", () => {
    render(<AboutView />);
    const back = screen.getByTestId("about.header.back");
    expect(back).toHaveAccessibleName("Back to settings");
    expect(back).toHaveAttribute("href", "/settings");
    expect(screen.getByTestId("about.header.title")).toHaveTextContent("About CoGra");
  });

  // About.md:27, :29 — opened from the landing, whose door names no origin.
  it("reads a plain Back to the root, the landing, from any other door", () => {
    search = new URLSearchParams();
    render(<AboutView />);
    expect(screen.getByTestId("about.header.back")).toHaveAccessibleName("Back");
    expect(screen.getByTestId("about.header.back")).toHaveAttribute("href", "/");
  });

  // Join.md:23 — About's Back brings the form back, and the form keeps the
  // way it was reached, so its own Back still leads where it did (:13, :15).
  it("back_returns_to_the_join_form_it_was_opened_from_keeping_its_door", () => {
    const id = "0198c9a2-1f6b-7c31-9d70-3a4f5b6c7d8e";
    search = new URLSearchParams(`from=join&invite=${id}&door=1`);
    const { unmount } = render(<AboutView />);
    expect(screen.getByTestId("about.header.back")).toHaveAttribute("href", `/join/${id}?from=door`);
    unmount();
    search = new URLSearchParams(`from=join&invite=${id}`);
    render(<AboutView />);
    expect(screen.getByTestId("about.header.back")).toHaveAttribute("href", `/join/${id}`);
  });
});
