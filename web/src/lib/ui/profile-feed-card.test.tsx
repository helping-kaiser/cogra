import { screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { expectKeepsNameUnits, LONG_HANDLE } from "@/test/names";
import { renderWithProviders } from "@/test/providers";
import { ProfileFeedCard } from "./profile-feed-card";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const typed = (value: string) => ({ value, status: "NORMAL" });

// design/readme.md §13, *Long text a person typed never covers another
// element* (jakob 2026-12-21, Q1; `_shared.jsx` `FEED_BIO`): the two-line bio
// breaks a long word and keeps a handle or a tag one unit.
it("keeps a handle and a tag in the bio one unit each, on its two lines", () => {
  renderWithProviders(
    <ProfileFeedCard
      person={{
        id: "u2",
        handle: "mira",
        displayName: typed("Mira Voss"),
        bio: typed(`Maps with @${LONG_HANDLE}, all of #saltmaps`),
        avatar: null,
      }}
      href="/u/mira"
      testId="person"
      onNotify={() => {}}
      onLinkCopied={() => {}}
    />,
  );
  const bio = screen.getByTestId("person-bio");
  expect(bio).toHaveClass("line-clamp-2");
  expectKeepsNameUnits(bio, [`@${LONG_HANDLE}`, "#saltmaps"]);
});
