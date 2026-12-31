"use client";

// AN OPINION, A WALK-BACK OR A VOUCH WHOSE SURFACE WAS CLOSED WHILE IT SIGNED
// (DidntSign.md:3, :7, :15; RowSigning.md:9; ApprovePad.md:37).

import type { Outcome } from "@/lib/api/outcome";
import type { DidntSignMark, WriteFate } from "@/lib/didnt-sign/rows";
import type { StancePair } from "./model";
import type { StanceActProgress, StanceTarget } from "./stance-data";

/** The kinds a stance's row reads (DidntSign.md:7, :15). */
export type StanceRowKind = "opinion" | "walkBack" | "vouch";

/** What a row names its target by: `didntSign.unsigned.name` and `.mark`. */
export type StanceSubject = { readonly name: string; readonly mark: DidntSignMark };

/** The act a row signs again. */
export type StanceRowAct =
  /** Exactly the pick; `asked` is the dialog the reader confirmed it through. */
  | { readonly act: "pick"; readonly pick: StancePair; readonly asked: "none" | "walkBack" | "empty" }
  /** The walk-back over the standing the reader confirmed. */
  | { readonly act: "walkBack"; readonly rawSum: StancePair; readonly cost: number }
  /** The vouch of an approval; its application is known once the pad's seam names it. */
  | { readonly act: "vouch"; readonly pick: StancePair; readonly applicationId: string | null };

/** What a row keeps of its act. */
export type StanceRowKept = {
  readonly target: StanceTarget;
  /** How copy names the target: "this post", "@ada". */
  readonly label: string;
  /** The node the act points at, once a read named it. */
  readonly node: string | null;
  readonly act: StanceRowAct;
};

/** Where an act's answer stands: taken after all, on its row, or on the surface as ever. */
export type StanceActEnd = "taken" | "row" | "surface";

/** One pressed act, from its press to its answer. */
export type PressedStanceAct = {
  readonly progress: StanceActProgress;
  close(): void;
  drop(): void;
  settle(outcome: Outcome<unknown>): Promise<StanceActEnd>;
};

export type StanceFateReader = (writeId: string, owner: string) => Promise<WriteFate>;

export const registerStanceFateReader: (read: StanceFateReader) => () => void = () => () => {};

export const pressStanceAct: (
  by: string,
  pressed: { readonly kind: StanceRowKind; readonly subject: StanceSubject; readonly kept: StanceRowKept },
) => PressedStanceAct = () => ({
  progress: { named: () => {}, staged: () => {}, answered: () => {} },
  close: () => {},
  drop: () => {},
  settle: async () => "surface",
});

/** Settles the acts' row writes, for tests. */
export const stanceRowsSettledForTests: () => Promise<void> = async () => {};
