"use client";

// YOUR KEY (design/designs/canonical/screens/YourKey.jsx, YourKeyGate.jsx,
// YourKeyAbsent.jsx; their behavior sidecars; auth.md "Key export";
// Android's KeyExportScreen): the browser shows the secret it holds, in two
// portable encodings, so the holder can act as their address without CoGra.
// Purely local — no upload, and the seed is never re-persisted.
//
// The key itself, its gate and its copies are the shared key step's parts
// (`lib/ui2/key-step.tsx`); this page draws them in its own frame, by custody:
// - the seed still retained → YOUR KEY opens with the key shown and nothing
//   asked first: it sits in this browser's store already, so a prompt would
//   prove nothing;
// - the seed sealed behind its backup → YOUR KEY GATE asks the current
//   recovery code before anything is shown;
// - no key here → YOUR KEY ABSENT: the notice leads, no key card is drawn,
//   and `Restore the key` stands only where a backup exists to restore from.
//   Where this browser lost the key for good and the server holds no backup,
//   the notice says that the account can't sign anymore (YourKeyAbsent.md:29, :31).

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useApolloClient } from "@apollo/client/react";

import { fetchSettingsAccount } from "@/lib/api/settings-api";
import type { BackupManager } from "@/lib/identity/backup";
import type { ExportedSecret } from "@/lib/identity/key-export";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import { useActiveAccountId } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { securityNotices, type SecurityNotices } from "@/lib/session/security-notices";
import { Card } from "@/lib/ui/card";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { NO_BACKUP_LINE } from "@/lib/ui/key-absent-notice";
import { PageHeader } from "@/lib/ui/page-header";
import { HelpDialog, HELP_TOPICS } from "@/lib/ui2/help-dialog";
import { KeyEncodings, KeyGate, SEALED_LINE, useKeyCopy, useKeyReveal } from "@/lib/ui2/key-step";
import { NoticeLine, NoticePanel } from "@/lib/ui2/notice-panel";
import { pillClassName } from "@/lib/ui2/pill-button";
import { QuietNote } from "@/lib/ui2/quiet-note";
import { RESTORE_ROUTE } from "@/lib/identity/key-custody-routes";
import { restoreQuery } from "@/lib/ui/restore-origin";

/** nodes.json `YourKey`, `YourKeyGate`: one page, one prefix. */
const PAGE: DataNode = { path: "yourKey" };
const FAULT = part(PAGE, "fault");
const CARD = part(PAGE, "exportCard");

/** The key-gone card's own title and sentences (FeedLockLost.md:27, ComposeKeyAbsent). */
export const KEY_GONE_TITLE = "This account can't sign anymore";
export const KEY_GONE_LINE =
  "Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account.";

const SECRET_NAMES: Record<ExportedSecret["kind"], string> = {
  actorKey: "Your actor key",
};

type KeyExportProps = {
  /** Test injection. */
  store?: IdentityStore;
  backup?: BackupManager;
  notices?: SecurityNotices;
};

export function KeyExportView(props: KeyExportProps = {}) {
  // The key shown is one account's: keyed by it, the page starts over when the
  // active account changes and keeps nothing of the one before.
  const account = useActiveAccountId();
  return <AccountKeyExport key={account ?? ""} {...props} />;
}

function AccountKeyExport({ store = identityStore, backup, notices = securityNotices }: KeyExportProps) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const { custody, secrets, gate, readFault } = useKeyReveal({ store, backup });
  const { copy, answer } = useKeyCopy("key-export-snackbar");

  const [backedUp, setBackedUp] = useState<boolean | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    void guard.run(() => fetchSettingsAccount(client)).then((outcome) => {
      if (outcome.kind === "success") setBackedUp(outcome.value.keyBackupCreatedAt != null);
    });
  }, [client, guard]);

  const absent = custody === "none";
  const noBackup = absent && backedUp === false;
  // The lost lock is kept for every account whose lock could not be opened, one with a backup too.
  // Only the server's word that there is no backup makes the key gone; an unread or failed answer does not.
  const gone = useSyncExternalStore(notices.subscribe, notices.keyGone, () => false) && noBackup;

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col">
      {/* A CEREMONY PINS (design/readme.md §4, "Browse collapses, task pins";
          on web "pinned means `position: sticky`" — the bar rides the page's
          edge and never hides), as settings' and About's do. */}
      <div className="sticky top-0 z-10 bg-surface" data-testid="key-export-header-bar">
        <PageHeader title="Your key" backHref="/settings" backLabel="Back to settings" node={part(PAGE, "header")} />
      </div>
      <div className="flex flex-col gap-4 px-6 pb-8 pt-2">
        {absent && gone && (
          <NoticePanel title={KEY_GONE_TITLE} corner="large" testId="key_export_no_actor">
            <NoticeLine>{KEY_GONE_LINE}</NoticeLine>
          </NoticePanel>
        )}
        {absent && !gone && (
          <NoticePanel
            title="Your key isn't on this browser"
            help={{ label: "Your key", onOpen: () => setHelpOpen(true) }}
            corner="large"
            testId="key_export_no_actor"
          >
            <NoticeLine>{noBackup ? NO_BACKUP_LINE : "There is no key on this browser to show."}</NoticeLine>
            {!noBackup && (
              <Link
                href={`${RESTORE_ROUTE}${restoreQuery("/settings/key")}`}
                data-testid="key_export_restore"
                className={pillClassName({ variant: "inverse", full: true })}
              >
                Restore the key
              </Link>
            )}
          </NoticePanel>
        )}

        {custody !== null && (
          <p className="m-0 text-body-medium text-on-surface-variant" {...testAttributes(part(PAGE, "body"))}>
            {custody === "sealed" && secrets === null
              ? SEALED_LINE
              : absent
                ? "This key signs everything you publish, and it lives only on the device it was made on. Store a copy somewhere safe and you keep it whatever happens to CoGra. Anyone who has a copy can act as you."
                : "This key signs everything you publish, and it lives only in this browser. Store a copy somewhere safe and you keep it whatever happens to CoGra. Anyone who has a copy can act as you."}
          </p>
        )}

        {secrets !== null && (
          <>
            {secrets.map((secret) => (
              <SecretCard key={secret.kind} secret={secret} onCopy={copy} />
            ))}
            <QuietNote node={part(PAGE, "note")}>
              Nothing here is sent anywhere — the key is read from this browser and shown.
            </QuietNote>
          </>
        )}

        {readFault !== null && (
          <p role="alert" {...testAttributes(FAULT)} className="m-0 text-body-medium text-error">
            {readFault}
          </p>
        )}

        {secrets === null && custody === "sealed" && (
          <KeyGate
            gate={gate}
            className="mt-4 flex flex-col gap-4"
            node={PAGE}
            commit={part(PAGE, "commit")}
            fault={FAULT}
          />
        )}
      </div>
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} topic={HELP_TOPICS.yourKey} />
      {answer}
    </main>
  );
}

/** One secret, both encodings, in its card. */
function SecretCard({ secret, onCopy }: { secret: ExportedSecret; onCopy: (value: string) => void }) {
  return (
    <section aria-labelledby={`secret-${secret.kind}`}>
      <Card node={CARD}>
        <h2 id={`secret-${secret.kind}`} className="m-0 text-title-medium" {...testAttributes(part(CARD, "title"))}>
          {SECRET_NAMES[secret.kind]}
        </h2>
        <KeyEncodings secret={secret} onCopy={onCopy} node={CARD} />
      </Card>
    </section>
  );
}
