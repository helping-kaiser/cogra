/* FEED · THE NEW TERMS NOT YET ACCEPTED (round 89; jakob 2026-12-04, T3
   "jep", and his rule "if you dont accept the terms you cant use"; 2026-12-21,
   O-T3 "as drafted"). From the day a new Terms version applies, a member who
   has not accepted it reads as before, and every door that signs answers in
   place, in the applicant's model (`You can post once you're in.`), with
   one snackbar line and an action to the accept step: `Accept the new Terms
   to post.` with `Read them`. The verb is the door's own, the one the
   applicant's line for the same door reads (post, comment, give your
   opinion, invite, vouch). Saving, hiding, settings, signing out and
   deleting the account stay open; reading stays as it is for everyone.

   DRAWN ONCE, on the feed: the bar's `New post` pressed, the snackbar over
   the member's own feed. The feed and its bar are `Feed`'s, as the member
   sees them every day; how a locked door looks before it is pressed is not
   ruled and is drawn as it always looks (listed for jakob).

   `Read them` opens the Terms page with its `Accept` (`TermsAccept`), its
   arrow `Back to feed`. The law for which doors lock is written once, in
   this board's sidecar.

   REGISTERED under the feed's own prefix, named as `FeedNewerVersion`
   names its snackbar and action; the plate carries the feed's paths. Only
   the snackbar's action is wired here; the shell's controls are `Feed`'s. */
export const NODE = "feed";
export function Screen() {
  return (
    <>
      <CograBand trailing={<FeedFilter node="filterTrigger" />} node="band" />
      <FeedList>
        <PostCard {...ADA_POST} bundle={mkBundle(0.55, 0.2)} node="card" />
        <PostCard {...TOBIAS_POST} bundle={mkBundle(0.1, 0.1)} node="card" />
      </FeedList>
      <Snackbar message="Accept the new Terms to post." action="Read them" offset={80} node="snackbar" />
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}
