package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.assertWidthIsAtLeast
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The line of three doors on its own: who sees it, where it stands, and what a press does. */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w390dp-h800dp")
class LegalDoorsTest {

    @get:Rule
    val compose = createComposeRule()

    private val node = DataNode("signIn.legal")
    private val opened = mutableListOf<LegalDoorPage>()

    private fun show(signedOut: Boolean? = true, content: @Composable () -> Unit) = compose.setContent {
        val host = signedOut?.let { LegalDoorsHost(it) { page -> opened += page } }
        CompositionLocalProvider(LocalLegalDoors provides host) { content() }
    }

    private fun stands() =
        compose.onAllNodesWithTag(node.tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()

    private fun bounds(tag: String): Rect =
        compose.onNodeWithTag(tag, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot

    private fun screenBottom(): Float = compose.onRoot().fetchSemanticsNode().boundsInRoot.bottom

    @Test
    fun threeDoorsInTheirOrderEachToItsPage() {
        show { LegalDoors(node) }
        val doors = listOf("imprint" to "Imprint", "privacy" to "Privacy Policy", "terms" to "Terms")
        doors.forEach { (door, words) ->
            compose.onNodeWithTag("signIn.legal.$door")
                .assertTextEquals(words)
                .assertHeightIsAtLeast(48.dp)
                .assertWidthIsAtLeast(48.dp)
                .performClick()
        }
        assertThat(doors.map { bounds("signIn.legal.${it.first}").left }).isInStrictOrder()
        assertThat(opened).containsExactlyElementsIn(LegalDoorPage.entries).inOrder()
    }

    @Test
    fun aSignedInReaderHasNoLineButOnAScreenOfTheSignedOut() {
        show(signedOut = false) {
            Column {
                LegalDoors(DataNode("wallet.legal"))
                LegalDoors(node, everyReader = true)
            }
        }
        assertThat(stands()).isTrue()
        assertThat(compose.onAllNodesWithTag("wallet.legal").fetchSemanticsNodes()).isEmpty()
    }

    @Test
    fun withNoHostNothingIsDrawn() {
        show(signedOut = null) { LegalDoors(node, everyReader = true) }
        assertThat(stands()).isFalse()
    }

    @Test
    fun aHeldLineRefusesAPress() {
        show { LegalDoors(node, held = true) }
        compose.onNodeWithTag("signIn.legal.terms").performClick()
        assertThat(opened).isEmpty()
    }

    @Test
    fun aPagesOwnDoorReturnsItToItsTopAndOpensNothing() {
        var returned = 0
        show { LegalDoors(node, here = LegalDoorPage.TERMS, onHere = { returned++ }) }
        compose.onNodeWithTag("signIn.legal.terms").assertIsSelected().performClick()
        assertThat(returned).isEqualTo(1)
        assertThat(opened).isEmpty()
    }

    @Composable
    private fun Page(content: Dp) = Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        Box(Modifier.fillMaxWidth().height(content).testTag("content"))
        LegalDoorsFoot(node)
    }

    @Test
    fun theFootStandsAtTheScreensBottomUnderAShortPage() {
        show { Page(200.dp) }
        assertThat(bounds(node.tag).bottom).isWithin(1f).of(screenBottom())
        assertThat(bounds("content").top).isEqualTo(0f)
    }

    @Test
    fun theFootEndsALongPageAndScrollsWithIt() {
        show { Page(2000.dp) }
        val content = compose.onNodeWithTag("content").fetchSemanticsNode().size.height
        assertThat(content.toFloat()).isWithin(1f).of(with(compose.density) { 2000.dp.toPx() })
        compose.onNodeWithTag("signIn.legal.terms").performScrollTo().assertIsDisplayed()
        assertThat(bounds(node.tag).bottom).isWithin(1f).of(screenBottom())
    }

    @Test
    fun aShortLazyListHasItAtTheBottomToo() {
        show {
            LazyColumn(Modifier.fillMaxSize(), verticalArrangement = legalDoorsArrangement(stand = true, 8.dp)) {
                items(2) { Box(Modifier.fillMaxWidth().height(100.dp).testTag("row$it")) }
                legalDoorsFoot(node, stand = true)
            }
        }
        val gap = with(compose.density) { 8.dp.toPx() }
        assertThat(bounds("row1").top - bounds("row0").bottom).isWithin(1f).of(gap)
        assertThat(bounds(node.tag).bottom).isWithin(1f).of(screenBottom())
    }
}
