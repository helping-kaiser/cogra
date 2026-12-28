// The read surfaces: the tab roots and the read drill-ins, the screens the
// bottom bar frames (design.md §6), plus the ceremony that opens over the
// feed root.

package com.cogra.app.navigation

import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.platform.LocalContext
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavController
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import androidx.navigation.toRoute
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.StanceAxes
import com.cogra.core.designsystem.StanceZeroWords
import com.cogra.domain.notifications.NotificationTarget
import com.cogra.domain.score.TraceOrigin
import com.cogra.domain.stance.OpinionDirection
import com.cogra.domain.stance.StanceTarget
import com.cogra.feature.content.CHATS_FROM_FEED
import com.cogra.feature.content.CHATS_FROM_MESSAGE
import com.cogra.feature.content.CHATS_FROM_OWN_PROFILE
import com.cogra.feature.content.CardDoors
import com.cogra.feature.content.CardListHost
import com.cogra.feature.content.ChatsComingSoonRoute
import com.cogra.feature.content.FeedKindDoors
import com.cogra.feature.content.FeedRoute
import com.cogra.feature.content.HistoryDoors
import com.cogra.feature.content.HistoryRoute
import com.cogra.feature.content.HostedCardRoutes
import com.cogra.feature.content.HostedPlacement
import com.cogra.feature.content.POST_FROM_COMMENTS
import com.cogra.feature.content.POST_FROM_HISTORY
import com.cogra.feature.content.POST_FROM_NOTIFICATIONS
import com.cogra.feature.content.POST_FROM_OWN_PROFILE
import com.cogra.feature.content.POST_FROM_POST
import com.cogra.feature.content.POST_FROM_SAVED
import com.cogra.feature.content.PostDetailRoute
import com.cogra.feature.content.PostDetailViewModel
import com.cogra.feature.content.SavedRoute
import com.cogra.feature.content.StreamOrigin
import com.cogra.feature.content.postFromProfile
import com.cogra.feature.content.postFromTag
import com.cogra.feature.home.ApplicationSurface
import com.cogra.feature.home.NewerVersionAnnouncement
import com.cogra.feature.home.VouchedInScreen
import com.cogra.feature.notifications.NotificationsRoute
import com.cogra.feature.notifications.RootBellViewModel
import com.cogra.feature.onboarding.intro.IntroGate
import com.cogra.feature.onboarding.intro.IntroGateViewModel
import com.cogra.feature.profile.COMMENTS_ORIGIN
import com.cogra.feature.profile.FEED_ORIGIN
import com.cogra.feature.profile.HISTORY_ORIGIN
import com.cogra.feature.profile.NOTIFICATIONS_ORIGIN
import com.cogra.feature.profile.OPINIONS_ORIGIN
import com.cogra.feature.profile.POST_ORIGIN
import com.cogra.feature.profile.ProfileCards
import com.cogra.feature.profile.ProfileCardsHost
import com.cogra.feature.profile.ProfileRoute
import com.cogra.feature.profile.ProfileStancesRoute
import com.cogra.feature.profile.SAVED_ORIGIN
import com.cogra.feature.profile.topicOrigin
import com.cogra.feature.stance.StanceControlRoute
import com.cogra.feature.topics.TOPIC_FROM_COMMENTS
import com.cogra.feature.topics.TOPIC_FROM_FEED
import com.cogra.feature.topics.TOPIC_FROM_HISTORY
import com.cogra.feature.topics.TOPIC_FROM_OWN_PROFILE
import com.cogra.feature.topics.TOPIC_FROM_POST
import com.cogra.feature.topics.TOPIC_FROM_PROFILE
import com.cogra.feature.topics.TOPIC_FROM_SAVED
import com.cogra.feature.topics.TopicCards
import com.cogra.feature.topics.TopicCardsHost
import com.cogra.feature.topics.TopicRoute
import com.cogra.feature.topics.topicFromTopic

/** The Feed tab's root. */
internal fun NavGraphBuilder.feedRoot(shell: ShellScope) {
    // EVERY RANKED CARD'S SCORE IS A DOOR TO ITS TRACE over the root it stands on.
    composable<Feed> { entry ->
        shell.ScoresOpenOver(TraceOrigin.Feed) { shell.FeedDestination(entry) }
        shell.IntroOverFeed(entry)
    }
}

/** The vouch-back's ceremony (`VouchedIn`), which opens over the feed root alone. */
internal fun NavGraphBuilder.vouchedIn(shell: ShellScope) = with(shell) {
    composable<VouchedIn> { entry ->
        val route = entry.toRoute<VouchedIn>()
        VouchedInScreen(
            handle = route.handle,
            name = route.name,
            avatarUrl = route.avatarUrl,
            // The member's own feed — the root already under this
            // entry, so it comes back where the reader left it.
            onGoToFeed = {
                if (!navController.popBackStack(Feed, inclusive = false)) {
                    navController.navigate(Feed) { launchSingleTop = true }
                }
            },
        )
    }
}

/** The read drill-ins: what a tab's stack holds above its root. */
internal fun NavGraphBuilder.readDrillIns(shell: ShellScope) {
    composable<PostDetail> { entry ->
        val origin = TraceOrigin.Post(entry.toRoute<PostDetail>().postId)
        shell.ScoresOpenOver(origin) { shell.PostDetailDestination(entry) }
    }
    // A TAGGED CARD'S SCORE IS A DOOR TO ITS TRACE over the tag's page
    // (TagPage.md:31-33), the arrow naming the tag.
    composable<Topic> { entry ->
        shell.ScoresOpenOver(TraceOrigin.Tag(entry.toRoute<Topic>().name)) { shell.TopicDestination(entry) }
    }
    // A PROFILE'S CARDS WEAR THEIR SCORES TOO (ProfilePosts.md:39-41): each
    // opens its trace over the profile, the arrow naming it.
    composable<Profile> { entry ->
        val handle = entry.toRoute<Profile>().handle
        val origin = if (handle == null) TraceOrigin.OwnProfile else TraceOrigin.Profile(handle)
        shell.ScoresOpenOver(origin) { shell.ProfileDestination(entry) }
    }
    // THE OPINIONS PAGE (ProfileStances.md): opened from a profile's figures,
    // in that profile's stack — the bar keeps lit the root the stack began
    // in, never Feed by default (:55, :57) — and a row's person opens over it
    // with a back arrow reading `Back to the opinions` (:47).
    composable<ProfileStances> { entry ->
        val route = entry.toRoute<ProfileStances>()
        ProfileStancesRoute(
            handle = route.handle,
            // The page opens on the direction of the figure that opened it (ProfileStances.md:11).
            opening = if (route.given) OpinionDirection.BY else OpinionDirection.ON,
            onBack = { shell.navController.navigateUp() },
            onOpenPerson = { handle -> shell.navController.navigate(Profile(handle, from = OPINIONS_ORIGIN)) },
        )
    }
    // NOTIFICATIONS (Notifications.md): reached from the bell on a root
    // band; every row opens its thing with a back arrow reading `Back to
    // Notifications`, and the list's own arrow pops to the bell's root.
    composable<Notifications> { entry -> shell.NotificationsDestination(entry) }
    // SAVED (Saved.md): reached from the own profile's ⋮, a feed of
    // every kept thing as its kind's own card; every door opens its
    // thing with a back arrow reading `Back to Saved`. A post card's
    // comment count raises the thread over Saved, as over the feed, so
    // the thread's return is read here the same way.
    composable<Saved> { entry -> shell.ScoresOpenOver(TraceOrigin.Saved) { shell.SavedDestination(entry) } }
    // HISTORY (History.md): reached from the own profile's ⋮, Saved's sibling,
    // a feed of every seen thing as its kind's own card; every door opens
    // its thing with a back arrow reading `Back to History`.
    composable<History> { entry -> shell.ScoresOpenOver(TraceOrigin.History) { shell.HistoryDestination(entry) } }
    // THE SCORE'S TRACE (FeedEntry and below): opened from any card's score,
    // over the root that card stands on.
    scoreTrace(shell)
    // THE STREAM (Reel.md): a stream clip's tap on a card of the feed, Saved,
    // History, a profile's posts or a tag's page, standing above that list in
    // its tab's stack, so Back closes it onto the list as left
    // (`StreamDestination.kt`).
    composable<Reel> { entry -> shell.ReelDestination(entry) }
    composable<ChatsComingSoon> { entry ->
        ChatsComingSoonRoute(
            from = entry.toRoute<ChatsComingSoon>().from,
            onBack = { shell.navController.navigateUp() },
        )
    }
}

@Composable
private fun ShellScope.IntroOverFeed(entry: NavBackStackEntry) {
    // THE INTRO OPENS OVER THIS FEED on the account's first entry, from
    // applicant on, while its seen flag is unset (OnboardingSteps.md:3).
    if (signedIn == true) {
        IntroGate(viewModel = hiltViewModel<IntroGateViewModel>(entry), onOpen = { navController.navigate(Intro()) })
    }
}

@Suppress("LongMethod") // the destination is the feed route's wiring, one line per forwarded slot (as FeedRoute)
@Composable
private fun ShellScope.FeedDestination(entry: NavBackStackEntry) {
    val (signedResult, consumeSigned) = entry.navResult(contentSignedKey)
    val (actorRestored, consumeRestored) = entry.navResult(actorRestoredKey)
    // THE COMMENTS SHEET IS RAISED HERE TOO, so the feed reads
    // the thread's return exactly as the detail does: the
    // return belongs to the sheet, not to the surface under it.
    val thread = entry.threadReturn(navController)
    val accountId by authState.accountId.collectAsStateWithLifecycle()
    // THE BELL LIGHTS ON THIS ROOT'S FRESH LOAD (FeedUnread.md:5):
    // once per entry, and again on the reader's pull.
    val rootBell: RootBellViewModel? = if (signedIn == true) hiltViewModel(entry) else null
    FeedRoute(
        signedIn = signedIn,
        reselectSignal = reselects(TopLevelTab.FEED),
        // A guest's Report asks them to join instead of raising
        // the confirm (ReportConfirm.md:21).
        onRequireAccount = { requireJoin() }.takeIf { signedIn == false },
        onReply = { target -> navController.openReplyWizard(target) },
        onEditComment = { commentId, parentTitle -> navController.navigate(EditComment(commentId, parentTitle)) },
        onSignInOrJoin = { navController.navigate(Login) },
        commentsReturn = thread.value,
        onCommentsReturnConsumed = thread.onConsumed,
        onCommentsDepart = thread.onDepart,
        onOpenDraft = { openComposer(ComposePost()) },
        applicant = applicant,
        onOpenPost = { id -> navController.navigate(PostDetail(id)) },
        // The profile names its way back by the door it came through.
        onOpenActor = { handle -> navController.navigate(Profile(handle, from = FEED_ORIGIN)) },
        onOpenCommentActor = navController.commentActorDoor(),
        onOpenCommentTopic = navController.commentTopicDoor(),
        onOpenCommentPost = navController.commentPostDoor(),
        kindDoors = feedKindDoors(),
        onOpenDidntSign = { navController.navigate(DidntSign) },
        onOpenTopic = { name -> navController.navigate(Topic(name, from = TOPIC_FROM_FEED)) },
        // The card's ⋮ reaches the same two destinations the
        // detail's menu does: a feed card's rows are the post's
        // rows, so they cannot lead somewhere else.
        viewerId = accountId,
        onEditPost = { id -> navController.navigate(ComposePost(id)) },
        onCitePost = { id -> openComposer(ComposePost(referenceTargetId = id)) },
        // The chats affordance the band carries (jakob
        // 2026-09-01). A signed-out tap opens the guest gate,
        // which is the edge the canvas draws (`graph.json`
        // "FeedBare" → `GuestGate`); a signed-in tap reaches
        // the coming-soon destination (`graph.json` "Feed" →
        // `ChatsComingSoon`, backlog item 68). Nothing is
        // drawn while the auth state is still unknown — the
        // two readings differ, and guessing puts the wrong
        // action on the tap for a frame.
        onChats = when (signedIn) {
            false -> {
                { requireJoin() }
            }
            true -> {
                { navController.navigate(ChatsComingSoon(CHATS_FROM_FEED)) }
            }
            null -> null
        },
        bell = bellFor("feed"),
        refreshSignal = signedResult,
        onRefreshSignalConsumed = consumeSigned,
        keyBanner = keyBanner(DataNode("feed") / "keyCard"),
        borrowedViewBand = borrowedViewBand,
        deletionBand = deletionBand(DataNode("feed") / "deletionBand"),
        banners = { statusBanners(actorRestored, consumeRestored, ApplicationSurface.FEED) },
        vouchCard = vouchCard,
        onPulled = {
            onFeedPulled()
            rootBell?.pulled()
        },
    )
    // A newer version, said once per release on a cold open's
    // feed — to members, applicants and guests alike
    // (FeedNewerVersion.md).
    val context = LocalContext.current
    NewerVersionAnnouncement(onUpdateNow = { openStoreListing(context) })
}

/**
 * The doors the feed's other kinds open (FeedKinds.md): a comment card lands
 * on its comment in the post's thread, the comment glyph with the composer
 * aimed at it; `Tag a new post with it` opens the composer with the tag
 * staged. (The filter sheet's `All your tags` left with `One tag`, round 88:
 * Explore is the one way into Your tags.)
 */
private fun ShellScope.feedKindDoors() = FeedKindDoors(
    onOpenComment = { postId, commentId, aimReply ->
        navController.navigate(PostDetail(postId, commentId = commentId, aimReply = aimReply))
    },
    onComposeWithTag = { name -> openComposer(ComposePost(tag = name)) },
    // A stream clip's tap opens the stream on it (Reel.md:3).
    onOpenStream = navController.openStream(StreamOrigin.Feed),
    onOpenHeadRow = navController.headRowDoor(null),
)

@Composable
private fun ShellScope.PostDetailDestination(entry: NavBackStackEntry) {
    val (signedResult, consumeSigned) = entry.navResult(contentSignedKey)
    val thread = entry.threadReturn(navController)
    val accountId by authState.accountId.collectAsStateWithLifecycle()
    val detailRoute = entry.toRoute<PostDetail>()
    val page = hiltViewModel<PostDetailViewModel>(entry)
    if (handsOnToTheStream(entry, detailRoute, page)) return
    PostDetailRoute(
        viewModel = page,
        postId = detailRoute.postId,
        from = detailRoute.from,
        landOn = detailRoute.commentId,
        threadUp = detailRoute.threadUp,
        aimReply = detailRoute.aimReply,
        published = detailRoute.published,
        edited = detailRoute.edited,
        viewerId = accountId,
        signedIn = signedIn,
        onRequireAccount = { requireJoin() }.takeIf { signedIn == false },
        onEdit = { id -> navController.navigate(ComposePost(id)) },
        // `ReplyEntry` 5 and 7 — the composer, pinned to
        // whatever the thread said it answers.
        onReply = { target -> navController.openReplyWizard(target) },
        // `ReplyMedia` 6 — `CommentEdit`, on an own comment.
        onEditComment = { commentId, parentTitle ->
            navController.navigate(EditComment(commentId, parentTitle))
        },
        onOpenActor = { handle -> navController.navigate(Profile(handle, from = POST_ORIGIN)) },
        onOpenCommentActor = navController.commentActorDoor(),
        onOpenCommentTopic = navController.commentTopicDoor(),
        onOpenCommentPost = navController.commentPostDoor(),
        // A post cited from the tags-and-references sheet; a cited
        // comment lands on the post carrying it, which has no
        // permalink of its own. Its arrow names the post (Reel.md:247).
        onOpenPost = { id -> navController.navigate(PostDetail(id, from = POST_FROM_POST)) },
        onOpenTopic = { name -> navController.navigate(Topic(name, from = TOPIC_FROM_POST)) },
        onReference = { id ->
            openComposer(ComposePost(referenceTargetId = id))
        },
        onSignInOrJoin = { navController.navigate(Login) },
        onBack = { navController.navigateUp() },
        refreshSignal = signedResult,
        onRefreshSignalConsumed = consumeSigned,
        commentsReturn = thread.value,
        onCommentsReturnConsumed = thread.onConsumed,
        onCommentsDepart = thread.onDepart,
        deletionBand = deletionBand(node = null),
    )
}

@Composable
private fun ShellScope.TopicDestination(entry: NavBackStackEntry) {
    val route = entry.toRoute<Topic>()
    val topic = route.name
    TopicRoute(
        name = topic,
        from = route.from,
        onBack = { navController.navigateUp() },
        cardsHost = topicCardsHost(entry, topic),
        // A guest's Save or Hide on a card's menu asks to join (TagPageMenu.md).
        onRequireAccount = { requireJoin() }.takeIf { signedIn == false },
        // The page's one action, wired here because what a
        // signed-out tap does is the shell's to say — the
        // same guest gate the bar's slots raise. Nothing is
        // drawn while the auth state is unknown: the two
        // readings differ, and guessing puts the wrong
        // action on the tap for a frame.
        stanceControl = signedIn?.let { signed ->
            { node ->
                StanceControlRoute(
                    target = StanceTarget.Topic(topic),
                    testTagPrefix = "topic_affinity",
                    // Registered (round 48/60): the wide anchor, its open pad
                    // `.pad` (TagPage, TagPageHeldPad).
                    node = node,
                    padNode = node / "pad",
                    axes = StanceAxes.Affinity,
                    // Disconnected, never severed (jakob's I2
                    // ruling, copy-voice.md "the topic
                    // disconnects") — the same split
                    // `StanceAxes.Affinity` already makes for
                    // the two signed slots.
                    zeroWords = StanceZeroWords.Disconnected,
                    // It NAMES WHAT IT STANCES, hash and all:
                    // this page carries more than one stance
                    // control and the accessible name is what
                    // says which is which (`TagPage`).
                    targetLabel = "#$topic",
                    wide = true,
                    onRequireAccount = { requireJoin() }.takeIf { !signed },
                )
            }
        },
        deletionBand = deletionBand(node = null),
    )
}

/**
 * THE TAG PAGE DRAWS THE FEED'S OWN CARDS (TagPage.md:15), hosted here for
 * the profile's reason — the topic page never depends on the feed's module —
 * and wired as the profile's are: every door lands in this tag's stack, a
 * person and another tag naming this tag on the way back (ProfilePosts.md:67,
 * TagPage.md:41), and a post card's count raises the thread over the page, its
 * departure and return read as the feed reads them.
 */
@Composable
private fun ShellScope.topicCardsHost(entry: NavBackStackEntry, topic: String): TopicCardsHost {
    val thread = entry.threadReturn(navController)
    val accountId by authState.accountId.collectAsStateWithLifecycle()
    val doors = CardDoors(
        // A post or a comment opened from this tag's cards names the tag on the
        // way back (`Back to #name`, PostDetail.md:75), the page and the stream alike.
        onOpenPost = { id -> navController.navigate(PostDetail(id, from = postFromTag(topic))) },
        onOpenComment = { postId, commentId, aimReply ->
            navController.navigate(
                PostDetail(postId, from = postFromTag(topic), commentId = commentId, aimReply = aimReply),
            )
        },
        onOpenActor = { handle -> navController.navigate(Profile(handle, from = topicOrigin(topic))) },
        onOpenTopic = { name -> navController.navigate(Topic(name, from = topicFromTopic(topic))) },
        // A stream clip opens the stream over this tag's page, its clips the tag's own (TagPage.md:71).
        onOpenStream = navController.openStream(StreamOrigin.Tag(topic)),
        onOpenHeadRow = navController.headRowDoor(postFromTag(topic)),
        onOpenCommentActor = navController.commentActorDoor(),
        onOpenCommentTopic = navController.commentTopicDoor(),
        onOpenCommentPost = navController.commentPostDoor(),
    )
    val routes = HostedCardRoutes(
        viewerId = accountId,
        signedIn = signedIn,
        onEditPost = { id -> navController.navigate(ComposePost(id)) },
        onCitePost = { id -> openComposer(ComposePost(referenceTargetId = id)) },
        onReply = { target -> navController.openReplyWizard(target) },
        onEditComment = { commentId, parentTitle -> navController.navigate(EditComment(commentId, parentTitle)) },
        onSignInOrJoin = { navController.navigate(Login) },
        onRequireAccount = { requireJoin() }.takeIf { signedIn == false },
        commentsReturn = thread.value,
        onCommentsReturnConsumed = thread.onConsumed,
        onCommentsDepart = thread.onDepart,
    )
    return { notify, content ->
        CardListHost(
            doors = doors,
            routes = routes,
            tag = "tagPage",
            notify = notify,
            placement = HostedPlacement.TagPage,
            // This tag's own chips and rows are already open (jakob 2026-11-23).
            tagHere = topic,
        ) { hosted ->
            content(
                TopicCards(
                    post = hosted.post,
                    // A tagged comment offers no Reply and no replies line
                    // (TagPage.md:17): the placement draws neither, so the
                    // replies node is the card's own and no lock is handed.
                    comment = { listed, node -> hosted.comment(listed, node, node, null) },
                    covered = hosted.covered,
                ),
            )
        }
    }
}

@Composable
private fun ShellScope.ProfileDestination(entry: NavBackStackEntry) {
    val route = entry.toRoute<Profile>()
    val (handleChanged, consumeHandleChanged) = entry.navResult(handleChangedKey)
    val (profileSaved, consumeProfileSaved) = entry.navResult(profileSavedKey)
    val (actorRestored, consumeRestored) = entry.navResult(actorRestoredKey)
    // The own profile is a ROOT: its fresh load reads the bell
    // (Profile.md:41; FeedUnread.md:5). Another actor's is a drill-in.
    val ownRoot = route.handle == null && signedIn == true
    if (ownRoot) hiltViewModel<RootBellViewModel>(entry)
    val tabRoot = TopLevelTab.PROFILE.isRoot(entry)
    if (tabRoot) AnotherTabsRootBack()
    // A POST OR THREAD OPENED FROM HERE NAMES THE PROFILE ON THE WAY BACK
    // (ProfilePosts.md:47-49; Profile.md: `Back to your profile`).
    val postFrom = route.handle?.let(::postFromProfile) ?: POST_FROM_OWN_PROFILE
    val cardsHost = profileCardsHost(entry, postFrom)
    val everything = StreamOrigin.Everything(own = postFrom == POST_FROM_OWN_PROFILE).token
    ProfileRoute(
        handle = route.handle,
        // The reader's own profile opened by handle, from any door, hands
        // over to the Profile tab's root (Profile.md:27; Reel.md:237).
        likelyOwn = route.handle != null && route.handle == ownHandle,
        onOwnProfile = { navController.handOverToOwnProfile(entry) }.takeIf { route.handle != null },
        // The bar's Profile slot re-tapped over this root (Profile.md:61-63).
        reselectSignal = if (tabRoot) reselects(TopLevelTab.PROFILE) else 0,
        bell = if (ownRoot) bellFor("profile") else null,
        handleChangedResult = handleChanged,
        onHandleChangedResultConsumed = consumeHandleChanged,
        profileSavedResult = profileSaved,
        onProfileSavedResultConsumed = consumeProfileSaved,
        onEdit = { navController.navigate(ProfileEdit) },
        onOpenSettings = { navController.navigate(Settings) },
        onOpenInvites = { navController.navigate(Invites(from = INVITES_FROM_PROFILE)) },
        // THE EVERYTHING TAB IS A LIST THE STREAM WALKS (Reel.md:7, :19; lanes F
        // and G): a card's clip at least as tall as it is wide opens the tab's
        // stream, a card that opens a comment with the thread up on it.
        onOpenPost = { id -> navController.navigate(PostDetail(id, from = postFrom, listStream = everything)) },
        // A chronicle card for a tag or a citation of a comment lands on the
        // comment in its thread (Profile.md:85, ProfileOther.md:93).
        onOpenComment = { postId, commentId ->
            navController.navigate(PostDetail(postId, from = postFrom, commentId = commentId, listStream = everything))
        },
        // The own-profile tab has no back arrow; another
        // actor's profile is a drill-in.
        onBack = if (route.handle == null) null else ({ navController.navigateUp() }),
        // Only the reader's own profile carries the shell
        // banners: another actor's is a drill-in.
        keyBanner = { if (route.handle == null) keyBanner(null)() },
        deletionBand = deletionBand(node = null),
        banners = {
            if (route.handle == null) statusBanners(actorRestored, consumeRestored, ApplicationSurface.PROFILE)
        },
        // A signing on the member who vouched the reader in opens
        // the ceremony, by Set or by the hold (ProfileOther.md:37).
        onVouchedBack = { profile ->
            openCeremony(profile.handle, profile.displayName.value, profile.avatar?.url)
        },
        // The own ⋮'s Saved row (ProfileOwnMenu.md).
        onOpenSaved = { navController.navigate(Saved) },
        // The own ⋮'s History row (ProfileOwnMenu.md).
        onOpenHistory = { navController.navigate(History) },
        onRequireAccount = { requireJoin() }.takeIf { signedIn == false },
        from = route.from,
        // The band's chats on the own root (Profile.md:39), and Message on
        // another's: the chats coming-soon; a guest meets the gate
        // (ProfileOther.md:51-53).
        onChats = { navController.navigate(ChatsComingSoon(CHATS_FROM_OWN_PROFILE)) }.takeIf { ownRoot },
        onMessage = { navController.navigate(ChatsComingSoon(CHATS_FROM_MESSAGE)) },
        // The two opinion figures' doors: the opinions page, in this profile's
        // stack, on the direction of the figure tapped (Profile.md:67, :69).
        onOpenOpinions = { direction ->
            navController.navigate(ProfileStances(route.handle, given = direction == OpinionDirection.BY))
        },
        cardsHost = cardsHost,
        // The ⋮'s Mention: the wizard, the person staged (ProfileMenu.md:17).
        onMention = { id -> openComposer(ComposePost(referenceTargetId = id)) },
    )
}

/**
 * THE PROFILE'S CARD TABS DRAW THE FEED'S OWN CARDS (ProfilePosts.md:3,
 * ProfileComments.md:3), hosted here so the profile never depends on the feed's
 * module: every door lands in this profile's stack, each post and thread naming
 * the profile on its way back ([postFrom]), and a post card's count raises the
 * thread over the profile, its return read as the feed reads it.
 */
@Composable
private fun ShellScope.profileCardsHost(entry: NavBackStackEntry, postFrom: String): ProfileCardsHost {
    val thread = entry.threadReturn(navController)
    val accountId by authState.accountId.collectAsStateWithLifecycle()
    // A card's tag names the profile on the way back, the reader's own or another's (TagPage.md:49).
    val topicFrom = if (postFrom == POST_FROM_OWN_PROFILE) TOPIC_FROM_OWN_PROFILE else TOPIC_FROM_PROFILE
    val doors = CardDoors(
        onOpenPost = { id -> navController.navigate(PostDetail(id, from = postFrom)) },
        onOpenComment = { postId, commentId, aimReply ->
            navController.navigate(PostDetail(postId, from = postFrom, commentId = commentId, aimReply = aimReply))
        },
        onOpenActor = { handle -> navController.navigate(Profile(handle)) },
        onOpenTopic = { name -> navController.navigate(Topic(name, from = topicFrom)) },
        onOpenStream = navController.openStream(StreamOrigin.Profile(own = postFrom == POST_FROM_OWN_PROFILE)),
        onOpenHeadRow = navController.headRowDoor(postFrom),
        onOpenCommentActor = navController.commentActorDoor(),
        onOpenCommentTopic = navController.commentTopicDoor(),
        onOpenCommentPost = navController.commentPostDoor(),
    )
    val routes = HostedCardRoutes(
        viewerId = accountId,
        signedIn = signedIn,
        onEditPost = { id -> navController.navigate(ComposePost(id)) },
        onCitePost = { id -> openComposer(ComposePost(referenceTargetId = id)) },
        onReply = { target -> navController.openReplyWizard(target) },
        onEditComment = { commentId, parentTitle -> navController.navigate(EditComment(commentId, parentTitle)) },
        onSignInOrJoin = { navController.navigate(Login) },
        onRequireAccount = { requireJoin() }.takeIf { signedIn == false },
        commentsReturn = thread.value,
        onCommentsReturnConsumed = thread.onConsumed,
        onCommentsDepart = thread.onDepart,
    )
    return { notify, content ->
        CardListHost(doors = doors, routes = routes, tag = "profile", notify = notify) { hosted ->
            content(ProfileCards(post = hosted.post, comment = hosted.comment, covered = hosted.covered))
        }
    }
}

/**
 * SYSTEM BACK ON ANOTHER TAB'S ROOT LANDS ON FEED'S ROOT (roadmap.md "The
 * MVP milestone", ruled 2026-09-10): the tab closes, and the feed shows its
 * root rather than the drill-in it was left at — which is also spent, so a
 * later tap on the Feed slot cannot bring it back ([landOnFeedRoot]).
 *
 * Save where a link opened the root over a screen of no tab — sign-in, the
 * funnel, a mail landing (the reader's own profile link, `ReadLink.kt`):
 * back returns to that screen as it was left (the layer law, design/readme.md
 * §4, *Navigation*).
 */
@Composable
private fun ShellScope.AnotherTabsRootBack() {
    BackHandler {
        val beneath = navController.previousBackStackEntry
        if (beneath != null && beneath.destination.tab() == null) {
            navController.popBackStack()
        } else {
            navController.landOnFeedRoot(keepLeaving = false)
        }
    }
}

@Composable
private fun ShellScope.NotificationsDestination(entry: NavBackStackEntry) {
    val route = entry.toRoute<Notifications>()
    NotificationsRoute(
        from = route.from,
        onBack = { navController.navigateUp() },
        onOpen = { target ->
            when (target) {
                is NotificationTarget.Post -> navController.navigate(
                    PostDetail(target.postId, from = POST_FROM_NOTIFICATIONS),
                )
                is NotificationTarget.Comment -> navController.navigate(
                    PostDetail(target.postId, from = POST_FROM_NOTIFICATIONS, commentId = target.commentId),
                )
                is NotificationTarget.Person -> navController.navigate(
                    Profile(target.handle, from = NOTIFICATIONS_ORIGIN),
                )
                NotificationTarget.Invites -> navController.navigate(Invites(from = NOTIFICATIONS_ORIGIN))
                NotificationTarget.OwnFeed -> navController.landOnFeedRoot(keepLeaving = true)
            }
        },
    )
}

@Composable
private fun ShellScope.SavedDestination(entry: NavBackStackEntry) {
    val thread = entry.threadReturn(navController)
    val accountId by authState.accountId.collectAsStateWithLifecycle()
    SavedRoute(
        onBack = { navController.navigateUp() },
        doors = CardDoors(
            onOpenPost = { id -> navController.navigate(PostDetail(id, from = POST_FROM_SAVED)) },
            onOpenComment = { postId, commentId, aimReply ->
                navController.navigate(
                    PostDetail(postId, from = POST_FROM_SAVED, commentId = commentId, aimReply = aimReply),
                )
            },
            onOpenActor = { handle -> navController.navigate(Profile(handle, from = SAVED_ORIGIN)) },
            onOpenTopic = { name -> navController.navigate(Topic(name, from = TOPIC_FROM_SAVED)) },
            onOpenStream = navController.openStream(StreamOrigin.Saved),
            onOpenHeadRow = navController.headRowDoor(POST_FROM_SAVED),
            onOpenCommentActor = navController.commentActorDoor(),
            onOpenCommentTopic = navController.commentTopicDoor(),
            onOpenCommentPost = navController.commentPostDoor(),
        ),
        viewerId = accountId,
        signedIn = signedIn,
        onEditPost = { id -> navController.navigate(ComposePost(id)) },
        onCitePost = { id -> openComposer(ComposePost(referenceTargetId = id)) },
        onReply = { target -> navController.openReplyWizard(target) },
        onEditComment = { commentId, parentTitle ->
            navController.navigate(EditComment(commentId, parentTitle))
        },
        onSignInOrJoin = { navController.navigate(Login) },
        commentsReturn = thread.value,
        onCommentsReturnConsumed = thread.onConsumed,
        onCommentsDepart = thread.onDepart,
    )
}

@Composable
private fun ShellScope.HistoryDestination(entry: NavBackStackEntry) {
    val thread = entry.threadReturn(navController)
    val accountId by authState.accountId.collectAsStateWithLifecycle()
    HistoryRoute(
        onBack = { navController.navigateUp() },
        doors = HistoryDoors(
            cards = CardDoors(
                onOpenPost = { id -> navController.navigate(PostDetail(id, from = POST_FROM_HISTORY)) },
                onOpenComment = { postId, commentId, aimReply ->
                    navController.navigate(
                        PostDetail(postId, from = POST_FROM_HISTORY, commentId = commentId, aimReply = aimReply),
                    )
                },
                onOpenActor = { handle -> navController.navigate(Profile(handle, from = HISTORY_ORIGIN)) },
                onOpenTopic = { name -> navController.navigate(Topic(name, from = TOPIC_FROM_HISTORY)) },
                onOpenStream = navController.openStream(StreamOrigin.History),
                onOpenHeadRow = navController.headRowDoor(POST_FROM_HISTORY),
                onOpenCommentActor = navController.commentActorDoor(),
                onOpenCommentTopic = navController.commentTopicDoor(),
                onOpenCommentPost = navController.commentPostDoor(),
            ),
            // `Tag a new post with it` (History.md:63): the composer at its
            // first stage, the tag riding staged.
            onComposeWithTag = { name -> openComposer(ComposePost(tag = name)) },
        ),
        viewerId = accountId,
        signedIn = signedIn,
        onEditPost = { id -> navController.navigate(ComposePost(id)) },
        onCitePost = { id -> openComposer(ComposePost(referenceTargetId = id)) },
        onReply = { target -> navController.openReplyWizard(target) },
        onEditComment = { commentId, parentTitle ->
            navController.navigate(EditComment(commentId, parentTitle))
        },
        onSignInOrJoin = { navController.navigate(Login) },
        commentsReturn = thread.value,
        onCommentsReturnConsumed = thread.onConsumed,
        onCommentsDepart = thread.onDepart,
    )
}

/**
 * THE THREAD'S DOORS OUT, on every surface that raises it — the feed, a post's
 * detail, Saved, History, a profile and a tag's page: a person or a tag opened
 * from inside the comments sheet names the sheet on the way back, `Back to the
 * comments` (ProfileOther.md:113, TagPage.md:91; seam 633 point 2), and the
 * back stack returns the host with its thread raised where it was left.
 */
internal fun NavController.commentActorDoor(): (String) -> Unit =
    { handle -> navigate(Profile(handle, from = COMMENTS_ORIGIN)) }

/** The post half of [commentActorDoor]: a post from a comment's references or Cited by sheet (PostDetail.md:75). */
internal fun NavController.commentPostDoor(): (String) -> Unit =
    { id -> navigate(PostDetail(id, from = POST_FROM_COMMENTS)) }

/** The tag half of [commentActorDoor]. */
internal fun NavController.commentTopicDoor(): (String) -> Unit =
    { name -> navigate(Topic(name, from = TOPIC_FROM_COMMENTS)) }

/**
 * A COMMENT'S HEAD ROW THAT NAMES A COMMENT (jakob 2026-12-16, point 15): the
 * post's page lands on that comment; a clip at least as tall as it is wide
 * opens the stream holding it with no thread up ([PostDetail.headRow]).
 */
internal fun NavController.headRowDoor(from: String?): (String, String) -> Unit =
    { postId, commentId -> navigate(PostDetail(postId, from = from, commentId = commentId, headRow = true)) }
