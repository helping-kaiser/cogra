// The app's destinations: type-safe routes (Navigation 2.8+), one
// `@Serializable` type per screen, and the link paths the graph claims.

package com.cogra.app.navigation

import com.cogra.feature.content.CHATS_FROM_FEED
import com.cogra.feature.content.StreamOrigin
import com.cogra.feature.legal.LegalDoor
import kotlinx.serialization.Serializable

/**
 * The Feed tab's nested graph: the feed's root and every screen opened from
 * it, whatever that screen is about (design/readme.md §13 — "a stack is
 * where a screen was opened FROM").
 */
@Serializable
data object FeedTab

/** The Profile tab's nested graph: the reader's own profile and every screen opened from it. */
@Serializable
data object ProfileTab

/** The Explore tab's nested graph: Explore and every screen a search or its door opens. */
@Serializable
data object ExploreTab

/** The Wallet tab's nested graph: today its coming-soon door, and what its band opens. */
@Serializable
data object WalletTab

// The destinations (type-safe routes, Navigation 2.8+).

/**
 * The invite door. [inviteId] is a link opened from outside the app;
 * [invalid] opens the door in its unusable reading (`JoinInvalid`), where
 * the form sends a link the registration found spent.
 */
@Serializable
data class InviteEntry(val inviteId: String? = null, val invalid: Boolean = false)

/**
 * The application form, holding a checked link and its inviter (`Join`):
 * the handle, the written name where there is one and the picture, as the check served
 * them (Join.md:9).
 */
@Serializable
data class Join(
    val inviteId: String,
    val inviterHandle: String,
    val inviterName: String? = null,
    val inviterAvatarUrl: String? = null,
)

/**
 * The frozen account's screen, alone in place of the whole shell (AccountFrozen.md,
 * AccountFrozenHold.md). The root of [AuthPhase.FROZEN], never navigated to by a door.
 */
@Serializable
data object Frozen

@Serializable
data object Login

@Serializable
data object PasswordReset

/** The reset mail's landing (`ResetNew`) — the App Link on `/reset?token=`. */
@Serializable
data class ResetNew(val token: String)

/** A spent or expired reset link (`ResetExpired`), opened in ResetNew's place. */
@Serializable
data object ResetExpired

@Serializable
data object Restore

@Serializable
data object KeyCeremony

@Serializable
data object Feed

/** Explore — the bar's search slot (Explore.md); searching is a state of this root, never a route. */
@Serializable
data object Explore

/** The Wallet tab's root: the coming-soon door (WalletComingSoon.md). */
@Serializable
data object Wallet

/** Every topic the reader holds, behind Explore's door (YourTopics.md). */
@Serializable
data object YourTopics

/**
 * The composer. [postId] names an edit target; [referenceTargetId]
 * arrives from a node's Reference affordance and opens a fresh post
 * with that node already staged as a chip (D20).
 */
@Serializable
data class ComposePost(
    val postId: String? = null,
    val referenceTargetId: String? = null,
    /** A tag card's act: the composer opens with this tag already staged (History.md:63). */
    val tag: String? = null,
)

/**
 * A post's detail. [from] names where the reader came from, which the back
 * arrow reads (`saved` → `Back to Saved`); [commentId] lands the thread on
 * that comment, opened over the post (Saved.md), and [aimReply] — a comment
 * card's comment glyph — opens the reply composer aimed at it.
 */
@Serializable
data class PostDetail(
    val postId: String,
    val from: String? = null,
    val commentId: String? = null,
    val aimReply: Boolean = false,
    /** Just signed here — `ComposeLanded`'s snackbar, said once. */
    val published: Boolean = false,
    /**
     * Opened by the reader's own edit, taken from a card (EditCompose.md:133):
     * the first read is the reader's ask, so it lands over a held copy.
     */
    val edited: Boolean = false,
    /**
     * THE DOOR IS A POST OF A LIST THE STREAM WALKS (Reel.md:7): Explore's post
     * results and a profile's `Everything` cards. For a clip at least as tall as
     * it is wide the page hands on to THAT list's stream (a [StreamOrigin]
     * token), never the one holding one clip; null hands on to the one clip.
     */
    val listStream: String? = null,
    /**
     * The door is a comment's head row naming a comment (jakob 2026-12-16,
     * point 15): the post's page lands on that comment, but the stream a clip
     * hands on to opens without the thread.
     */
    val headRow: Boolean = false,
    /**
     * The thread stands raised over the post, landed on nothing: a reply's
     * restore returning over the post (ReplySealKeyAbsent.md:7, Restore.md:39).
     */
    val threadUp: Boolean = false,
)

/**
 * The stream (`Reel.md`), opened on [postId] — the clip tapped — and paging
 * through the list it was opened from, which stands directly below it in the
 * same tab's stack. [from] names that list, a [StreamOrigin.token]: the feed,
 * Saved, History, a profile's posts (the reader's own or another's) or a tag's
 * page (`Reel.md:3`, `:245`).
 *
 * A DOOR IN NO SUCH LIST opens the stream holding that one clip
 * ([StreamOrigin.Door], `Reel.md:5`, `:7`), carrying what the post's page was
 * asked for: [commentId] raises the thread over the clip landed on it and
 * [aimReply] aims its composer (`:11`); [published] and [edited] are the
 * landing after the reader created or edited the post (`:13`, `:15`, `:163`).
 */
@Serializable
data class Reel(
    val postId: String,
    val from: String = StreamOrigin.Feed.token,
    val commentId: String? = null,
    val aimReply: Boolean = false,
    val published: Boolean = false,
    val edited: Boolean = false,
    /** The thread stands up from the first frame, landed on nothing ([PostDetail.threadUp]). */
    val threadUp: Boolean = false,
)

/**
 * The reply wizard, pinned to what it answers (graph.json `ReplyEntry`
 * 5 and 7): [isComment] false is the post, true the comment.
 *
 * The card's words ride the route rather than a second read — a
 * composer that had to fetch its own target would open empty, and the
 * thread already holds every one of these.
 */
@Serializable
data class ReplyWizard(
    val targetId: String,
    val isComment: Boolean,
    val title: String,
    val snippet: String,
    val authorHandle: String,
    val avatarUrl: String? = null,
    /**
     * The post whose thread the reply answers in: a restore begun at the seal
     * returns over that post (ReplySealKeyAbsent.md:7). Null where unknown.
     */
    val postId: String? = null,
)

/** `CommentEdit` on an own comment (graph.json `ReplyMedia` 6). */
@Serializable
data class EditComment(val commentId: String, val parentTitle: String)

/** A topic by its canonical name — reachable from a chip anywhere (D20). [from] names the back arrow's origin. */
@Serializable
data class Topic(val name: String, val from: String? = null)

/** An actor's profile; a null handle is the viewer's own (the tab). [from] names the back arrow's origin. */
@Serializable
data class Profile(val handle: String? = null, val from: String? = null)

/**
 * The opinions page (`ProfileStances`), opened from a profile's figures and
 * standing in that profile's stack: [handle] is the profile's, null on the
 * reader's own root. Its arrow returns to the profile as it was left.
 * [given] is the figure that opened it: the page opens on Given from
 * `Opinions given`, on Received from `Opinions received` (ProfileStances.md:11).
 */
@Serializable
data class ProfileStances(val handle: String? = null, val given: Boolean = false)

/**
 * The Feed score's trace (FeedEntry and below): the thing the score was
 * tapped on, where ([from], `TraceOrigin.param`), whether it still settles,
 * the view its figure was computed in, the card's cover of it — the words
 * ride the route as the reply wizard's do, so no level reads its own thing —
 * and how deep: [path] and [step] count from 1, 0 being none; [records] is
 * the floor under that step.
 */
@Serializable
data class ScoreTrace(
    val targetId: String,
    /** A `TraceThingKind` name. */
    val kind: String,
    val from: String,
    val settling: Boolean = false,
    val viewer: String? = null,
    val coverTitle: String? = null,
    val coverSnippet: String? = null,
    val discName: String? = null,
    val discSrc: String? = null,
    val markSrc: String? = null,
    /** ISO-8601; the thing's own age, where its publish is a step. */
    val createdAt: String? = null,
    val path: Int = 0,
    val step: Int = 0,
    val records: Boolean = false,
)

/** The reader's Saved list, reached from their own profile's ⋮ (Saved.md). */
@Serializable
data object Saved

/** The reader's History, reached from their own profile's ⋮ (History.md), Saved's sibling. */
@Serializable
data object History

/**
 * The reader's notification list, reached from the bell on a root band
 * (Notifications.md). [from] names the root the bell was tapped on — the slot
 * the bar keeps lit and the root the back arrow names.
 */
@Serializable
data class Notifications(val from: String = "feed")

@Serializable
data object ProfileEdit

/**
 * The profile-picture flow (`AvatarCrop`, then `AvatarSeal` or back).
 *
 * The crop's Next has two outcomes (AvatarCrop.md). Off the avatar's change
 * badge it opens the picture's own seal. Opened from Change picture on the
 * edit form ([fromEdit]) it brings the picture back to that form, whose one
 * seal signs it with the fields — and the picture's own seal never opens
 * (design/readme.md §13).
 */
@Serializable
data class AvatarFlow(val uri: String, val fromEdit: Boolean)

/**
 * Invites (Invites.md). [from] names the door it was opened from, which the
 * back arrow reads (`profile`, `notifications`, `kept-picks` — Invites.md:151).
 * A link names none, and the arrow reads a plain `Back` (Invites.md:153), so
 * every other in-app door passes its own.
 */
@Serializable
data class Invites(val from: String? = null)

/** Invites opened from the reader's own profile: its back reads `Back to your profile` (Invites.md:151). */
internal const val INVITES_FROM_PROFILE = "profile"

/** Invites opened from the kept picks' review or seal: its back reads `Back to Kept picks` (Invites.md:151). */
internal const val INVITES_FROM_KEPT_PICKS = "kept-picks"

/**
 * The kept picks' review and its seal (KeptPicksReview, KeptPicksSeal): a task
 * flow over whatever opened it — a kept pick's face, the restore, the Key
 * backup group's row — to which every way out returns.
 */
@Serializable
data object KeptPicks

/**
 * The `Didn't sign` page (`DidntSign`): opened by the feed head's door card
 * (Feed.md:9), a task page over the feed that its back arrow closes onto
 * where it was opened from (DidntSign.md:65).
 */
@Serializable
data object DidntSign

/**
 * The ask link's landing (`VouchAsk`; auth.md "Link URLs": `/vouch/<link-id>`).
 * A root-level destination, like the mailed links' landings: it is reached
 * from outside, with nothing of its own beneath it.
 */
@Serializable
data class VouchAsk(val askLinkId: String)

@Serializable
data object Settings

/**
 * The intro's five cards, full-screen and barless (OnboardingSteps.md). It
 * opens over the feed it was first entered from, or over Settings when its
 * `Watch the intro again` row re-opens it; either way it leaves by popping
 * back to what it opened over.
 */
@Serializable
data class Intro(val fromSettings: Boolean = false)

@Serializable
data object KeyExport

/** The release chronicle behind Settings' `What's new` row (WhatsNew.md). */
@Serializable
data object WhatsNew

/**
 * Report a problem (ReportProblem.md): one page whether Settings' row or a
 * seal's bug notice opened it, so the route carries nothing about the opener.
 */
@Serializable
data object ReportProblem

/** The interim recovery-code route (DRIFT: the SettingsBackup* boards are the backup-replacement packet's). */
@Serializable
data object SettingsBackup

@Serializable
data object ChangePassword

@Serializable
data object ChangeHandle

/**
 * The email change's request. [applicant] is the unverified applicant's
 * carve-out (`ApplicantEmail`), opened from Settings by G1/G2.
 */
@Serializable
data class ChangeEmail(val applicant: Boolean = false)

@Serializable
data object ChangeEmailConfirm

/** The new address's link — the App Link on `/email-change?token=`. */
@Serializable
data class ChangeEmailLinked(val token: String)

/** About CoGra; [plainBack] when the join form's "?" opened it (About.md:21). */
@Serializable
data class About(val plainBack: Boolean = false)

/** The Terms, opened from [door]: its arrow's words, and where an acceptance returns (TermsAccept.md). */
@Serializable
data class Terms(val door: LegalDoor)

/** The Privacy Policy, opened from [door] (Privacy.md). */
@Serializable
data class PrivacyPolicy(val door: LegalDoor)

/** The Imprint, opened from [door] (Imprint.md). */
@Serializable
data class Imprint(val door: LegalDoor)

/** The deletion's request screen (`DeleteAccount`), opened from the Settings row. */
@Serializable
data object DeleteAccount

/**
 * Where the request lands (`DeleteAccountMail`). [includeContent] is the
 * request screen's recorded choice, which Resend carries again.
 */
@Serializable
data class DeleteAccountMail(val includeContent: Boolean)

/** The grace page (`DeleteAccountPending`), opened from the row while the deletion is confirmed. */
@Serializable
data object DeleteAccountPending

/** The mailed link's landing — the App Link on `/delete-account?token=`. */
@Serializable
data class DeleteAccountConfirmed(val token: String)

/**
 * Chats — coming soon (backlog item 68, ruled 2026-09-14). Reachable from
 * every root band's chats affordance and a profile's Message; [from] names
 * which, for the back arrow's noun (ChatsComingSoon.md:15-17).
 */
@Serializable
data class ChatsComingSoon(val from: String = CHATS_FROM_FEED)

/**
 * The vouch-back's ceremony (`VouchedIn`; VouchedIn.md). It carries the
 * voucher it names — handle, name, face — from the surface the signing was
 * taken on, so it needs no read of its own.
 */
@Serializable
data class VouchedIn(val handle: String, val name: String, val avatarUrl: String? = null)

/**
 * The verification mail's landing — the App Link on `/verify?token=`:
 * `VerifiedApp`, or `VerifyExpired` in its place for a dead link. A bare
 * `/verify` carries no token and reads as a dead link, as on the web.
 */
@Serializable
data class VerifyEmail(val token: String? = null)

// THE CLAIMED LINK PATHS (auth.md "Link URLs"), each claimed by the manifest's
// App Links filter. The mailed links and the invite and ask links land on the
// funnel's `navDeepLink` patterns; the four shared kinds open their read
// screens through `ReadLink.kt`.

/** The invite link's path: `/join/<link-id>`, and the bare `/join`. */
internal const val JOIN_PATH = "/join"

/** The new address's link path. */
internal const val EMAIL_CHANGE_PATH = "/email-change"

/** The account deletion's link path. */
internal const val DELETE_ACCOUNT_PATH = "/delete-account"

/** The ask link's path. */
internal const val VOUCH_PATH = "/vouch"

/** The password reset's link path. */
internal const val RESET_PATH = "/reset"

/** The verification link's path: `/verify?token=`. */
internal const val VERIFY_PATH = "/verify"

/** What `ManageSpaceActivity` relays the system storage screen's "Manage space" as. */
const val ACTION_MANAGE_SPACE = "com.cogra.app.action.MANAGE_SPACE"
