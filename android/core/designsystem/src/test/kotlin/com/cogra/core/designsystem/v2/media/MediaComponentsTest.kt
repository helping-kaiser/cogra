package com.cogra.core.designsystem.v2.media

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.core.designsystem.v2.token.MediaShape
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * The stateful media components, branch by branch. Assertions bind to test
 * tags rather than to display copy wherever the copy is incidental; the two
 * removal wordings are the exception, because *being different* is the
 * requirement under test.
 */
@RunWith(RobolectricTestRunner::class)
class MediaComponentsTest {

    @get:Rule
    val compose = createComposeRule()

    // ---- The sensitive veil -------------------------------------------

    /**
     * A post body — media, text and description — rather than a bare line.
     * The veil never grows what it covers (revealing must move nothing), so
     * its chrome is sized for the body region it is documented to wrap.
     */
    private fun body(text: String): @Composable () -> Unit = {
        Column(Modifier.size(300.dp)) { Text(text) }
    }

    @Test
    fun aVeiledBodyOffersARevealAndTheContentIsNotReadable() {
        compose.setContent {
            Cogra2PreviewTheme {
                SensitiveVeil(veiled = true, onReveal = {}, testTag = "veil") {
                    body("the secret body")()
                }
            }
        }

        compose.onNodeWithTag("veil_reveal").assertIsDisplayed()
        // The subtree's semantics are replaced by the veil's own, so the
        // body is not merely blurred — it is out of the tree.
        compose.onNodeWithText("the secret body").assertDoesNotExist()
    }

    @Test
    fun revealingPutsTheBodyBackAndRetiresTheVeil() {
        compose.setContent {
            Cogra2PreviewTheme {
                var veiled by remember { mutableStateOf(true) }
                SensitiveVeil(
                    veiled = veiled,
                    onReveal = { veiled = false },
                    testTag = "veil",
                ) { body("the secret body")() }
            }
        }

        compose.onNodeWithTag("veil_reveal").performClick()

        compose.onNodeWithText("the secret body").assertIsDisplayed()
        compose.onNodeWithTag("veil_reveal").assertDoesNotExist()
    }

    /**
     * The wash's own tap-anywhere-reveals handling
     * (`tappingTheVeiledAreaAwayFromTheButtonDoesNotReachTheBodyBeneath`)
     * sits BEHIND the button in the same hit path, so a tap on the button
     * must still fire the reveal exactly once — not once from the button
     * and once more from the wash underneath it.
     */
    @Test
    fun tappingTheButtonRevealsExactlyOnce() {
        var revealCount = 0
        compose.setContent {
            Cogra2PreviewTheme {
                var veiled by remember { mutableStateOf(true) }
                SensitiveVeil(
                    veiled = veiled,
                    onReveal = {
                        revealCount++
                        veiled = false
                    },
                    testTag = "veil",
                ) { body("the secret body")() }
            }
        }

        compose.onNodeWithTag("veil_reveal").performClick()

        assertThat(revealCount).isEqualTo(1)
    }

    @Test
    fun anUnveiledBodyIsJustTheBody() {
        compose.setContent {
            Cogra2PreviewTheme {
                SensitiveVeil(veiled = false, onReveal = {}, testTag = "veil") {
                    Text("the plain body")
                }
            }
        }

        compose.onNodeWithText("the plain body").assertIsDisplayed()
        compose.onNodeWithTag("veil_reveal").assertDoesNotExist()
    }

    // ---- The account's choice (settings packet §3.1a) -------------------

    /** veiled = sensitive AND the account does not always unveil — both faces. */
    @Test
    fun `unveil_on_shows_sensitive_content_unveiled_wherever_the_account_reads`() {
        compose.setContent {
            Cogra2PreviewTheme {
                CompositionLocalProvider(LocalAlwaysUnveil provides true) {
                    Column {
                        SensitiveVeil(veiled = true, onReveal = {}, testTag = "post") { Text("the post body") }
                        SensitiveVeilCompact(veiled = true, onReveal = {}, testTag = "comment") {
                            Text("the comment body")
                        }
                        // A clip under an unveiled body is back in its stage's rotation.
                        SensitiveVeil(veiled = true, onReveal = {}) { Text("stage veiled: ${LocalStageVeil.current}") }
                    }
                }
            }
        }

        compose.onNodeWithText("the post body").assertIsDisplayed()
        compose.onNodeWithText("the comment body").assertIsDisplayed()
        compose.onNodeWithTag("post_reveal").assertDoesNotExist()
        compose.onNodeWithText("stage veiled: false").assertExists()
    }

    @Test
    fun `unveil_off_keeps_the_veil_until_tapped`() {
        compose.setContent {
            Cogra2PreviewTheme {
                // The default: a guest, a signed-out reader, an account that never chose.
                Column {
                    SensitiveVeil(veiled = true, onReveal = {}, testTag = "post") { body("the post body")() }
                    SensitiveVeilCompact(veiled = true, onReveal = {}, testTag = "comment") {
                        Text("the comment body")
                    }
                }
            }
        }

        compose.onNodeWithTag("post_reveal").assertIsDisplayed()
        compose.onNodeWithText("the post body").assertDoesNotExist()
        compose.onNodeWithText("the comment body").assertDoesNotExist()
    }

    @Test
    fun theAccountsChoiceAnswersAMountedVeilAtOnce() {
        var unveil by mutableStateOf(false)
        compose.setContent {
            Cogra2PreviewTheme {
                CompositionLocalProvider(LocalAlwaysUnveil provides unveil) {
                    SensitiveVeil(veiled = true, onReveal = {}, testTag = "veil") { body("the secret body")() }
                }
            }
        }
        compose.onNodeWithTag("veil_reveal").assertIsDisplayed()
        unveil = true
        compose.onNodeWithText("the secret body").assertIsDisplayed()
        compose.onNodeWithTag("veil_reveal").assertDoesNotExist()
    }

    @Test
    fun theAuthorsStatedReasonIsShownOnTheVeil() {
        compose.setContent {
            Cogra2PreviewTheme {
                SensitiveVeil(
                    veiled = true,
                    onReveal = {},
                    reason = "Shows an injury",
                ) { body("body")() }
            }
        }

        compose.onNodeWithText("Shows an injury").assertIsDisplayed()
    }

    /**
     * THE WASH IS THE ONLY DOOR THROUGH THE VEIL
     * (`design/components/honesty/SensitiveVeil.jsx`: the reveal is a
     * full-tile button, and its handler's own comment reads "The veil is
     * a decision, not a route: it must not also open the post it sits
     * in"). A tap anywhere on the veil other than the button must not
     * reach whatever the body underneath would otherwise do with it —
     * the body is still composed (blurred in place, not unmounted), so
     * without the wash owning the pointer input, Compose's hit test
     * falls through to it.
     */
    @Test
    fun tappingTheVeiledAreaAwayFromTheButtonDoesNotReachTheBodyBeneath() {
        var bodyTapped = false
        compose.setContent {
            Cogra2PreviewTheme {
                SensitiveVeil(veiled = true, onReveal = {}, testTag = "veil") {
                    Box(
                        Modifier
                            .size(300.dp)
                            .clickable { bodyTapped = true },
                    )
                }
            }
        }

        // A corner of the veiled tile — well clear of the centred reveal
        // button, but still squarely over the (blurred, still-composed)
        // body underneath the wash.
        compose.onNodeWithTag("veil").performTouchInput { click(Offset(8f, 8f)) }

        assertThat(bodyTapped).isFalse()
    }

    // ---- The comment-scale veil ---------------------------------------

    /**
     * A comment's body is REPLACED by one block rather than covered in
     * place: two lines and an inset attachment would otherwise take a
     * wash each (`SensitiveVeil.jsx`, the compact face).
     */
    @Test
    fun aVeiledCommentIsReplacedByOneBlockCarryingTheVeilsWords() {
        compose.setContent {
            Cogra2PreviewTheme {
                SensitiveVeilCompact(veiled = true, onReveal = {}, testTag = "veil") {
                    Text("the secret comment")
                }
            }
        }

        compose.onNodeWithTag("veil").assertIsDisplayed()
        compose.onNodeWithText("Sensitive — tap to view").assertIsDisplayed()
        compose.onNodeWithText("the secret comment").assertDoesNotExist()
    }

    /**
     * THE VEIL NAMES ITS SOURCE, unconditionally. The author's warning
     * and the platform's verdict read back as the same veil, so an
     * unnamed source would read as the other one.
     */
    @Test
    fun theCompactVeilNamesWhoseMarkItIs() {
        compose.setContent {
            Cogra2PreviewTheme {
                Column {
                    SensitiveVeilCompact(
                        veiled = true,
                        onReveal = {},
                        source = SensitiveSource.Author,
                    ) { Text("a") }
                    SensitiveVeilCompact(
                        veiled = true,
                        onReveal = {},
                        source = SensitiveSource.Platform,
                    ) { Text("b") }
                }
            }
        }

        compose.onNodeWithText("The author's warning").assertIsDisplayed()
        compose.onNodeWithText("The platform's verdict").assertIsDisplayed()
    }

    /** A reason, where the author gave one, follows the source. */
    @Test
    fun theStatedReasonFollowsTheSourceOnOneLine() {
        compose.setContent {
            Cogra2PreviewTheme {
                SensitiveVeilCompact(
                    veiled = true,
                    onReveal = {},
                    reason = "Shows an injury",
                ) { Text("body") }
            }
        }

        compose.onNodeWithText("The author's warning — Shows an injury").assertIsDisplayed()
    }

    /** The whole block is the reveal — not a button inside a panel. */
    @Test
    fun tappingTheBlockAnywhereRevealsTheComment() {
        compose.setContent {
            Cogra2PreviewTheme {
                var veiled by remember { mutableStateOf(true) }
                SensitiveVeilCompact(
                    veiled = veiled,
                    onReveal = { veiled = false },
                    testTag = "veil",
                ) { Text("the secret comment") }
            }
        }

        compose.onNodeWithTag("veil").performClick()

        compose.onNodeWithText("the secret comment").assertIsDisplayed()
        compose.onNodeWithText("Sensitive — tap to view").assertDoesNotExist()
    }

    // ---- Removal ------------------------------------------------------

    @Test
    fun theTwoRemovalReasonsDoNotReadAlike() {
        compose.setContent {
            Cogra2PreviewTheme {
                Column {
                    RemovedPlaceholder(RemovalReason.Author, testTag = "author")
                    RemovedPlaceholder(RemovalReason.Platform, testTag = "platform")
                }
            }
        }

        // The requirement is that a verdict cannot hide behind an author's
        // own decision, so each headline is asserted in full.
        compose.onNodeWithText("Removed by its author").assertIsDisplayed()
        compose.onNodeWithText("Removed under the platform's rules").assertIsDisplayed()
    }

    /**
     * LadderStates.md:21, Removed.md:7, FeedRemoved.md:7, CommentRemoved.md:5:
     * the author's mark reads `Removed by its author` with only the removal's
     * date under it — no detail.
     */
    @Test
    fun theAuthorsMarkCarriesOnlyItsLineAndTheRemovalsDate() {
        val mark = DataNode("feed.card.removalMark")
        compose.setContent {
            Cogra2PreviewTheme { RemovedPlaceholder(RemovalReason.Author, timestamp = "2h", node = mark) }
        }

        compose.onNodeWithTag("feed.card.removalMark.line").assertTextEquals("Removed by its author")
        compose.onNodeWithTag("feed.card.removalMark.when").assertTextEquals("2h")
        compose.onNodeWithTag("feed.card.removalMark.detail").assertDoesNotExist()
        compose.onNodeWithText("The words and pictures are gone.", substring = true).assertDoesNotExist()
    }

    /** LadderStates.md:23: the platform's mark keeps its detail and the removal's date under that. */
    @Test
    fun thePlatformsMarkCarriesItsDetailAndTheRemovalsDate() {
        val mark = DataNode("postDetail.card.removalMark")
        compose.setContent {
            Cogra2PreviewTheme { RemovedPlaceholder(RemovalReason.Platform, timestamp = "20d", node = mark) }
        }

        compose.onNodeWithTag("postDetail.card.removalMark.line").assertTextEquals("Removed under the platform's rules")
        compose.onNodeWithTag("postDetail.card.removalMark.detail")
            .assertTextEquals("A passed proposal removed it. The decision is public.")
        compose.onNodeWithTag("postDetail.card.removalMark.when").assertTextEquals("20d")
    }

    /** LadderStates.md:33, :35, :37 (jakob 2026-12-23, record 140): one second line for every cause, none named. */
    @Test
    fun cograsMarkCarriesItsOwnSecondLineAndTheRemovalsDate() {
        val mark = DataNode("postDetail.card.removalMark")
        compose.setContent {
            Cogra2PreviewTheme { RemovedPlaceholder(RemovalReason.Cogra, timestamp = "2d", node = mark) }
        }

        compose.onNodeWithTag("postDetail.card.removalMark.line").assertTextEquals("Removed under the platform's rules")
        compose.onNodeWithTag("postDetail.card.removalMark.detail").assertTextEquals("CoGra removed it.")
        compose.onNodeWithTag("postDetail.card.removalMark.when").assertTextEquals("2d")
    }

    /** ProfileDeleted.md:19: the deleted account's mark keeps its own second line. */
    @Test
    fun theDeletedAccountsMarkKeepsItsSecondLine() {
        val mark = DataNode("profile.identity.removalMark")
        compose.setContent { Cogra2PreviewTheme { RemovedPlaceholder(RemovalReason.Account, node = mark) } }

        compose.onNodeWithTag("profile.identity.removalMark.line")
            .assertTextEquals("Deleted by the person whose account it was")
        compose.onNodeWithTag("profile.identity.removalMark.detail").assertTextEquals(
            "Their name and profile are gone. What they signed stays on the graph and still credits them.",
        )
    }

    // ---- The crop -----------------------------------------------------

    private fun cropContent(state: CropState, shape: MediaShape = MediaShape.Square) {
        compose.setContent {
            Cogra2PreviewTheme {
                MediaCrop(
                    item = MediaItem(null, 1.5f, "a picture"),
                    shape = shape,
                    state = state,
                    modifier = Modifier.width(300.dp),
                    testTag = "crop",
                )
            }
        }
    }

    private fun crop() = compose.onNodeWithTag("crop")

    /**
     * Fires one of the crop's custom accessibility actions by its label —
     * the route an assistive technology takes, and now the only non-gesture
     * route there is.
     */
    private fun fireCropAction(label: String) {
        val actions = crop().fetchSemanticsNode().config[SemanticsActions.CustomActions]
        val action = actions.firstOrNull { it.label == label }
        assertThat(action).isNotNull()
        compose.runOnUiThread { action!!.action() }
    }

    /**
     * The 3:2 picture under the square frame at twice the fill — a third of
     * its width, half its height, centred — so a nudge has room either way.
     */
    private fun centredState() = CropState(CropFraming(1f / 3f, 0.25f, 2f / 3f, 0.75f), 1.5f, CropKind.Post, 1f)

    @Test
    fun theCropIsCompletableWithoutAGesture() {
        val state = centredState()
        cropContent(state)

        fireCropAction("Nudge left")
        compose.waitForIdle()

        // The non-drag route actually moves the framing — this is the D17
        // requirement, not a decoration.
        assertThat(state.framing.left).isLessThan(1f / 3f)
    }

    @Test
    fun everyNudgeDirectionIsWired() {
        val state = centredState()
        cropContent(state)

        fireCropAction("Nudge right")
        compose.waitForIdle()
        assertThat(state.framing.left).isGreaterThan(1f / 3f)

        fireCropAction("Nudge down")
        compose.waitForIdle()
        assertThat(state.framing.top).isGreaterThan(0.25f)

        fireCropAction("Nudge up")
        fireCropAction("Nudge up")
        compose.waitForIdle()
        assertThat(state.framing.top).isLessThan(0.25f)
    }

    @Test
    fun theZoomAndResetActionsAreReachableWithoutSeeingAnything() {
        val state = centredState()
        cropContent(state)

        fireCropAction("Zoom in")
        compose.waitForIdle()
        val zoomedIn = state.framing.width
        assertThat(zoomedIn).isLessThan(1f / 3f)

        fireCropAction("Zoom out")
        compose.waitForIdle()
        assertThat(state.framing.width).isGreaterThan(zoomedIn)

        fireCropAction("Zoom in")
        fireCropAction("Nudge left")
        fireCropAction("Reset framing")
        compose.waitForIdle()
        // Reset puts the picture at rest: centred at the frame's fill, the
        // largest square of the 3:2 picture.
        val rest = state.framing
        assertThat(rest.left).isWithin(1e-4f).of(1f / 6f)
        assertThat(rest.right).isWithin(1e-4f).of(5f / 6f)
        assertThat(rest.top).isWithin(1e-4f).of(0f)
        assertThat(rest.bottom).isWithin(1e-4f).of(1f)
    }

    @Test
    fun theCropCarriesNoVisibleFramingChrome() {
        cropContent(centredState())

        // The board draws nothing under the crop but its caption, so the
        // non-gesture route lives entirely in the semantics tree.
        compose.onNodeWithTag("crop").assertIsDisplayed()
        compose.onNodeWithTag("crop_left").assertDoesNotExist()
        compose.onNodeWithTag("crop_zoom_in").assertDoesNotExist()
        compose.onNodeWithContentDescription("Nudge left").assertDoesNotExist()
    }

    @Test
    fun theFramingIsReadBackSoTheActionsAreNotFiredBlind() {
        val state = CropState(CropFraming.Whole, null, CropKind.Post, 1f)
        cropContent(state)

        // At rest the square frame keeps the 3:2 picture's middle two thirds.
        crop().assert(
            SemanticsMatcher.expectValue(
                SemanticsProperties.StateDescription,
                "Keeping 66% of the picture, centred",
            ),
        )

        fireCropAction("Zoom in")
        compose.waitForIdle()

        // The number moved, which is the whole point: an action fired
        // blind must still be answerable.
        crop().assert(
            SemanticsMatcher.keyIsDefined(SemanticsProperties.StateDescription),
        )
        assertThat(state.framingDescription()).isNotEqualTo(
            "Keeping 66% of the picture, centred",
        )
    }

    @Test
    fun eachPictureCarriesItsOwnFramingAcrossTheFilmstrip() {
        val first = centredState()
        val second = centredState()
        var showing by mutableStateOf(first)
        compose.setContent {
            Cogra2PreviewTheme {
                MediaCrop(
                    item = MediaItem(null, 1.5f, "a picture"),
                    shape = MediaShape.Square,
                    state = showing,
                    modifier = Modifier.width(300.dp),
                    testTag = "crop",
                )
            }
        }

        fireCropAction("Nudge left")
        compose.waitForIdle()
        assertThat(first.framing.left).isLessThan(1f / 3f)

        // The filmstrip moves to the next picture: the second state is
        // framable in its own right, and the first one's framing stays
        // where its own picture was left.
        showing = second
        compose.waitForIdle()

        fireCropAction("Nudge right")
        compose.waitForIdle()

        assertThat(second.framing.left).isGreaterThan(1f / 3f)
        assertThat(first.framing.left).isLessThan(1f / 3f)
    }

    @Test
    fun theShapeChipsReportTheChoice() {
        var chosen: MediaShape? = null
        compose.setContent {
            Cogra2PreviewTheme {
                CropShapeChips(selected = MediaShape.Tall, onSelect = { chosen = it })
            }
        }

        compose.onNodeWithTag("crop_shape_wide").performClick()

        assertThat(chosen).isEqualTo(MediaShape.Wide)
    }

    // -- The gallery pager (FeedGallery, 2026-08-31) --

    private fun gallery(count: Int) {
        compose.setContent {
            Cogra2PreviewTheme {
                MediaGallery(
                    items = List(count) { MediaItem(null, 1f, "Picture ${it + 1}") },
                    testTag = "g",
                )
            }
        }
    }

    @Test
    fun aSetOfPicturesPagesAndSaysWhereItIs() {
        gallery(4)

        // Dots below, never a "1/4" pill: the position is stated in words
        // for a screen reader and drawn as dots for everyone else.
        compose.onNodeWithTag("g_dots").assertIsDisplayed()
        compose.onNodeWithContentDescription("Picture 1 of 4").assertIsDisplayed()
    }

    @Test
    fun aLonePictureHasNoPagerFurniture() {
        gallery(1)

        compose.onNodeWithTag("g").assertIsDisplayed()
        compose.onNodeWithTag("g_dots").assertDoesNotExist()
    }

    @Test
    fun theFrameOnScreenIsHeardByItsAuthorsDescription() {
        gallery(2)

        // One node for the set — the gallery is one tap target opening the
        // post — named by the frame on screen; the dots say which of how many.
        compose.onNodeWithContentDescription("Picture 1").assertIsDisplayed()
        compose.onNodeWithContentDescription("2 pictures: Picture 1. Picture 2").assertDoesNotExist()
    }

    @Test
    fun anUndescribedPictureIsHeardAsAPictureAndTheDotsSayHowMany() {
        compose.setContent {
            Cogra2PreviewTheme {
                MediaGallery(items = List(3) { MediaItem(null, 1f) }, testTag = "g")
            }
        }

        compose.onNodeWithContentDescription("Picture").assertIsDisplayed()
        compose.onNodeWithContentDescription("Picture 1 of 3", useUnmergedTree = true).assertExists()
    }

    @Test
    fun aClipIsNeverCountedAsAPicture() {
        compose.setContent {
            Cogra2PreviewTheme {
                MediaGallery(
                    items = listOf(CLIP_WITHOUT_ALT),
                    testTag = "g",
                )
            }
        }

        compose.onNodeWithContentDescription("Picture").assertDoesNotExist()
    }

    // ---- The crop stage's size, and the framing every later preview
    // draws (jakob 2026-09-01) ------------------------------------------

    @Test
    fun theCropViewportRunsToTheEdgesRatherThanSittingInTheGutter() {
        compose.setContent {
            Cogra2PreviewTheme {
                Column(
                    Modifier
                        .testTag("stage")
                        .padding(horizontal = GUTTER.dp),
                ) {
                    MediaCrop(
                        item = MediaItem(null, 1f),
                        shape = MediaShape.Tall,
                        state = rememberCropState(),
                        testTag = "crop",
                    )
                    Text(
                        "One shape for the whole post.",
                        Modifier.testTag("caption").fillMaxWidth(),
                    )
                }
            }
        }

        // The board runs the picture edge to edge — 390 of a 390 board —
        // while the caption under it stays in the gutter. "the area for
        // cropping was to small" is that gutter, on both sides.
        val stage = compose.onNodeWithTag("stage").getUnclippedBoundsInRoot()
        val viewport = compose.onNodeWithTag("crop").getUnclippedBoundsInRoot()
        val caption = compose.onNodeWithTag("caption").getUnclippedBoundsInRoot()

        assertThat((viewport.left - stage.left).value).isWithin(TOLERANCE).of(0f)
        assertThat((stage.right - viewport.right).value).isWithin(TOLERANCE).of(0f)
        assertThat((caption.left - stage.left).value).isWithin(TOLERANCE).of(GUTTER)
        // The gutter is real width won, not a shifted frame.
        assertThat((viewport.right - viewport.left).value)
            .isWithin(TOLERANCE)
            .of((caption.right - caption.left).value + GUTTER * 2)
    }

    @Test
    fun aFramedPictureIsPreviewedAsTheSectionTheAuthorKept() {
        // Given a crop rect, the thumbnail draws that section: the source
        // rectangle handed to the bitmap is the framing in pixels, so an
        // author who cropped does not meet the uncropped picture again on
        // a later stage and read it as their crop having been thrown away.
        val rect = CropTransformation.sourceRect(
            framing = CropFraming(0.25f, 0f, 0.75f, 0.5f),
            width = 400,
            height = 200,
        )

        assertThat(rect.left).isEqualTo(100)
        assertThat(rect.top).isEqualTo(0)
        assertThat(rect.right).isEqualTo(300)
        assertThat(rect.bottom).isEqualTo(100)
    }

    @Test
    fun anUnframedPictureIsPreviewedWhole() {
        val rect = CropTransformation.sourceRect(CropFraming.Whole, width = 400, height = 200)

        assertThat(rect.left).isEqualTo(0)
        assertThat(rect.top).isEqualTo(0)
        assertThat(rect.right).isEqualTo(400)
        assertThat(rect.bottom).isEqualTo(200)
    }

    @Test
    fun aFramingThatRoundsAwayToNothingStillKeepsAPixel() {
        // `Bitmap.createBitmap` throws on an empty rectangle, and rounding
        // a fraction against a small bitmap is exactly how one is made.
        val rect = CropTransformation.sourceRect(
            framing = CropFraming(0.999f, 0.999f, 1f, 1f),
            width = 10,
            height = 10,
        )

        assertThat(rect.width()).isAtLeast(1)
        assertThat(rect.height()).isAtLeast(1)
        assertThat(rect.right).isAtMost(10)
        assertThat(rect.bottom).isAtMost(10)
    }

    @Test
    fun twoFramingsOfOnePictureAreCachedApart() {
        // The transformed bitmap is what the preview shows; two framings
        // sharing a cache key would show one author's crop for another's.
        val left = CropTransformation(CropFraming(0f, 0f, 0.5f, 1f)).cacheKey
        val right = CropTransformation(CropFraming(0.5f, 0f, 1f, 1f)).cacheKey

        assertThat(left).isNotEqualTo(right)
    }

    private companion object {
        /** `Layout.ScreenGutter`, the padding the crop escapes. */
        const val GUTTER = 24f

        const val TOLERANCE = 0.5f
    }
}

/** A clip nobody described. */
private val CLIP_WITHOUT_ALT = MediaItem(url = null, aspectRatio = 0.8f, videoUrl = "https://example.invalid/c.mp4")
