"use client";

// THE CRASH PAGE (design/designs/canonical/behavior/AppCrash.md;
// screens/AppCrash.jsx): the bug notice's first line and one action, on the
// plain page surface. A render that threw, anywhere in the app, ends here.
//
// THE ONE BOUNDARY, AND THE OUTERMOST. Next.js draws an `error` file inside the
// layout above it, so inside the shell with its bottom bar, and :7 has neither
// a header nor a bar. This file stands in the root layout's place instead
// (Next.js docs, "error.js", "Global Error"), and no route keeps an `error`
// file that would catch the fault first.
//
// SO IT IS A DOCUMENT OF ITS OWN. The docs ask it for its own `html` and
// `body`, styles, fonts and title; the viewport the layout exports goes with
// the layout too. React also clears the attributes the head script set on the
// document, the chosen theme among them, so the page sets the theme again.
//
// `Reload` LOADS THE PAGE ANEW (:11), never the boundary's own `retry`, which
// renders again on the state that broke.

import "./globals.css";

import { useEffect, useLayoutEffect } from "react";

import { reportFault } from "@/lib/report-fault";
import { applyTheme, themePreference } from "@/lib/settings/device-preference";
import { StatusBarSync } from "@/lib/settings/status-bar-sync";
import { buttonClassName } from "@/lib/ui/button";
import { testAttributes } from "@/lib/ui/data-node";

import { figtree } from "./fonts";

export default function GlobalError({ error }: { error: unknown }) {
  // Before the paint, so a chosen theme never flashes the device's.
  useLayoutEffect(() => applyTheme(themePreference.read()), []);
  useEffect(() => reportFault("the app", error), [error]);

  return (
    <html lang="en" className={`${figtree.variable} h-full antialiased`}>
      <head>
        <title>CoGra</title>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      </head>
      <body>
        <StatusBarSync />
        <main className="mx-auto flex w-full max-w-2xl flex-col px-6 py-8">
          <h1 className="m-0 text-headline-small" {...testAttributes({ path: "crash.title" })}>
            {"This shouldn't have happened"}
          </h1>
          <div className="mt-6 flex flex-col gap-2">
            <button
              type="button"
              className={`${buttonClassName({ variant: "outline" })} w-full`}
              onClick={() => window.location.reload()}
              {...testAttributes({ path: "crash.reload" })}
            >
              Reload
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
