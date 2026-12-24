// THE QUIET LINE'S EXACT MARKUP (Feed.md:25; Notifications.md:63). Six lists
// draw it through one component, so the element, its classes, its words and its
// node ids are pinned here once, attribute by attribute.

import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { InlineAction } from "@/lib/ui2/inline-action";

import { MoreFault } from "./more-fault";

it.each(["feed.moreFault", "notifications.list.moreFault"])("draws %s and its Retry part, attribute by attribute", (path) => {
  const drawn = render(
    <p role="alert" className="m-0 px-1 pb-4 pt-2 text-body-medium text-on-surface-variant" data-testid={path}>
      {"Couldn't load more"} <span aria-hidden="true">—</span>{" "}
      <InlineAction size="sm" node={{ path: `${path}.retry` }}>
        Retry
      </InlineAction>
    </p>,
  );
  const expected = drawn.container.innerHTML;
  drawn.unmount();
  const { container } = render(<MoreFault node={{ path }} onRetry={() => {}} />);
  expect(container.innerHTML).toBe(expected);
});

it("wears the two ids of a list with no registered node, and its Retry asks", () => {
  const onRetry = vi.fn();
  render(<MoreFault testId="line" retryTestId="again" onRetry={onRetry} />);
  expect(screen.getByTestId("line")).toHaveAttribute("role", "alert");
  fireEvent.click(screen.getByTestId("again"));
  expect(onRetry).toHaveBeenCalledTimes(1);
});
