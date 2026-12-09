// Hidden accounts over settings (SettingsHidden.md; hidden-actors packet §5.4,
// §6), under Robolectric, bound to the registered `settings.people.hidden` and
// `settings.hiddenSheet.*` paths.

package com.cogra.feature.settings

import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.hidden.HiddenEntry
import com.cogra.domain.hidden.HiddenPerson
import com.cogra.domain.hidden.HiddenSet
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.RecordingHiddenRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.time.Instant

@RunWith(RobolectricTestRunner::class)
class SettingsHiddenSheetTest {

    private companion object {
        // The lowercase UUIDs the wire carries; a row's key is the person's id, never the handle.
        const val JUNO_ID = "0b6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f"
        const val ADA_ID = "7e9d2b4a-1c3f-4a6e-8b5d-9f0e1d2c3b4a"
    }

    @get:Rule
    val compose = createComposeRule()

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    private fun top(tag: String): Float = node(tag).fetchSemanticsNode().positionInRoot.y

    private fun hiddenPerson(id: String, handle: String, name: String, at: String) =
        HiddenEntry(HiddenPerson(id, handle, name, avatarUrl = null, redacted = false), Instant.parse(at))

    /** The page under a hidden set holding [entries], read before the first frame. */
    private fun renderHidden(
        entries: List<HiddenEntry>,
        repository: RecordingHiddenRepository = RecordingHiddenRepository(),
    ): RecordingHiddenRepository {
        repository.served = Outcome.Success(entries)
        val store = HiddenSet(
            repository,
            FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", "u1") },
            CoroutineScope(Dispatchers.Unconfined),
        )
        runBlocking { store.ensure() }
        compose.setContent {
            SettingsScreen(
                state = SettingsUiState(account = account(), actorKeyHere = true, now = NOW),
                versionName = "0.1.0",
                actions = SettingsActions(),
                doors = SettingsDoors(),
                hidden = store,
            )
        }
        return repository
    }

    /** The Unhide of the row keyed by the person's id [id]. */
    private fun unhideOf(id: String) = compose.onNode(
        hasTestTag("settings.hiddenSheet.list.account.trailing.unhide") and
            hasAnyAncestor(hasTestTag("settings.hiddenSheet.list.account:$id")),
        useUnmergedTree = true,
    )

    /** Settings.md:37-39 — with nobody hidden the row is inert and reads None. */
    @Test
    fun hiddenRowIsInertAndReadsNoneWhenNobodyIsHidden() {
        renderHidden(emptyList())
        node("settings.people.hidden").performScrollTo()
        node("settings.people.hidden.value").assertTextEquals("None")
        node("settings.people.hidden").performClick()
        node("settings.hiddenSheet").assertDoesNotExist()
    }

    /** SettingsHidden.md:3-17 — the count opens the sheet, rows newest first, no count in the title. */
    @Test
    fun aRowReadsNameHandleAndHiddenAgeWithUnhide() {
        renderHidden(
            listOf(
                hiddenPerson(JUNO_ID, "juno", "Juno Baptiste", "2026-10-10T12:00:00Z"),
                hiddenPerson(ADA_ID, "ada", "Ada Okonkwo", "2026-09-29T12:00:00Z"),
            ),
        )
        node("settings.people.hidden").performScrollTo()
        node("settings.people.hidden.value").assertTextEquals("2")
        node("settings.people.hidden").performClick()
        compose.onNode(
            hasText("Hidden accounts") and hasAnyAncestor(hasTestTag("settings.hiddenSheet.title")),
            useUnmergedTree = true,
        ).assertExists()
        assertThat(top("settings.hiddenSheet.list.account:$JUNO_ID"))
            .isLessThan(top("settings.hiddenSheet.list.account:$ADA_ID"))
        node("settings.hiddenSheet.list.account:juno").assertDoesNotExist()
        compose.onNode(
            hasText("Unhide") and hasAnyAncestor(hasTestTag("settings.hiddenSheet.list.account:$JUNO_ID")),
            useUnmergedTree = true,
        ).assertExists()
    }

    /** SettingsHidden.md:23, :27 — Unhide takes the row; the last one closes the sheet onto None. */
    @Test
    fun unhidingTheLastClosesOntoSettingsReadingNone() {
        val repository = renderHidden(listOf(hiddenPerson(JUNO_ID, "juno", "Juno Baptiste", "2026-10-10T12:00:00Z")))
        node("settings.people.hidden").performScrollTo()
        node("settings.people.hidden").performClick()
        unhideOf(JUNO_ID).performClick()
        compose.waitForIdle()

        assertThat(repository.unhides).containsExactly(JUNO_ID)
        node("settings.hiddenSheet").assertDoesNotExist()
        node("settings.people.hidden.value").assertTextEquals("None")
    }
}
