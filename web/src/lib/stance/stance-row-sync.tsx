"use client";

// WHAT A STANCE'S `Didn't sign` ROW DOES ON THE PAGE: its Retry with nothing
// staged, and its landing (DidntSign.md:33-37).

import type { Outcome } from "@/lib/api/outcome";
import type { DidntSignFeeder, DidntSignKindHooks } from "@/lib/didnt-sign/retry";
import type { StancePair } from "./model";
import type { StanceActProgress, StanceCommit, StanceData } from "./stance-data";

/** The name a stance's rows carry in their payload, and the shape version this build reads. */
export const STANCE_ROW_FEEDER = "stance";
export const STANCE_ROW_VERSION = 1;

export type StanceFeederDeps = {
  /** The account active in this tab now; a row of another account is never signed. */
  activeAccount(): string | null;
  /** Whether the tab's session, once settled, is still `account`'s. */
  settled(account: string): Promise<boolean>;
  readonly data: Pick<StanceData, "project" | "commit" | "sever">;
  /** Approves `application` with `pick` and signs the vouch it stages. */
  approve(
    application: { readonly id: string; readonly graphId: string },
    pick: StancePair,
    progress: StanceActProgress,
  ): Promise<Outcome<StanceCommit>>;
};

export const stanceFeeder: (deps: StanceFeederDeps) => DidntSignFeeder = () => ({
  feeder: STANCE_ROW_FEEDER,
  version: STANCE_ROW_VERSION,
  firstTry: () => false,
  signAfresh: async () => "failedAgain",
});

export const stanceKindHooks: (deps: {
  activeAccount(): string | null;
  readonly data: Pick<StanceData, "bundle">;
}) => DidntSignKindHooks = () => ({ snackbar: "" });
