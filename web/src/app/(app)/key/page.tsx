import type { Metadata } from "next";

import { KeyCustodyGate } from "@/lib/identity/key-custody-gate";
import { ceremonyBackHref } from "@/lib/identity/key-custody-routes";
import { KeyCeremonyView } from "./key-ceremony-view";
import { KeyedMemberDoor } from "./keyed-member-door";

export const metadata: Metadata = {
  title: "Your key — CoGra",
};

type Props = { searchParams: Promise<{ [key: string]: string | string[] | undefined }> };

export default async function KeyPage({ searchParams }: Props) {
  const { from: raw } = await searchParams;
  const from = typeof raw === "string" ? raw : null;
  return (
    <KeyedMemberDoor>
      <KeyCustodyGate backHref={ceremonyBackHref(from)}>
        <KeyCeremonyView from={from} />
      </KeyCustodyGate>
    </KeyedMemberDoor>
  );
}
