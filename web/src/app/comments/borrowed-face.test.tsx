import { InMemoryCache } from "@apollo/client";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { BorrowedViewDocument, type BorrowedViewQuery } from "@/__generated__/graphql";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { useBorrowedFace } from "./borrowed-face";

const server = startMswServer();

function Probe({ active }: { active: boolean }) {
  const face = useBorrowedFace(active);
  return <p data-testid="face">{face === null ? "none" : face.handle}</p>;
}

/** The band's read, counted. */
function counted(handle: string | null) {
  const asked = { n: 0 };
  server.use(
    gqlLink.query("BorrowedView", () => {
      asked.n += 1;
      return HttpResponse.json({
        data: {
          borrowedView:
            handle === null
              ? null
              : {
                  __typename: "User",
                  id: `vantage-${handle}`,
                  handle,
                  displayName: { __typename: "ModeratedText", value: handle },
                  avatar: null,
                },
        },
      });
    }),
  );
  return asked;
}

// ReplyEntry.md:35 — the guest's foot wears the borrowed view's face, the
// band's own read, and never a read of its own.
describe("useBorrowedFace", () => {
  it("answers from the read an earlier surface left, asking nothing", async () => {
    const asked = counted("other");
    const cache = new InMemoryCache();
    // As the wire answers it, typename included (the generated type leaves it out).
    const left = {
      borrowedView: {
        __typename: "User",
        id: "vantage-miravoss",
        handle: "miravoss",
        displayName: { __typename: "ModeratedText", value: "Mira Voss" },
        avatar: null,
      },
    } as unknown as BorrowedViewQuery;
    cache.writeQuery({ query: BorrowedViewDocument, data: left });
    renderWithProviders(<Probe active />, { cache });
    expect(screen.getByTestId("face")).toHaveTextContent("miravoss");
    // Give a stray read every chance to go out before counting.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(asked.n).toBe(0);
  });

  it("makes the band's read once when nothing asked it yet", async () => {
    const asked = counted("miravoss");
    renderWithProviders(<Probe active />);
    await waitFor(() => expect(screen.getByTestId("face")).toHaveTextContent("miravoss"));
    expect(asked.n).toBe(1);
  });

  it("names nobody when the view is the reader's own", async () => {
    const asked = counted(null);
    renderWithProviders(<Probe active />);
    await waitFor(() => expect(asked.n).toBe(1));
    expect(screen.getByTestId("face")).toHaveTextContent("none");
  });

  it("lets the face go once the reader signs in under a mounted sheet", async () => {
    counted("miravoss");
    function Flip() {
      const [active, setActive] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setActive(false)}>
            sign in
          </button>
          <Probe active={active} />
        </>
      );
    }
    renderWithProviders(<Flip />);
    await waitFor(() => expect(screen.getByTestId("face")).toHaveTextContent("miravoss"));
    fireEvent.click(screen.getByRole("button", { name: "sign in" }));
    expect(screen.getByTestId("face")).toHaveTextContent("none");
  });

  it("asks nothing and names nobody for a signed-in reader", async () => {
    const asked = counted("miravoss");
    renderWithProviders(<Probe active={false} />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(asked.n).toBe(0);
    expect(screen.getByTestId("face")).toHaveTextContent("none");
  });
});
