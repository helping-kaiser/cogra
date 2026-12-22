// `next/link` for a test that presses an arrow. Outside the app router Next's
// own link never reaches `onNavigate`; this one asks it first, as Next does,
// and records the address it would have gone to.

import type { ComponentProps } from "react";

type LinkProps = ComponentProps<"a"> & {
  onNavigate?: (event: { preventDefault: () => void }) => void;
  scroll?: boolean;
  prefetch?: boolean;
};

/** The addresses the links navigated to, in order; a test clears it. */
export const followed: string[] = [];

export default function MockLink({ onNavigate, onClick, scroll: _scroll, prefetch: _prefetch, ...anchor }: LinkProps) {
  return (
    <a
      {...anchor}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented) return;
        event.preventDefault();
        let stopped = false;
        onNavigate?.({ preventDefault: () => (stopped = true) });
        if (!stopped) followed.push(anchor.href ?? "");
      }}
    />
  );
}
