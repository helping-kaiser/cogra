/* THE FROZEN ACCOUNT UNDER A LEGAL HOLD — the second kind of freeze (the
   launch round; jakob 2026-12-07, "Yes, take C"; 2026-12-08, Zk6 and Zk7
   "both 1 and 2 as you recommended (a)").

   THE SAME LINE, AND NOTHING THAT TELLS MORE. An authority's order can
   forbid telling the holder anything, so the screen reads exactly as an
   ordinary freeze minus the key step: `This account is frozen. Write to
   contact@cogra.me.` and `Sign out`. Never a reason, never a word that
   names the hold. Where an order allows, the operator writes by mail.

   NO KEY STEP, AND NOTHING SAID ABOUT THE KEY. A legal hold shows no key and
   deletes nothing; a key already on the holder's device is not in CoGra's
   hands, so the screen claims nothing about where it is.

   `SIGN OUT` HERE ENDS THE SESSION AND CLEARS NOTHING (Zk7): no dialog,
   whatever the don't-remember switch says. The key, the draft, the kept
   picks, the rows on `Didn't sign`, the did-not-land cards and the recent
   searches all stay on the device (Zk9). The device decides at the press
   from what it knows (Zk8): one that has not learned of the hold signs out
   as usual.

   THE SCREEN FOLLOWS THE ACCOUNT: a hold that becomes an ordinary freeze
   turns this screen into `AccountFrozen`, and a lifted freeze opens the app
   as it would (jakob 2026-12-21, point 17).

   REGISTERED under the `frozen` prefix with `AccountFrozen`: `line`,
   `leave`. */
export const NODE = "frozen";
export function Screen() {
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: "32px 24px", overflow: "hidden" }}>
      <FrozenLine />
      <div style={{ marginTop: 32 }}>
        <Button style={{ width: "100%" }} node="leave">Sign out</Button>
      </div>
    </div>
  );
}
