"use client";

// THE KEY, SHOWN (design/designs/canonical/screens/_shared.jsx `KeyStep`;
// YourKey.md, YourKeyGate.md; auth.md "Key export"). One home for how this
// browser shows the key it holds: `Your key` draws its page from these parts,
// and `KeyStep` is the same export as a step on the surfaces where a key could
// be left behind (SignOutConfirm.md:47, DeleteAccount.md:51,
// DeleteAccountPending.md:19).
//
// WHAT GATES IT IS CUSTODY, NOT A CHOICE (web.md "Key custody"): a seed still
// retained is shown with nothing asked first; a seed sealed behind its backup
// asks for the current recovery code; with no key here there is nothing to show.
//
// THE KEY STAYS IN THIS COMPONENT'S MEMORY. It is read when the surface opens
// or the code opens the backup, held in React state alone, and dropped with the
// component or the account it belongs to. It is handed to no host, written
// nowhere and logged nowhere; the one way out is the reader's own copy.
//
// THE STEP HOLDS NOTHING BACK. It tells its host one thing at most, that the
// kept key's failed read stands (`onUnread`), for the words around it
// (SignOutConfirm.md:69); no answer and no commitment beside it waits on it.

import { useCallback, useEffect, useLayoutEffect, useState, type FormEvent, type ReactNode } from "react";
import { useApolloClient } from "@apollo/client/react";

import { RecoveryCode as RecoveryCodeCodec } from "@/lib/crypto/key-backup";
import { createBackupManager, type BackupManager, type RevealResult } from "@/lib/identity/backup";
import type { ExportedSecret } from "@/lib/identity/key-export";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import { useActiveAccountId } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { failedCallLine, fallbackMessage, WRONG_CODE_LINE } from "@/lib/ui/error-messages";
import { Snackbar } from "@/lib/ui/snackbar";

import { FormTextField } from "./form-fields";
import { InlineAction } from "./inline-action";
import { WaitingCommit } from "./waiting-commit";

/** Retained seed, seed behind the blob, or no key on this browser. */
export type Custody = "retained" | "sealed" | "none";

/** YourKeyGate.jsx: the gate's one sentence, wherever the gate stands. */
export const SEALED_LINE = "On this browser your key is sealed inside its backup.";

const LEAD = "Your key is yours to keep. Copy it before you go.";
/** DeleteAccount.md:63. */
const UNKEPT = "This device won't keep it.";

/** YourKeyGate.md:45, Restore.md:59: a code, and no backup for it to open. */
export const NO_BACKUP_TO_OPEN = "There's no backup on the server to open.";

const CODE_LENGTH = "A recovery code is 26 characters.";

/** Where a reveal that showed nothing says so: on the field, or above the commit. */
function revealLine(result: RevealResult): { field: string } | { fault: string } | null {
  switch (result.kind) {
    case "revealed":
      return null;
    case "malformedCode":
      return { field: CODE_LENGTH };
    case "wrongCode":
      return { field: WRONG_CODE_LINE };
    case "noSeed":
      return { fault: "This browser no longer holds your key." };
    case "noBackup":
      return { fault: NO_BACKUP_TO_OPEN };
    case "refused":
      return { fault: fallbackMessage(result.errors[0].code) };
    case "failed":
      // YourKeyGate.md: an INTERNAL is an answer, and only silence is no answer.
      return { fault: failedCallLine(result.cause) };
  }
}

async function readCustody(store: IdentityStore): Promise<Custody> {
  const [seed, key] = await Promise.all([store.actorSeed(), store.actorKey()]);
  return seed !== null ? "retained" : key !== null ? "sealed" : "none";
}

/** What the gate draws and answers with. */
export type KeyGateState = {
  readonly code: string;
  readonly onCode: (value: string) => void;
  readonly onSubmit: (event: FormEvent) => void;
  readonly busy: boolean;
  readonly fieldLine: string | null;
  readonly fault: string | null;
};

/**
 * Reads the key this browser holds into the calling component's memory. The
 * component must be keyed by the active account, so an account change drops it.
 */
export function useKeyReveal({
  store,
  backup: injectedBackup,
}: {
  store: IdentityStore;
  backup?: BackupManager;
}): {
  /** Null until this browser's custody has been read, or while it cannot be. */
  readonly custody: Custody | null;
  readonly secrets: readonly ExportedSecret[] | null;
  readonly gate: KeyGateState;
  /** Why the kept seed, read without a gate, showed nothing (YourKey.md:41); null otherwise. */
  readonly readFault: string | null;
} {
  const client = useApolloClient();
  const guard = useAuthGuard();

  const [builtBackup] = useState<BackupManager>(() => createBackupManager({ client, guard, store }));
  const backup = injectedBackup ?? builtBackup;

  const [custody, setCustody] = useState<Custody | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [secrets, setSecrets] = useState<readonly ExportedSecret[] | null>(null);
  /** `length` re-checks live; `wrong` stands until the next press. */
  const [fieldLine, setFieldLine] = useState<{ kind: "length" | "wrong"; text: string } | null>(null);
  /** Which reveal the line answers: the kept seed's own read, or a press of the gate. */
  const [fault, setFault] = useState<{ of: "read" | "gate"; text: string } | null>(null);

  const reveal = useCallback(
    async (of: "read" | "gate", run: () => Promise<RevealResult>) => {
      setBusy(true);
      setFieldLine(null);
      setFault(null);
      // A reveal that breaks is a failed one: it says its line and frees the press.
      const result = await run().catch((cause: unknown): RevealResult => ({ kind: "failed", cause }));
      setBusy(false);
      if (result.kind === "revealed") {
        setSecrets(result.secrets);
        // The code has done its work; it does not linger in the form.
        setCode("");
        return;
      }
      const line = revealLine(result);
      if (line !== null && "field" in line) {
        setFieldLine({ kind: line.field === CODE_LENGTH ? "length" : "wrong", text: line.field });
      } else if (line !== null) {
        setFault({ of, text: line.fault });
      }
      if (result.kind === "noSeed") {
        try {
          setCustody(await readCustody(store));
        } catch {
          // Storage gone with the seed: custody stays as last read, under the line.
        }
      }
    },
    [store],
  );

  useEffect(() => {
    let live = true;
    void readCustody(store).then(
      (read) => {
        if (!live) return;
        setCustody(read);
        // YourKey.md: a browser that still keeps the seed asks nothing first.
        if (read === "retained") void reveal("read", () => backup.revealRetained());
      },
      () => {
        // Storage this browser blocks: custody stays unread and nothing is shown.
      },
    );
    return () => {
      live = false;
    };
  }, [store, backup, reveal]);

  const onCode = (value: string) => {
    setCode(value);
    if (fieldLine?.kind === "length" && RecoveryCodeCodec.normalize(value).length === 26) setFieldLine(null);
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (busy || code === "") return;
    if (RecoveryCodeCodec.normalize(code).length !== 26) {
      setFault(null);
      setFieldLine({ kind: "length", text: CODE_LENGTH });
      return;
    }
    void reveal("gate", () => backup.revealFromBackup(code));
  };

  return {
    custody,
    secrets,
    gate: { code, onCode, onSubmit, busy, fieldLine: fieldLine?.text ?? null, fault: fault?.of === "gate" ? fault.text : null },
    readFault: fault?.of === "read" ? fault.text : null,
  };
}

/**
 * The copies' one answer: `Copied`, or nothing at all where the browser
 * refuses, the key staying on screen to copy by hand (YourKey.md). The answer
 * is placed by the caller, inside any dialog the key stands in: a snackbar
 * outside an open modal is inert and hidden beneath it.
 */
export function useKeyCopy(testId: string): { copy: (value: string) => void; answer: ReactNode } {
  const [copied, setCopied] = useState<{ token: number } | null>(null);
  const dismiss = useCallback(() => setCopied(null), []);
  const copy = (value: string) => {
    void navigator.clipboard?.writeText(value).then(
      () => setCopied((c) => ({ token: (c?.token ?? 0) + 1 })),
      () => {},
    );
  };
  return {
    copy,
    answer: (
      <Snackbar
        testId={testId}
        message={copied === null ? null : "Copied"}
        token={copied?.token}
        onDismiss={dismiss}
      />
    ),
  };
}

/**
 * One secret in both encodings, each with its own copy. The labels name the
 * formats exactly — an export nobody can feed to another tool is not an export
 * (design.md §7 keeps implementation vocabulary out of copy elsewhere; here
 * the format IS the content).
 */
export function KeyEncodings({
  secret,
  onCopy,
  node,
}: {
  secret: ExportedSecret;
  onCopy: (value: string) => void;
  node: DataNode;
}) {
  return (
    <>
      <SecretBlock
        label="PEM (PKCS#8)"
        copyLabel="Copy the PEM block"
        value={secret.pem}
        node={part(node, "pem")}
        onCopy={onCopy}
      />
      <SecretBlock
        label="Raw hex — Ed25519 private key"
        copyLabel="Copy the raw hex"
        value={secret.hex}
        node={part(node, "hex")}
        onCopy={onCopy}
      />
    </>
  );
}

function SecretBlock({
  label,
  copyLabel,
  value,
  node,
  onCopy,
}: {
  label: string;
  copyLabel: string;
  value: string;
  node: DataNode;
  onCopy: (value: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1" {...testAttributes(node)}>
      <div className="flex items-center gap-2">
        <span className="flex-1 text-label-large text-on-surface" {...testAttributes(part(node, "label"))}>
          {label}
        </span>
        <InlineAction ariaLabel={copyLabel} onClick={() => onCopy(value)} node={part(node, "copy")}>
          Copy
        </InlineAction>
      </div>
      <p
        {...testAttributes(part(node, "value"))}
        className="cg-selectable m-0 whitespace-pre-wrap rounded-extra-small border border-outline p-3 font-mono text-body-small text-on-surface [overflow-wrap:anywhere]"
      >
        {value}
      </p>
    </div>
  );
}

/** The gate's refusal goes with the code it answered. */
const gateFaultStands = (gate: KeyGateState) => gate.fault !== null && gate.code !== "";

/**
 * The gate's field and its `Show my key` (YourKeyGate.md); the sentence above
 * them is the caller's to place. `fault` is the registered node of the gate's
 * own refusal, a line between the two.
 */
export function KeyGate({
  gate,
  className,
  node,
  commit,
  fault,
}: {
  gate: KeyGateState;
  className: string;
  node: DataNode;
  /** The press's registered node: `commit` on `Your key`, `show` in the step. */
  commit: DataNode;
  fault: DataNode;
}) {
  return (
    <form onSubmit={gate.onSubmit} className={className} noValidate>
      <FormTextField
        label="Current recovery code"
        kind="code"
        mono
        enterKeyHint="go"
        placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX"
        value={gate.code}
        onChange={gate.onCode}
        error={gate.fieldLine}
        node={part(node, "current")}
      />
      {/* A commit that waits for the code wears no line above it. */}
      {gateFaultStands(gate) && (
        <p role="alert" {...testAttributes(fault)} className="m-0 text-body-medium text-error">
          {gate.fault}
        </p>
      )}
      <WaitingCommit
        label="Show my key"
        busyLabel="Showing my key…"
        reason="Waiting for your recovery code"
        waiting={gate.code === ""}
        busy={gate.busy}
        fault={null}
        node={commit}
      />
    </form>
  );
}

type KeyStepProps = {
  /** The step's own registered node: the host's `export`. */
  node: DataNode;
  /** The step's place in its host's column. */
  className?: string;
  /** This device drops its copy with the act: the second line under the lead (DeleteAccount.md:63). */
  unkept?: boolean;
  /** Hears whether the line of the kept key's failed read stands, never the gate's refusals and never anything of the key. */
  onUnread?: (standing: boolean) => void;
  /** What stands in the step's place on a browser whose custody was read and holds no key. */
  absent?: ReactNode;
  /** Test injection. */
  store?: IdentityStore;
  backup?: BackupManager;
};

/**
 * The key step: the lead over the key, or over the gate where the seed is
 * sealed. Where reading the kept key fails, the line `Your key` reads for that
 * failure stands under the lead (DeleteAccount.md:75, DeleteAccountPending.md:39,
 * SignOutConfirm.md:67, AccountFrozen.md:47); the gate's own refusal wears the
 * same node. It draws nothing on a browser that holds no key or whose storage
 * cannot be read (DeleteAccount.md:73, DeleteAccountPending.md:37,
 * SignOutConfirm.md:65, AccountFrozen.md:45), and
 * nothing until there is something under the lead. A host may name what stands
 * in its place on a browser read to hold no key (`absent`, AccountFrozen.md:49).
 */
export function KeyStep(props: KeyStepProps) {
  // The key is one account's. Keyed by it, the step starts over when the active
  // account changes, and nothing it held survives (react.dev, "Preserving and
  // Resetting State", resetting state with a key).
  const account = useActiveAccountId();
  if (account === null) return null;
  return <AccountKeyStep key={account} {...props} />;
}

function AccountKeyStep({
  node,
  className = "",
  unkept = false,
  onUnread,
  absent,
  store = identityStore,
  backup,
}: KeyStepProps) {
  const { custody, secrets, gate, readFault } = useKeyReveal({ store, backup });
  // Both lines wear the step's one `fault` node and never stand together:
  // `useKeyReveal` holds a single fault. The last line alone places the gate's
  // refusal; `{ lead: readFault ?? gate.fault, gate: null }` stands it under the lead.
  const lines = { lead: readFault, gate: gate.fault };
  const unreadStands = readFault !== null;
  // Before the paint, so the host's words never stand beside a line they contradict.
  useLayoutEffect(() => {
    if (!unreadStands) return;
    onUnread?.(true);
    return () => onUnread?.(false);
  }, [unreadStands, onUnread]);
  const { copy, answer } = useKeyCopy("key-step-snackbar");
  if (secrets === null && custody !== "sealed" && lines.lead === null) return custody === "none" ? absent : null;
  return (
    <>
      <div className={`flex flex-col gap-3 text-left ${className}`} {...testAttributes(node)}>
        <p className="m-0 text-body-medium text-on-surface-variant" {...testAttributes(part(node, "lead"))}>
          {LEAD}
        </p>
        {unkept && (
          <p className="m-0 text-body-medium text-on-surface-variant" {...testAttributes(part(node, "unkept"))}>
            {UNKEPT}
          </p>
        )}
        {lines.lead !== null && (
          <p role="alert" {...testAttributes(part(node, "fault"))} className="m-0 text-body-medium text-error">
            {lines.lead}
          </p>
        )}
        {secrets?.map((secret) => <KeyEncodings key={secret.kind} secret={secret} onCopy={copy} node={node} />)}
        {secrets === null && custody === "sealed" && (
          <>
            <p className="m-0 text-body-medium text-on-surface-variant" {...testAttributes(part(node, "sealed"))}>
              {SEALED_LINE}
            </p>
            <KeyGate
              gate={{ ...gate, fault: lines.gate }}
              className="flex flex-col gap-3"
              node={node}
              commit={part(node, "show")}
              fault={part(node, "fault")}
            />
          </>
        )}
      </div>
      {answer}
    </>
  );
}
