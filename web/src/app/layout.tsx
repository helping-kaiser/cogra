import type { Metadata, Viewport } from "next";
import { Figtree } from "next/font/google";
import "./globals.css";

import { ApolloWrapper } from "@/lib/apollo-wrapper";
import { AccountDeletionProvider } from "@/lib/deletion/deletion-status";
import { DidntSignSync } from "@/lib/didnt-sign/didnt-sign-sync";
import { SeenRecordSync } from "@/lib/history/seen-record-sync";
import { DeviceLockKeeper } from "@/lib/identity/device-lock-keeper";
import { AccountPreferencesSync } from "@/lib/settings/account-preferences-sync";
import { GeekModeSync } from "@/lib/settings/geek-mode-sync";
import { StatusBarSync } from "@/lib/settings/status-bar-sync";
import { THEME_BOOT_SCRIPT } from "@/lib/settings/theme-boot";
import { InstallOfferKeeper } from "@/lib/session/install-app";
import { SessionProvider } from "@/lib/session/provider";
import { AuthRuntimeProvider } from "@/lib/session/runtime";
import { RegistrationProvider } from "@/lib/signing/provider";
import { HiddenProvider } from "@/lib/hidden/provider";
import { RemovalProvider } from "@/lib/removal/provider";
import { SavedProvider } from "@/lib/saved/provider";
import { StanceDataProvider } from "@/lib/stance/provider";
import { KeptBatchRowSync } from "@/lib/stance/kept-batch-row";
import { ClientMoves } from "@/lib/ui/client-moves";
import { KeyboardInsetSync } from "@/lib/ui2/keyboard-inset-sync";

import { AccountFrozenGate } from "./account-frozen-gate";
import { AppShell } from "./shell";

// One variable family for everything (design.md §3). latin-ext is not
// optional: `İ ğ ş` live there, so a latin-only subset silently breaks
// Turkish. next/font self-hosts at build time, so no request reaches Google
// from the browser.
const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin", "latin-ext"],
});

export const metadata: Metadata = {
  title: "CoGra",
  description: "The CoGra web app.",
};

// cover lets the fixed bottom bar extend into the home-indicator area,
// where its own safe-area padding keeps the slots tappable.
export const viewport: Viewport = {
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The theme chosen in Settings rides the document as `data-theme`, and
    // Show exact values as `data-geek`, both set by the head script before
    // the first paint — React did not render them, so the two attributes are
    // the hydration differences this element owns.
    <html
      lang="en"
      className={`${figtree.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        {/* Also writes the status bar's theme-color meta before the first
            paint; `StatusBarSync` keeps it in step (`status-bar.ts`). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      {/* THE DOCUMENT DOES NOT SCROLL — the shell's middle does (`shell.tsx`).
          A percentage height resolves against the LARGE viewport, so a body
          left at `min-h-full` stands taller than the shell's `100dvh` by
          exactly the address bar, and the document keeps that much scroll to
          give away. Pinned to the dynamic viewport and closed, it has none,
          which is also what keeps the address bar from moving at all. */}
      <body className="h-dvh overflow-hidden flex flex-col">
        <SessionProvider>
          <ApolloWrapper>
            <AuthRuntimeProvider>
              <AccountPreferencesSync />
              <GeekModeSync />
              <StatusBarSync />
              <KeyboardInsetSync />
              <InstallOfferKeeper />
              <SeenRecordSync />
              <DeviceLockKeeper />
              <ClientMoves />
              <AccountDeletionProvider>
                <RegistrationProvider>
                  {/* The `Didn't sign` feeders and the once-per-load ask (needs the signer). */}
                  <DidntSignSync />
                  <StanceDataProvider>
                    {/* The kept batch's `Didn't sign` feeder (needs the stance commit). */}
                    <KeptBatchRowSync />
                    <SavedProvider>
                      <HiddenProvider>
                        {/* An author's removal outlives its dialog (FeedRemoveConfirm.md:23). */}
                        <RemovalProvider>
                          {/* A frozen account's screen stands in the shell's place. */}
                          <AccountFrozenGate>
                            <AppShell>{children}</AppShell>
                          </AccountFrozenGate>
                        </RemovalProvider>
                      </HiddenProvider>
                    </SavedProvider>
                  </StanceDataProvider>
                </RegistrationProvider>
              </AccountDeletionProvider>
            </AuthRuntimeProvider>
          </ApolloWrapper>
        </SessionProvider>
      </body>
    </html>
  );
}
