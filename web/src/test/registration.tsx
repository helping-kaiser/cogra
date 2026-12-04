// Scriptable registration runtime for UI tests: a flow whose progress
// the test emits, and a ceremony whose legs are vi.fn spies.

import { vi } from "vitest";

import type { StagedWriteView } from "@/lib/api/writes-api";
import type { KeyCeremony } from "@/lib/identity/key-ceremony";
import type { RegistrationFlow } from "@/lib/signing/registration-flow";
import { REGISTRATION_EXEMPTION, type Expectation } from "@/lib/signing/intent";
import type { RegistrationProgress } from "@/lib/signing/registration-signer";
import type { WriteSigner } from "@/lib/signing/write-signer";

export function fakeFlow(initial: RegistrationProgress | null = null) {
  let current = initial;
  const listeners = new Set<() => void>();
  const flow: RegistrationFlow = {
    progress: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    ensureAdvancing: vi.fn(),
    consumeLanded: vi.fn(() => false),
    reset: vi.fn(),
  };
  return {
    flow,
    emit(progress: RegistrationProgress | null) {
      current = progress;
      for (const l of listeners) l();
    },
  };
}

export function fakeCeremony(overrides: Partial<KeyCeremony> = {}): KeyCeremony {
  return {
    createActorKey: vi.fn(() =>
      Promise.resolve({
        publicKeyBase64: "cHVi",
        realizationAddress: "aa".repeat(20),
        attach: vi.fn(() => Promise.resolve({ kind: "attached" as const })),
      }),
    ),
    publicIdentity: vi.fn(() => Promise.resolve(null)),
    attachActorKey: vi.fn(() => Promise.resolve({ kind: "success" as const, value: true as const })),
    prepareBackedKey: vi.fn(() =>
      Promise.resolve({ code: "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE", confirm: vi.fn(() => Promise.resolve({ kind: "backedUp" as const })) }),
    ),
    ...overrides,
  };
}

export function fakeWriteSigner(overrides: Partial<WriteSigner> = {}): WriteSigner {
  const signer: WriteSigner = {
    signStaged: vi.fn((staged: StagedWriteView) =>
      Promise.resolve({ kind: "done" as const, id: staged.id, state: "RELAYING" as const }),
    ),
    // The batch leg is the real signer's shape — one `signStaged` per
    // write, in order — and it reads `signer.signStaged` rather than
    // closing over the default, so a test that scripts the single-write
    // leg has scripted the batch too.
    sign: vi.fn(async (writes: readonly StagedWriteView[], expected: Expectation) => {
      const results = [];
      for (const staged of writes) results.push(await signer.signStaged(staged, expected));
      return results;
    }),
    signCarriedAtLanding: vi.fn(async (writes: readonly StagedWriteView[]) => {
      const results = [];
      for (const staged of writes) {
        results.push(await signer.signStaged(staged, REGISTRATION_EXEMPTION));
      }
      return results;
    }),
    resume: vi.fn(() => Promise.resolve([])),
    ...overrides,
  };
  return signer;
}
