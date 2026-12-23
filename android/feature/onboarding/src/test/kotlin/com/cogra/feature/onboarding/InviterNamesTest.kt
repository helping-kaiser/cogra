// THE INVITER'S HANDLE IS ONE UNIT on the intro's vouch card
// (design/readme.md §13, case 3: the intro's lines).

package com.cogra.feature.onboarding

import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import com.cogra.core.designsystem.NameUnits
import com.cogra.domain.ActorRef
import com.cogra.feature.onboarding.intro.IntroCard
import com.cogra.feature.onboarding.intro.IntroScreen
import com.cogra.feature.onboarding.intro.IntroUiState
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class InviterNamesTest {

    @get:Rule
    val compose = createComposeRule()

    private fun units(tag: String): List<String> =
        compose.onNodeWithTag(tag, useUnmergedTree = true).fetchSemanticsNode().config.getOrNull(NameUnits).orEmpty()

    @Test
    fun theIntrosVouchCardHoldsTheInvitersHandle() {
        val state = IntroUiState(card = IntroCard.Vouch, inviter = ActorRef("u2", HANDLE, NAME))
        compose.setContent { IntroScreen(state = state, onSkip = {}, onNext = {}) }
        assertThat(units("onboarding.body")).containsExactly("@$HANDLE", "@$HANDLE's").inOrder()
    }

    private companion object {
        const val NAME = "Maximiliana Featherstonehaugh Okonkwo"
        val HANDLE = "w".repeat(30)
    }
}
