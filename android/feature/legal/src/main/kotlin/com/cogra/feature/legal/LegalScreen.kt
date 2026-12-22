// TERMS and PRIVACY (design/designs/canonical/screens/Terms.jsx, Privacy.jsx;
// behavior/Terms.md, Privacy.md): a pinned header over one long text.

package com.cogra.feature.legal

import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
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

@Composable
fun LegalRoute(
    kind: LegalDocumentKind,
    onBack: () -> Unit,
    plainBack: Boolean = false,
    deletionBand: @Composable () -> Unit = {},
    viewModel: LegalViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val language = LocalConfiguration.current.locales[0].toLanguageTag()
    LaunchedEffect(kind, language) { viewModel.open(kind, language) }
    LegalScreen(
        kind = kind,
        state = state,
        onBack = onBack,
        onRetry = viewModel::onRetry,
        plainBack = plainBack,
        deletionBand = deletionBand,
    )
}

/** [plainBack]: `Back` from the join form's door, `Back to settings` otherwise (Terms.md, Privacy.md). */
@Composable
fun LegalScreen(
    kind: LegalDocumentKind,
    state: LegalUiState,
    onBack: () -> Unit,
    onRetry: () -> Unit,
    plainBack: Boolean = false,
    /** The deletion band under the header, while a confirmed deletion runs its grace. */
    deletionBand: @Composable () -> Unit = {},
) {
    val page = kind.page()
    Scaffold(
        modifier = Modifier.dataNodeSurface(),
        topBar = {
            Column {
                PageHeader(
                    title = stringResource(page.title),
                    onBack = onBack,
                    backContentDescription = stringResource(
                        if (plainBack) DesignR.string.page_header_back else R.string.legal_back_to_settings,
                    ),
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
                .verticalScroll(rememberScrollState())
                .dataNode(page.node / "text")
                .padding(start = Space.x6, end = Space.x6, top = Space.x2, bottom = Space.x8),
            verticalArrangement = Arrangement.spacedBy(Space.x3),
        ) {
            LegalBody(page, state, onRetry)
        }
    }
}

@Composable
private fun LegalBody(page: LegalPage, state: LegalUiState, onRetry: () -> Unit) {
    val late = rememberParticiple(state == LegalUiState.Loading)
    when (state) {
        LegalUiState.Loading -> if (late) LoadingState(testTag = "legal_loading")
        LegalUiState.Failed -> {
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
