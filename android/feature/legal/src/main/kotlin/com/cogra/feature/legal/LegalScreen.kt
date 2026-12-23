// TERMS and PRIVACY (design/designs/canonical/screens/Terms.jsx, Privacy.jsx;
// TermsAccept.jsx; behavior/Terms.md, Privacy.md, TermsAccept.md): a pinned
// header over one long text, and `Accept` at its end while a Terms version
// waits for the reader.

package com.cogra.feature.legal

import androidx.annotation.Keep
import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.withResumed
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.ErrorLine
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.dataNodeSurface
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.ButtonSize
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.LoadingState
import com.cogra.core.designsystem.v2.atom.PageHeader
import com.cogra.core.designsystem.v2.atom.rememberParticiple
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.core.designsystem.R as DesignR

/** What each document's page is called, by whom it is registered, and what it says when it cannot load. */
private enum class LegalPage(
    val node: DataNode,
    @param:StringRes val title: Int,
    @param:StringRes val fault: Int,
) {
    TERMS(DataNode("terms"), R.string.legal_terms_title, R.string.legal_terms_error),
    PRIVACY(DataNode("privacy"), R.string.legal_privacy_title, R.string.legal_privacy_error),
}

private fun LegalDocumentKind.page(): LegalPage = when (this) {
    LegalDocumentKind.TERMS -> LegalPage.TERMS
    LegalDocumentKind.PRIVACY_POLICY -> LegalPage.PRIVACY
}

/**
 * The doors these pages are opened from, each naming the surface the back arrow
 * returns to (Terms.md, Privacy.md, TermsAccept.md). A route carries it by name,
 * so a minifier must leave the class alone (Navigation, "Type safety").
 */
@Keep
enum class LegalDoor(@param:StringRes internal val back: Int) {
    SETTINGS(R.string.legal_back_to_settings),
    JOIN(DesignR.string.page_header_back),
    LEGAL_PAGE(DesignR.string.page_header_back),
}

/** [onAccepted] returns the reader to the [door] and says `Terms accepted.` there. */
@Composable
fun LegalRoute(
    kind: LegalDocumentKind,
    door: LegalDoor,
    webOrigin: String,
    onBack: () -> Unit,
    onOpenDocument: (LegalDocumentKind) -> Unit,
    onAccepted: () -> Unit = {},
    deletionBand: @Composable () -> Unit = {},
    viewModel: LegalViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val consent by viewModel.consent.collectAsStateWithLifecycle()
    val language = LocalConfiguration.current.locales[0].toLanguageTag()
    LaunchedEffect(kind, language) { viewModel.open(kind, language) }
    // A page on its way out is never resumed again, so an answer that lands
    // while Back plays out navigates nowhere: the reader has already returned.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val returnAccepted by rememberUpdatedState(onAccepted)
    LaunchedEffect(consent.accepted, lifecycle) {
        if (consent.accepted) {
            lifecycle.withResumed {
                viewModel.onReturning()
                returnAccepted()
            }
        }
    }
    LegalScreen(
        kind = kind,
        state = state,
        door = door,
        onBack = onBack,
        onRetry = viewModel::onRetry,
        consent = consent,
        onAccept = viewModel::onAccept,
        webOrigin = webOrigin,
        onLanguage = viewModel::onLanguage,
        onOpenDocument = onOpenDocument,
        deletionBand = deletionBand,
    )
}

@Composable
fun LegalScreen(
    kind: LegalDocumentKind,
    state: LegalUiState,
    door: LegalDoor,
    onBack: () -> Unit,
    onRetry: () -> Unit,
    consent: ConsentUiState = ConsentUiState(),
    onAccept: () -> Unit = {},
    /** The web app's own origin, by which a link in the text to one of these pages is known. */
    webOrigin: String = "",
    onLanguage: () -> Unit = {},
    onOpenDocument: (LegalDocumentKind) -> Unit = {},
    /** The deletion band under the header, while a confirmed deletion runs its grace. */
    deletionBand: @Composable () -> Unit = {},
) {
    val page = kind.page()
    // A newer version that took this one's place is read from its top
    // (jakob 2026-12-22); the same text keeps its place.
    val scroll = key((state as? LegalUiState.Ready)?.toAccept) { rememberScrollState() }
    Scaffold(
        modifier = Modifier.dataNodeSurface(),
        topBar = {
            Column {
                PageHeader(
                    title = stringResource(page.title),
                    onBack = onBack,
                    backContentDescription = stringResource(door.back),
                    node = page.node / "header",
                )
                deletionBand()
            }
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(scroll)
                .dataNode(page.node / "text")
                .padding(start = Space.x6, end = Space.x6, top = Space.x2, bottom = Space.x8),
            verticalArrangement = Arrangement.spacedBy(Space.x3),
        ) {
            LegalBody(page, state, onRetry)
            if (state is LegalUiState.Ready && state.toAccept != null) {
                TermsConsent(consent, onAccept, node = page.node / "text")
            }
        }
    }
}

@Composable
private fun LegalBody(page: LegalPage, state: LegalUiState, onRetry: () -> Unit) {
    val late = rememberParticiple(state == LegalUiState.Loading)
    when (state) {
        LegalUiState.Loading -> if (late) LoadingState(testTag = "legal_loading")
        is LegalUiState.Failed -> {
            ErrorLine(page.fault, "legal_error")
            CograButton(
                text = stringResource(R.string.legal_retry),
                onClick = onRetry,
                kind = ButtonKind.Outlined,
                size = ButtonSize.Compact,
                testTag = "legal_retry",
            )
        }
        is LegalUiState.Ready -> SelectionContainer { LegalMarkdown(state.text) }
    }
}

/**
 * `Accept` after the text's last paragraph, scrolling with it, so the reader
 * meets it having read down to it (TermsAccept.md:7). A press that did not go
 * through says why right above it and `Accept` stays, the retry; one on its way
 * refuses a second and reads `Accepting…` once its answer is late, never dimmed.
 */
@Composable
private fun TermsConsent(consent: ConsentUiState, onAccept: () -> Unit, node: DataNode) {
    val late = rememberParticiple(consent.sending)
    Column(
        // 32 under the text, as drawn: the page's own gap and this.
        modifier = Modifier.padding(top = Space.x5),
        verticalArrangement = Arrangement.spacedBy(Space.x2),
    ) {
        consent.fault?.let { ErrorLine(it.line(), (node / "fault").tag) }
        CograButton(
            text = stringResource(if (late) R.string.legal_accepting else R.string.legal_accept),
            onClick = { if (!consent.sending) onAccept() },
            modifier = Modifier.fillMaxWidth(),
            testTag = (node / "consent").tag,
            drawnBox = true,
        )
    }
}

@StringRes
private fun ConsentFault.line(): Int = when (this) {
    ConsentFault.NO_ANSWER -> R.string.legal_accept_not_sent
    ConsentFault.NOT_THROUGH -> R.string.legal_accept_not_through
    ConsentFault.RATE_LIMITED -> DesignR.string.limit_reached_for_now
}
