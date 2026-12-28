// A PAGE'S FAULT UNDER ITS OWN RETRY: it stands until the new read is 200ms
// late, then `Loading…` stands in its place until the answer, and never a
// spinner (Terms.md:85, Privacy.md:87, Imprint.md:55, ResetNew.md:73,
// PostUnreachable.md:31, ProfileUnreachable.md:19, TagPage.md:121).

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";

import ImprintPage from "./imprint/page";
import { PostView } from "./posts/[id]/post-view";
import PrivacyPage from "./privacy/page";
import { ResetForm } from "./reset/reset-form";
import TermsPage from "./terms/page";
import { TopicView } from "./topics/[name]/topic-view";
import { ProfileScreen } from "./u/[handle]/profile-view";

let search = "";
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));

const server = startMswServer();
beforeEach(() => {
  search = "";
  window.localStorage.clear();
});

type Case = { name: string; page: ReactNode; read: string; fault: string; retry: string; search?: string };

it.each<Case>([
  { name: "Terms", page: <TermsPage />, read: "LegalDocument", fault: "terms.fault", retry: "terms.fault.retry" },
  { name: "Privacy", page: <PrivacyPage />, read: "LegalDocument", fault: "privacy.fault", retry: "privacy.fault.retry" },
  { name: "Imprint", page: <ImprintPage />, read: "LegalDocument", fault: "imprint.fault", retry: "imprint.fault.retry" },
  {
    name: "ResetNew",
    page: <ResetForm />,
    read: "PasswordResetLink",
    fault: "reset.fault",
    retry: "reset.fault.retry",
    search: "token=token-1",
  },
  { name: "PostUnreachable", page: <PostView postId="p1" />, read: "PostDetail", fault: "post-transport-error", retry: "post-retry" },
  {
    name: "ProfileUnreachable",
    page: <ProfileScreen handle="ada" />,
    read: "UserProfile",
    fault: "profile-transport-error",
    retry: "profile-retry",
  },
  { name: "TagPage", page: <TopicView name="rust" />, read: "HashtagDetail", fault: "topic-transport-error", retry: "topic-retry" },
])("$name: the fault, then Loading… once the read is late, then the answer", async ({ page, read, fault, retry, search: opened }) => {
  search = opened ?? "";
  let reads = 0;
  let held: Promise<void> | null = null;
  server.use(
    gqlLink.query(read, async () => {
      reads += 1;
      await held;
      return HttpResponse.error();
    }),
    gqlLink.operation(() => HttpResponse.error()),
  );
  renderWithProviders(page, { writeSigner: fakeWriteSigner() });
  await screen.findByTestId(fault);

  let release = () => {};
  held = new Promise<void>((resolve) => (release = resolve));
  fireEvent.click(screen.getByTestId(retry));
  // A second press while the read is out asks nothing more.
  fireEvent.click(screen.getByTestId(retry));
  expect(screen.getByTestId(fault)).toBeInTheDocument();
  expect(screen.queryByText("Loading…")).toBeNull();

  expect(await screen.findByText("Loading…")).toBeInTheDocument();
  expect(screen.queryByTestId(fault)).toBeNull();
  expect(screen.queryByRole("progressbar")).toBeNull();
  await waitFor(() => expect(reads).toBe(2));

  release();
  expect(await screen.findByTestId(fault)).toBeInTheDocument();
  expect(screen.queryByText("Loading…")).toBeNull();
});
