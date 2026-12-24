import { Figtree } from "next/font/google";

// One variable family for everything (design.md §3). latin-ext is not
// optional: `İ ğ ş` live there, so a latin-only subset silently breaks
// Turkish. next/font self-hosts at build time, so no request reaches Google
// from the browser. It stands in a file of its own because two documents wear
// it, the root layout's and the crash page's, and each call of the loader
// would host the family once more (Next.js docs, "Using a font definitions
// file").
export const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin", "latin-ext"],
});
