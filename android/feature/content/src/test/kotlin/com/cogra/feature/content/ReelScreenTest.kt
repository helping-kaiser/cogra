package com.cogra.feature.content

import android.content.Context
import android.content.Intent
import android.media.AudioDeviceInfo
import android.media.AudioManager
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.SemanticsPropertiesAndroid
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertHeightIsEqualTo
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.unit.dp
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.test.core.app.ApplicationProvider
import com.cogra.core.designsystem.v2.media.AutoplaySuppression
import com.cogra.core.designsystem.v2.media.LocalAutoplaySuppression
import com.cogra.core.designsystem.v2.media.VideoSound
import com.cogra.core.designsystem.v2.media.VideoStage
import com.cogra.domain.ActorRef
import com.cogra.domain.FieldStatus
import com.cogra.domain.MediaAssetView
import com.cogra.domain.PostView
import com.cogra.domain.score.Standing
import com.cogra.domain.score.TraceThingKind
import com.cogra.domain.testing.testModeratedField
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testTopicClaim
import com.google.common.truth.Truth.assertThat
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.AudioDeviceInfoBuilder

/**
 * THE STREAM (`behavior/Reel.md`), line by line for what slice 1 carries,
 * bound to the registered `reel.*` ids (`nodes.json`).
 */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h820dp")
class ReelScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private val calls = Calls()

    @After
    fun tearDown() {
        VideoStage.release()
        VideoSound.reset()
    }

    /** :111 — the stream opens on the tapped clip. */
    @Test
    fun theStreamOpensOnTheTappedClip() {
        render(start = "b")

        assertTitle("Clip b")
    }

    /** :113 — a swipe up brings the next clip in the list's order. */
    @Test
    fun aSwipeUpBringsTheNextClip() {
        render(start = "a")

        swipe(up = true)

        assertTitle("Clip b")
    }

    /** :115 — a swipe down brings the clip before, and the stream stays open. */
    @Test
    fun aSwipeDownBringsTheClipBefore() {
        render(start = "b")

        swipe(up = false)

        assertTitle("Clip a")
        assertThat(calls.back).isEqualTo(0)
    }

    /** :117 — on the first clip a swipe down keeps it, never closes, never wraps. */
    @Test
    fun theFirstClipHoldsUnderASwipeDown() {
        render(start = "a")

        swipe(up = false)

        assertTitle("Clip a")
        assertThat(calls.back).isEqualTo(0)
    }

    /** :129, :127 — on the last a swipe up keeps it, never wraps, and the last clip's line stands. */
    @Test
    fun theLastClipHoldsAndSaysItIsTheLast() {
        render(start = "c")
        firstFrame("c")
        notice().assertTextEquals("That's the last clip here.")

        swipe(up = true)

        assertTitle("Clip c")
    }

    /** Reel.md:149 (design round 89 reel fill, d0a3c5c6c) — a post's own view says nothing of a last clip. */
    @Test
    fun aPostsOwnViewSaysNothingOfALastClip() {
        var shown: StreamOrigin by mutableStateOf(StreamOrigin.Door(null))
        render(start = "c", origin = { shown })
        firstFrame("c")
        notice().assertDoesNotExist()

        compose.runOnIdle { shown = StreamOrigin.Saved }

        notice().assertTextEquals("That's the last clip here.")
    }

    /** :127 — the line stands only where nothing follows. */
    @Test
    fun noLastClipLineStandsBeforeTheEnd() {
        render(start = "a")
        compose.mainClock.advanceTimeBy(LOADING_WAIT_MS / 2)

        notice().assertDoesNotExist()
    }

    /** :127 GIVEN — while the feed has more, the last held clip is no end, and it asks for more (:131). */
    @Test
    fun theLastHeldClipAsksTheFeedForMore() {
        render(start = "c", hasMore = true)

        assertThat(calls.wantMore).isAtLeast(1)
        notice().assertDoesNotExist()
    }

    @Test
    fun aBusyFeedIsNotAskedAgain() {
        render(start = "c", hasMore = true, busy = true)

        assertThat(calls.wantMore).isEqualTo(0)
    }

    /** :119, :123 — the clip loops and the stream never moves on by itself. */
    @Test
    fun theClipLoopsAndTheStreamNeverMovesOnByItself() {
        render(start = "a")

        compose.mainClock.advanceTimeBy(LONGER_THAN_A_CLIP_MS)
        compose.waitForIdle()

        assertThat(VideoStage.holding?.url).isEqualTo(clipUrl("a"))
        assertThat(VideoStage.holding?.player?.repeatMode).isEqualTo(Player.REPEAT_MODE_ONE)
        assertTitle("Clip a")
    }

    /** :37 — the stream wears the sound disc and the seek line, never the full transport; it plays from the start. */
    @Test
    fun theStreamWearsTheSoundDiscAndTheSeekLineOnly() {
        render(start = "a")

        compose.onNodeWithTag("reel.soundDisc", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("reel.seekLine", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("reel.playDisc", useUnmergedTree = true).assertDoesNotExist()
        compose.onNodeWithTag("video_transport", useUnmergedTree = true).assertDoesNotExist()
        assertThat(VideoStage.holding?.player?.playWhenReady).isTrue()
    }

    /** :135, :139 — suppressed, the clip stands paused on its own frame with the play disc, never its cover. */
    @Test
    fun underSuppressionTheClipStandsPausedWithThePlayDisc() {
        render(start = "a", suppressed = true)

        compose.onNodeWithTag("reel.playDisc", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("reel.soundDisc", useUnmergedTree = true).assertDoesNotExist()
        compose.onNodeWithTag("video_poster", useUnmergedTree = true).assertDoesNotExist()
        assertThat(VideoStage.holding?.url).isEqualTo(clipUrl("a"))
        assertThat(VideoStage.holding?.player?.playWhenReady).isFalse()
    }

    /** :171 — the play disc plays the clip, and the sound disc takes its corner. */
    @Test
    fun thePlayDiscPlaysTheClip() {
        render(start = "a", suppressed = true)

        compose.onNodeWithTag("reel.playDisc", useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()

        assertThat(VideoStage.holding?.player?.playWhenReady).isTrue()
        compose.onNodeWithTag("reel.soundDisc", useUnmergedTree = true).assertExists()
    }

    /** :137 — under suppression a swipe brings the next clip paused with the play disc too. */
    @Test
    fun underSuppressionASwipedClipArrivesPaused() {
        render(start = "a", suppressed = true)

        swipe(up = true)

        assertThat(VideoStage.holding?.url).isEqualTo(clipUrl("b"))
        assertThat(VideoStage.holding?.player?.playWhenReady).isFalse()
        compose.onNodeWithTag("reel.playDisc", useUnmergedTree = true).assertExists()
    }

    /** Seam 511 G9 — a clip standing on the stage is seen, once; the one swiped to joins it. */
    @Test
    fun aClipOnTheStageIsSeenOnce() {
        render(start = "a")
        assertThat(calls.seen).containsExactly("a")

        swipe(up = true)

        assertThat(calls.seen).containsExactly("a", "b").inOrder()
    }

    /** :57 — the caption: the handle, the one-line title and the words. */
    @Test
    fun theCaptionCarriesTheHandleTheTitleAndTheWords() {
        render(start = "a")

        compose.onNodeWithTag("reel.caption.handle", useUnmergedTree = true).assertTextEquals("@mira")
        compose.onNodeWithTag("reel.caption.title", useUnmergedTree = true).assertTextEquals("Clip a")
        compose.onNodeWithTag("reel.caption.description", useUnmergedTree = true).assertExists()
    }

    /** :235 — the author's avatar opens the author's profile. */
    @Test
    fun theAuthorOpensTheirProfile() {
        render(start = "a")

        tap("reel.rail.author")

        assertThat(calls.profiles).containsExactly("mira")
    }

    /** :103, :177 — the score is the door to the trace, whichever face it wears; a settling one makes no fetch. */
    @Test
    fun theScoreIsTheDoorToTheTrace() {
        render(start = "b", standing = Standing.Settling)
        compose.onNodeWithTag("reel.rail.score.settling", useUnmergedTree = true).assertExists()

        tap("reel.rail.score:settling")

        val opened = calls.traces.single()
        assertThat(opened.targetId).isEqualTo("b")
        assertThat(opened.kind).isEqualTo(TraceThingKind.POST)
        assertThat(opened.settling).isTrue()
        assertThat(opened.viewer).isNull()
        assertThat(opened.cover.title).startsWith("Clip b")
    }

    /** :177 — a figure's trace is handed the view the figure was computed in (CD-SR1). */
    @Test
    fun aFiguresTraceCarriesItsView() {
        render(start = "a", standing = Standing.Figure(15.2), traceViewer = "viewer-1")

        tap("reel.rail.score:playing")

        assertThat(calls.traces.single().viewer).isEqualTo("viewer-1")
        assertThat(calls.traces.single().settling).isFalse()
    }

    /** :101 — the rail's figure is the card's. */
    @Test
    fun theScoreWearsTheCardsFigure() {
        render(start = "a", standing = Standing.Figure(15.2))

        compose.onNodeWithTag("reel.rail.score.value", useUnmergedTree = true).assertTextEquals("15.20")
    }

    /** The rail's acts are staged for a later slice: none stands inert on the clip. */
    @Test
    fun theRailDrawsOnlyTheAuthorAndTheScore() {
        render(start = "a")

        listOf("stance", "comments", "share", "menu").forEach { part ->
            compose.onNodeWithTag("reel.rail.$part", useUnmergedTree = true).assertDoesNotExist()
        }
    }

    /** :241, :245 — the way back reads Back to feed and closes the stream. */
    @Test
    fun theBackDiscClosesOntoTheFeed() {
        render(start = "a")
        val back = compose.onNodeWithTag("reel.backDisc", useUnmergedTree = true)
        back.assertContentDescriptionEquals("Back to feed")

        back.performSemanticsAction(SemanticsActions.OnClick)

        assertThat(calls.back).isEqualTo(1)
    }

    /** Seam 513 G5 — once the first frame lands, `Loading…` goes. */
    @Test
    fun loadingGoesWithTheFirstFrame() {
        render(start = "a")
        compose.mainClock.advanceTimeBy(LOADING_WAIT_MS * 2)
        loading().assertTextEquals("Loading…")

        firstFrame("a")

        loading().assertDoesNotExist()
    }

    /** Seam 513 G5 — no frame yet: black, then `Loading…` on the stage's plate once 200 ms pass. */
    @Test
    fun aClipWithoutItsPictureSaysLoadingAfterTwoHundredMilliseconds() {
        compose.mainClock.autoAdvance = false
        render(start = "a")
        compose.mainClock.advanceTimeBy(LOADING_WAIT_MS / 2)
        loading().assertDoesNotExist()

        compose.mainClock.advanceTimeBy(LOADING_WAIT_MS)

        loading().assertTextEquals("Loading…")
        notice().assertDoesNotExist()
    }

    /**
     * Seam 525 point 2 (`Reel.md:127`, `:217`) — `Loading…` centred on the stage
     * and the last clip's line at the caption's head, both at once.
     */
    @Test
    fun theLastClipsLineStandsWhileTheClipIsLoading() {
        render(start = "c")
        compose.mainClock.advanceTimeBy(LOADING_WAIT_MS * 2)

        loading().assertTextEquals("Loading…")
        notice().assertTextEquals("That's the last clip here.")
        val stage = compose.onNodeWithTag("reel", useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
        val plate = loading().fetchSemanticsNode().boundsInRoot
        assertThat(plate.center.x).isWithin(1f).of(stage.center.x)
        assertThat(plate.center.y).isWithin(1f).of(stage.center.y)
    }

    /** :131 — the next clips' load failed: the last held clip stays, its head reading Couldn't load more with Retry. */
    @Test
    fun aFailedLoadStandsItsLineWithRetryOnTheLastHeldClip() {
        render(start = "c", hasMore = true, failed = true)
        firstFrame("c")

        compose.onNode(
            hasText("Couldn't load more") and hasAnyAncestor(hasTestTag("reel.caption.notice:fault")),
            useUnmergedTree = true,
        ).assertExists()
        compose.onNodeWithTag("reel.caption.notice.retry:fault", useUnmergedTree = true)
            .assertContentDescriptionEquals("Retry loading more")
        assertTitle("Clip c")
        assertThat(calls.back).isEqualTo(0)
        // A failed page is never asked again by itself (`:63`: Retry asks).
        assertThat(calls.wantMore).isEqualTo(0)
    }

    /** :133 — Retry asks the origin for the next clips again. */
    @Test
    fun retryAsksTheNextClipsAgain() {
        render(start = "c", hasMore = true, failed = true)
        firstFrame("c")

        tap("reel.caption.notice.retry:fault")

        assertThat(calls.retries).isEqualTo(1)
    }

    /** :131, :217 — the line stands on the clip where the load failed, never on an earlier one. */
    @Test
    fun theFaultLineStandsOnlyOnTheLastHeldClip() {
        render(start = "a", hasMore = true, failed = true)
        firstFrame("a")

        notice().assertDoesNotExist()
    }

    /** :245 — the back disc names the list the stream was opened from. */
    @Test
    fun theBackDiscNamesEachOrigin() {
        mapOf(
            StreamOrigin.Saved to "Back to Saved",
            StreamOrigin.History to "Back to History",
            StreamOrigin.Profile(own = false) to "Back to the profile",
            StreamOrigin.Profile(own = true) to "Back to your profile",
            StreamOrigin.Tag("coastroad") to "Back to #coastroad",
        ).let { labels ->
            var shown: StreamOrigin by mutableStateOf(StreamOrigin.Feed)
            render(start = "a", origin = { shown })
            labels.forEach { (origin, label) ->
                compose.runOnIdle { shown = origin }
                compose.onNodeWithTag("reel.backDisc", useUnmergedTree = true).assertContentDescriptionEquals(label)
            }
        }
    }

    /** Ruling 29.2 — a playing clip that stalls: its frozen frame, then `Loading…` after 200 ms, seek line kept. */
    @Test
    fun aStalledClipSaysLoadingAfterTwoHundredMilliseconds() {
        render(start = "a")
        firstFrame("a")
        loading().assertDoesNotExist()

        stall("a", true)
        compose.mainClock.advanceTimeBy(LOADING_WAIT_MS / 2)
        loading().assertDoesNotExist()
        compose.mainClock.advanceTimeBy(LOADING_WAIT_MS)

        loading().assertTextEquals("Loading…")
        compose.onNodeWithTag("reel.seekLine", useUnmergedTree = true).assertExists()
    }

    /** Ruling 29.2 — the data back, the stall's line goes. */
    @Test
    fun theStallsLineGoesWhenTheDataComesBack() {
        render(start = "a")
        firstFrame("a")
        stall("a", true)
        compose.mainClock.advanceTimeBy(LOADING_WAIT_MS * 2)
        loading().assertTextEquals("Loading…")

        stall("a", false)

        loading().assertDoesNotExist()
    }

    /** A wait before the first frame is the first picture's, never a stall: the stage stays black until the frame. */
    @Test
    fun bufferingBeforeTheFirstFrameIsNoStall() {
        render(start = "a")
        stall("a", true)
        firstFrame("a")
        compose.mainClock.advanceTimeBy(LOADING_WAIT_MS * 2)

        loading().assertDoesNotExist()
    }

    /** ReelSensitive.md:5 (the smallest form in this slice) — a veiled clip has no player and no discs. */
    @Test
    fun aVeiledClipNeverPlays() {
        render(start = "a", sensitive = true)

        assertThat(VideoStage.holding).isNull()
        compose.onNodeWithTag("reel.soundDisc", useUnmergedTree = true).assertDoesNotExist()
        compose.onNodeWithTag("reel.seekLine", useUnmergedTree = true).assertDoesNotExist()
    }

    /** Reel.md:39 — a tap on the clip pauses it on its frame, the play disc in the sound disc's corner. */
    @Test
    fun aTapOnTheClipPausesItWithThePlayDisc() {
        render(start = "a")
        firstFrame("a")

        tapStage()

        assertThat(VideoStage.holding?.player?.playWhenReady).isFalse()
        compose.onNodeWithTag("reel.playDisc", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("reel.soundDisc", useUnmergedTree = true).assertDoesNotExist()
        assertTitle("Clip a")
        assertThat(calls.back).isEqualTo(0)
    }

    /** Reel.md:41, :171 — a tap again, or the play disc, plays it on and the sound disc comes back. */
    @Test
    fun aTapAgainOrThePlayDiscPlaysOn() {
        render(start = "a")
        firstFrame("a")
        tapStage()

        tapStage()

        assertThat(VideoStage.holding?.player?.playWhenReady).isTrue()
        compose.onNodeWithTag("reel.soundDisc", useUnmergedTree = true).assertExists()

        tapStage()
        tap("reel.playDisc")
        assertThat(VideoStage.holding?.player?.playWhenReady).isTrue()
    }

    /** Reel.md:41 — under suppressed autoplay the stage's tap plays the clip, as the disc does. */
    @Test
    fun underSuppressionTheStagesTapPlaysTheClip() {
        render(start = "a", suppressed = true)
        firstFrame("a")

        tapStage()

        assertThat(VideoStage.holding?.player?.playWhenReady).isTrue()
        compose.onNodeWithTag("reel.soundDisc", useUnmergedTree = true).assertExists()
    }

    /** Reel.md:45 — before the first picture a tap changes nothing. */
    @Test
    fun aTapBeforeTheFirstPictureChangesNothing() {
        render(start = "a")

        tapStage()

        assertThat(VideoStage.holding?.player?.playWhenReady).isTrue()
        compose.onNodeWithTag("reel.playDisc", useUnmergedTree = true).assertDoesNotExist()
    }

    /** Reel.md:47 — a swipe starts the next clip as any clip, and the pause never carries over, back included. */
    @Test
    fun aSwipeForgetsThePause() {
        render(start = "a")
        firstFrame("a")
        tapStage()

        swipe(up = true)
        assertThat(VideoStage.holding?.url).isEqualTo(clipUrl("b"))
        assertThat(VideoStage.holding?.player?.playWhenReady).isTrue()

        swipe(up = false)
        assertThat(VideoStage.holding?.url).isEqualTo(clipUrl("a"))
        assertThat(VideoStage.holding?.player?.playWhenReady).isTrue()
        assertThat(paused).isNull()
    }

    /** Reel.md:49, :85 — a playing clip stops under a sheet and plays on when it closes. */
    @Test
    fun aPlayingClipStopsUnderASheetAndPlaysOnAfter() {
        render(start = "a")
        firstFrame("a")

        covered = true
        compose.waitForIdle()
        assertThat(VideoStage.holding?.player?.playWhenReady).isFalse()

        covered = false
        compose.waitForIdle()
        assertThat(VideoStage.holding?.player?.playWhenReady).isTrue()
    }

    /** Headphones coming out stop a clip with its sound on: it stands paused with its play disc. */
    @Test
    fun aClipTheHeadphonesStoppedStandsPausedWithThePlayDisc() {
        render(start = "a")
        compose.runOnIdle { VideoSound.toggle() }
        compose.waitForIdle()

        // Media3 registers its receiver on the player's own thread, so the first may be too early for it.
        compose.waitUntil(10_000) {
            ApplicationProvider.getApplicationContext<Context>()
                .sendBroadcast(Intent(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
            compose.waitForIdle()
            paused == "a"
        }
        compose.waitForIdle()

        compose.onNodeWithTag("reel.playDisc", useUnmergedTree = true).assertExists()
    }

    /** The headphones came out under a sheet or the pad: its closing does not play the clip on. */
    @Test
    fun aClipStaysStoppedWhenTheHeadphonesCameOutUnderASheet() {
        val audio = shadowOf(
            ApplicationProvider.getApplicationContext<Context>().getSystemService(AudioManager::class.java),
        )
        audio.setOutputDevices(
            listOf(AudioDeviceInfoBuilder.newBuilder().setType(AudioDeviceInfo.TYPE_WIRED_HEADPHONES).build()),
        )
        render(start = "a")
        compose.runOnIdle { VideoSound.toggle() }
        compose.waitForIdle()

        covered = true
        compose.waitForIdle()
        audio.setOutputDevices(emptyList())
        covered = false
        compose.waitForIdle()

        assertThat(VideoStage.holding?.player?.playWhenReady).isFalse()
        assertThat(paused).isEqualTo("a")
        compose.onNodeWithTag("reel.playDisc", useUnmergedTree = true).assertExists()
    }

    /** Reel.md:169 — a clip the reader paused stays paused when a sheet over it closes. */
    @Test
    fun aPausedClipStaysPausedWhenASheetCloses() {
        render(start = "a")
        firstFrame("a")
        tapStage()

        covered = true
        compose.waitForIdle()
        covered = false
        compose.waitForIdle()

        assertThat(VideoStage.holding?.player?.playWhenReady).isFalse()
        compose.onNodeWithTag("reel.playDisc", useUnmergedTree = true).assertExists()
    }

    /** Reel.md:55 — a tap on the seek line's target seeks and never pauses. */
    @Test
    fun aTapOnTheSeekLinesTargetNeverPauses() {
        render(start = "a")
        firstFrame("a")

        compose.onNodeWithTag("reel.stage", useUnmergedTree = true).performTouchInput {
            click(Offset(centerX, bottom - 10f))
        }
        compose.waitForIdle()

        assertThat(VideoStage.holding?.player?.playWhenReady).isTrue()
    }

    /** :77, :81 — the card's tags-and-references line closes the caption, its tags keyed by name. */
    @Test
    fun theTagsLineClosesTheCaption() {
        render(start = "a", topics = listOf("stillwater", "coastroad"))

        compose.onNodeWithTag("reel.caption.tagsLine", useUnmergedTree = true)
            .assertContentDescriptionEquals("Tags and references")
        compose.onNodeWithTag("reel.caption.tagsLine.tag:stillwater", useUnmergedTree = true).assertExists()
        val line = compose.onNodeWithTag("reel.caption.tagsLine", useUnmergedTree = true).fetchSemanticsNode()
        val words = compose.onNodeWithTag("reel.caption.description", useUnmergedTree = true).fetchSemanticsNode()
        // Its 48dp target reaches above its 34dp of ink; the line itself stands below the words.
        assertThat(line.boundsInRoot.center.y).isGreaterThan(words.boundsInRoot.bottom)
    }

    /** :79 — no tag and no reference: no line, as on the cards. */
    @Test
    fun noTagAndNoReferenceStandsNoLine() {
        render(start = "a")

        compose.onNodeWithTag("reel.caption.tagsLine", useUnmergedTree = true).assertDoesNotExist()
    }

    /** :83, :87 — the line raises postDetail.refsSheet over the stream, the clip stopped; a tag row leaves. */
    @Test
    fun theTagsLineRaisesTheSheetAndTheClipStops() {
        render(start = "a", topics = listOf("stillwater"))
        firstFrame("a")

        tap("reel.caption.tagsLine")

        compose.onNodeWithTag("postDetail.refsSheet").assertExists()
        assertThat(VideoStage.holding?.player?.playWhenReady).isFalse()
        assertTitle("Clip a")

        compose.onNodeWithTag("postDetail.refsSheet.tag:stillwater", useUnmergedTree = true)
            .performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()
        assertThat(calls.topics).containsExactly("stillwater")
        compose.onNodeWithTag("postDetail.refsSheet").assertDoesNotExist()
        assertThat(VideoStage.holding?.player?.playWhenReady).isTrue()
    }

    /** :71 — a pick kept with the key elsewhere: `Waiting for your key`, directly above the title. */
    @Test
    fun aKeptPickWaitingForTheKeyStandsAboveTheTitle() {
        render(start = "a", pending = StreamPending.KEY)

        val line = compose.onNodeWithTag("reel.caption.pending", useUnmergedTree = true)
        line.assertTextEquals("Waiting for your key")
        val title = compose.onNodeWithTag("reel.caption.title", useUnmergedTree = true).fetchSemanticsNode()
        val handle = compose.onNodeWithTag("reel.caption.handle", useUnmergedTree = true).fetchSemanticsNode()
        assertThat(line.fetchSemanticsNode().boundsInRoot.bottom).isAtMost(title.boundsInRoot.top)
        assertThat(line.fetchSemanticsNode().boundsInRoot.top).isAtLeast(handle.boundsInRoot.bottom)
    }

    /** :73, :75 — with the key here it waits for the review; with nothing kept no line stands. */
    @Test
    fun theWaitingLineReadsTheReviewOrNothing() {
        render(start = "a", pending = StreamPending.REVIEW)
        compose.onNodeWithTag("reel.caption.pending", useUnmergedTree = true)
            .assertTextEquals("Waiting for your review")
    }

    @Test
    fun nothingKeptStandsNoWaitingLine() {
        render(start = "a")
        compose.onNodeWithTag("reel.caption.pending", useUnmergedTree = true).assertDoesNotExist()
    }

    /** Reel.md:267 — the clip's one action reads Pause while it plays, Play while it stands paused. */
    @Test
    fun theClipsActionIsNamedPauseThenPlay() {
        render(start = "a")
        firstFrame("a")
        assertThat(stageActionLabel()).isEqualTo("Pause")

        compose.onNodeWithTag("reel.stage", useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()

        assertThat(VideoStage.holding?.player?.playWhenReady).isFalse()
        assertThat(stageActionLabel()).isEqualTo("Play")
    }

    /** Reel.md:267 — under suppressed autoplay the paused clip's action reads Play. */
    @Test
    fun underSuppressionTheClipsActionReadsPlay() {
        render(start = "a", suppressed = true)
        firstFrame("a")

        assertThat(stageActionLabel()).isEqualTo("Play")
    }

    /**
     * `_shared.jsx` `REEL_WASH_BOTTOM`: the bottom wash rises 195 from the
     * stage's foot (the bar's top edge), not the 260 it ran from the screen's.
     */
    @Test
    fun theBottomWashRises195FromTheStagesFoot() {
        render(start = "a")

        val wash = compose.onNodeWithTag("reel.washBottom", useUnmergedTree = true)
        wash.assertHeightIsEqualTo(195.dp)
        val stage = compose.onNodeWithTag("reel.stage", useUnmergedTree = true).fetchSemanticsNode()
        assertThat(wash.fetchSemanticsNode().boundsInRoot.bottom).isEqualTo(stage.boundsInRoot.bottom)
    }

    /** The stream's registered ids surface as resource-ids: its root says so (`dataNodeSurface`). */
    @Test
    fun theStreamSurfacesItsIds() {
        render(start = "a")
        compose.onNodeWithTag("reel", useUnmergedTree = true)
            .assert(SemanticsMatcher.expectValue(SemanticsPropertiesAndroid.TestTagsAsResourceId, true))
    }

    /** Reel.md:269 — before the clip's first picture the stage carries no such action. */
    @Test
    fun beforeTheFirstPictureTheStageCarriesNoAction() {
        render(start = "a")

        assertThat(stageActionLabel()).isNull()
    }

    private fun stageActionLabel(): String? =
        compose.onNodeWithTag("reel.stage", useUnmergedTree = true).fetchSemanticsNode()
            .config.getOrNull(SemanticsActions.OnClick)?.label

    private var paused by mutableStateOf<String?>(null)
    private var covered by mutableStateOf(false)

    private fun tapStage() {
        compose.onNodeWithTag("reel.stage", useUnmergedTree = true).performTouchInput { click(center) }
        compose.waitForIdle()
    }

    private class Calls {
        var back = 0
        var wantMore = 0
        var retries = 0
        val seen = mutableListOf<String>()
        val profiles = mutableListOf<String>()
        val traces = mutableListOf<ScoreTap>()
        val topics = mutableListOf<String>()
    }

    private fun render(
        start: String,
        hasMore: Boolean = false,
        busy: Boolean = false,
        suppressed: Boolean = false,
        sensitive: Boolean = false,
        standing: Standing = Standing.Dash,
        traceViewer: String? = null,
        topics: List<String> = emptyList(),
        pending: StreamPending? = null,
        failed: Boolean = false,
        origin: () -> StreamOrigin = { StreamOrigin.Feed },
    ) {
        val clips = listOf("a", "b", "c").map { clip(it, sensitive).copy(topics = topics.map(::testTopicClaim)) }
        val session = StreamSession.open(clips, start, hasMore)
        compose.setContent {
            val playback = StreamPlayback(
                paused = paused,
                onPause = { paused = it },
                onPlay = { paused = pausedAfterPlay(paused, it) },
                onStageClip = { paused = pausedAfterStage(paused, it) },
            )
            CompositionLocalProvider(LocalAutoplaySuppression provides AutoplaySuppression { suppressed }) {
                ReelScreen(
                    session = session,
                    origin = origin(),
                    originBusy = busy || failed,
                    originFailed = failed,
                    onRetry = { calls.retries++ },
                    standing = { standing },
                    traceViewer = traceViewer,
                    pending = { pending },
                    revealed = { false },
                    onReveal = {},
                    onWantMore = { calls.wantMore++ },
                    onSeen = { calls.seen += it },
                    onSeenCheckpoint = {},
                    playback = playback,
                    covered = covered,
                    doors = ReelDoors(
                        onBack = { calls.back++ },
                        onOpenProfile = { calls.profiles += it },
                        onOpenTrace = { calls.traces += it },
                        onOpenTopic = { calls.topics += it },
                    ),
                )
            }
        }
        compose.waitForIdle()
    }

    /** The caption's head line, whichever value keys it (`reel.caption.notice:<value>`). */
    private fun notice() = compose.onNode(
        SemanticsMatcher("the stream's notice") {
            it.config.getOrNull(SemanticsProperties.TestTag)?.startsWith("$NOTICE:") == true
        },
        useUnmergedTree = true,
    )

    /** `Loading…` on the stream's plate, centred on the stage (`reel.stage.loading`, round 73 for seam 513 item 29). */
    private fun loading() = compose.onNodeWithTag("reel.stage.loading", useUnmergedTree = true)

    private fun tap(tag: String) {
        compose.onNodeWithTag(tag, useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()
    }

    /** The player reports the clip's first frame, as a decoder would ([VideoStage.rendered]). */
    private fun firstFrame(id: String) {
        compose.runOnIdle { VideoStage.rendered(clipUrl(id)) }
        compose.waitForIdle()
    }

    /** The player reports a stall or the data back, as Media3's listener would ([VideoStage.buffering]). */
    private fun stall(id: String, buffering: Boolean) {
        compose.runOnIdle { VideoStage.buffering(clipUrl(id), buffering) }
        compose.waitForIdle()
    }

    private fun swipe(up: Boolean) {
        compose.onNodeWithTag("reel").performTouchInput { if (up) swipeUp() else swipeDown() }
        compose.waitForIdle()
    }

    private fun assertTitle(title: String) {
        val titles = compose.onAllNodesWithTag("reel.caption.title", useUnmergedTree = true).fetchSemanticsNodes()
            .map { node -> node.config[SemanticsProperties.Text].joinToString { it.text } }
        assertThat(titles).containsExactly(title)
    }

    private fun clip(id: String, sensitive: Boolean): PostView = testPost(id).copy(
        title = testModeratedField("Clip $id"),
        description = testModeratedField("Light dropping over the lake, $id."),
        content = testModeratedField(null),
        author = ActorRef(id = "actor-mira", handle = "mira", displayName = "Mira"),
        attachmentsStatus = if (sensitive) FieldStatus.SENSITIVE else FieldStatus.NORMAL,
        attachments = listOf(
            MediaAssetView(
                id = "m-$id",
                url = clipUrl(id),
                altText = null,
                status = FieldStatus.NORMAL,
                aspectRatio = 9f / 16f,
                mimeType = "video/mp4",
                durationMs = 8_000,
            ),
        ),
    )

    private fun clipUrl(id: String) = "https://example.invalid/$id.mp4"

    private companion object {
        const val NOTICE = "reel.caption.notice"
        const val LOADING_WAIT_MS = 200L
        const val LONGER_THAN_A_CLIP_MS = 20_000L
    }
}
