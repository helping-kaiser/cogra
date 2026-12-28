// TERMS, PRIVACY and IMPRINT (design/designs/canonical/screens/Terms.jsx,
// Privacy.jsx, Imprint.jsx, TermsAccept.jsx; behavior/Terms.md, Privacy.md,
// Imprint.md, TermsAccept.md): a pinned header over one long text, `Accept` at
// its end while a Terms version waits for the reader, and the line of doors
// under it for one who is signed out.

package com.cogra.feature.legal

import androidx.annotation.Keep
import androidx.annotation.StringRes
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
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
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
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
import com.cogra.core.designsystem.v2.atom.LegalDoorPage
import com.cogra.core.designsystem.v2.atom.LegalDoorsFoot
import com.cogra.core.designsystem.v2.atom.LoadingState
import com.cogra.core.designsystem.v2.atom.PageHeader
import com.cogra.core.designsystem.v2.atom.rememberParticiple
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalText
import kotlinx.coroutines.launch
import com.cogra.core.designsystem.R as DesignR

/** What each document's page is called, by whom it is registered, and what it says when it cannot load. */
private enum class LegalPage(
    val node: DataNode,
    @param:StringRes val title: Int,
    @param:StringRes val fault: Int,
    /** Its own door on the line under it. */
    val door: LegalDoorPage,
) {
    TERMS(DataNode("terms"), R.string.legal_terms_title, R.string.legal_terms_error, LegalDoorPage.TERMS),
    PRIVACY(DataNode("privacy"), R.string.legal_privacy_title, R.string.legal_privacy_error, LegalDoorPage.PRIVACY),
    IMPRINT(DataNode("imprint"), R.string.legal_imprint_title, R.string.legal_imprint_error, LegalDoorPage.IMPRINT),
}

private fun LegalDocumentKind.page(): LegalPage = when (this) {
    LegalDocumentKind.TERMS -> LegalPage.TERMS
    LegalDocumentKind.PRIVACY_POLICY -> LegalPage.PRIVACY
    LegalDocumentKind.IMPRINT -> LegalPage.IMPRINT
}

/**
 * The doors these pages are opened from, each naming the surface the back arrow
 * returns to (Terms.md, Privacy.md, Imprint.md, TermsAccept.md). A route carries it by name,
 * so a minifier must leave the class alone (Navigation, "Type safety").
 */
@Keep
enum class LegalDoor(@param:StringRes internal val back: Int) {
    SETTINGS(R.string.legal_back_to_settings),

    /** The join form, and every legal page further on of the trip that began there ([onward]). */
    JOIN(DesignR.string.page_header_back),
    LEGAL_PAGE(DesignR.string.page_header_back),
    FOOT_LINE(DesignR.string.page_header_back),
    ;

    /**
     * The door a legal page opened through this one opens the next through: the
     * join form's trip stays the form's, so its Terms never ask for `Accept`,
     * whoever is signed in behind it (Terms.md:83, Privacy.md:85, Imprint.md:53).
     */
    val onward: LegalDoor get() = if (this == JOIN) JOIN else LEGAL_PAGE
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
    LaunchedEffect(kind, language, door) {
        viewModel.open(kind, language, versionInForce = door == LegalDoor.JOIN)
    }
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
    val ready = state as? LegalUiState.Ready
    // A newer version that took this one's place is read from its top
    // (jakob 2026-12-22); the same text keeps its place, in either language.
    val swaps = ready?.swaps ?: 0
    val scroll = key(swaps) { rememberScrollState() }
    val open by rememberUpdatedState(onOpenDocument)
    Scaffold(
        modifier = Modifier.dataNodeSurface(),
        topBar = {
            Column {
                val title = remember { FocusRequester() }
                PageHeader(
                    title = stringResource(page.title),
                    onBack = onBack,
                    backContentDescription = stringResource(door.back),
                    node = page.node / "header",
                    titleFocus = title,
                )
                deletionBand()
                NewerTextFocus(swaps, title)
            }
        },
    ) { padding ->
        val body = Modifier.fillMaxSize().padding(padding)
        when (state) {
            LegalUiState.Loading -> LegalWait(page, body)
            is LegalUiState.Together -> LegalTexts(
                texts = state.texts,
                page = page,
                links = remember(kind, webOrigin) { LegalLinks(kind, webOrigin) { open(it) } },
                scroll = scroll,
                modifier = body,
            )
            is LegalUiState.Failed -> LegalFault(page, state, onRetry, body)
            is LegalUiState.Ready -> LegalPageText(
                kind = kind,
                state = state,
                links = remember(kind, webOrigin) { LegalLinks(kind, webOrigin) { open(it) } },
                scroll = scroll,
                consent = consent,
                onAccept = onAccept,
                onLanguage = onLanguage,
                modifier = body,
            )
        }
    }
}

/** The scrolled text, with `Accept` at its end while its version waits for the reader. */
@Composable
private fun LegalPageText(
    kind: LegalDocumentKind,
    state: LegalUiState.Ready,
    links: LegalLinks,
    scroll: ScrollState,
    consent: ConsentUiState,
    onAccept: () -> Unit,
    onLanguage: () -> Unit,
    modifier: Modifier,
) {
    val page = kind.page()
    val node = page.node / "text"
    val places = remember { LegalPlaces() }
    // Folded when a text opens, and for a newer one again; the other language keeps it as it is.
    var contentsOpen by key(state.swaps) { rememberSaveable { mutableStateOf(false) } }
    LegalColumn(page, scroll, modifier, places.text().dataNode(node)) {
        SelectionContainer {
            LegalMarkdown(
                text = state.text,
                node = node,
                links = links,
                places = places,
                contentsOpen = contentsOpen,
                onContents = { contentsOpen = !contentsOpen },
                language = state.other?.let { { LegalLanguageLine(it, onLanguage, node / "language") } },
            )
        }
        if (state.toAccept != null) TermsConsent(consent, onAccept, node)
    }
    places.Jumps(scroll)
}

/** The Imprint's two texts as one: the German, the English after it, counted through both (Imprint.md:7, :11). */
@Composable
private fun LegalTexts(
    texts: List<LegalText>,
    page: LegalPage,
    links: LegalLinks,
    scroll: ScrollState,
    modifier: Modifier,
) {
    val node = page.node / "text"
    val places = remember { LegalPlaces() }
    LegalColumn(page, scroll, modifier, places.text().dataNode(node)) {
        SelectionContainer {
            Column(verticalArrangement = Arrangement.spacedBy(Space.x6)) {
                texts.forEachIndexed { index, text ->
                    LegalMarkdown(
                        text = text,
                        node = node,
                        links = links,
                        places = places,
                        contents = false,
                        above = texts.getOrNull(index - 1),
                    )
                }
            }
        }
    }
    places.Jumps(scroll)
}

/**
 * What stands under the header, scrolling, and the line of doors under that
 * (Terms.md:61, Privacy.md:65, Imprint.md:25). The page's own door returns it to its top.
 */
@Composable
private fun LegalColumn(
    page: LegalPage,
    scroll: ScrollState,
    modifier: Modifier,
    parts: Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    val scope = rememberCoroutineScope()
    Column(modifier.verticalScroll(scroll)) {
        Column(
            modifier = parts.padding(start = Space.x6, end = Space.x6, top = Space.x2, bottom = Space.x8),
            verticalArrangement = Arrangement.spacedBy(Space.x6),
            content = content,
        )
        LegalDoorsFoot(
            node = page.node / "legal",
            modifier = Modifier.padding(start = Space.x6, end = Space.x6, bottom = Space.x8),
            here = page.door,
            onHere = { scope.launch { scroll.animateScrollTo(0) } },
            top = 0.dp,
        )
    }
}

/**
 * The focus goes to the title once a newer text took the older one's place, so
 * a screen reader says where the reader now is (TermsAccept.md:51). [swaps] is
 * remembered with the page: coming back to it moves no focus.
 */
@Composable
private fun NewerTextFocus(swaps: Int, title: FocusRequester) {
    var seen by rememberSaveable { mutableIntStateOf(swaps) }
    LaunchedEffect(swaps) {
        if (swaps > seen) title.requestFocus()
        seen = swaps
    }
}

/** One word where the text will stand, and none for an answer that is quick (Terms.md:21). */
@Composable
private fun LegalWait(page: LegalPage, modifier: Modifier, late: Boolean = rememberParticiple(true)) {
    LegalColumn(page, rememberScrollState(), modifier, Modifier) {
        if (late) LoadingState(testTag = (page.node / "loading").tag)
    }
}

/**
 * Why the text is not here, over the way to ask again. It scrolls, for the
 * largest type. A press of `Retry` leaves it standing until the read is late,
 * and the one word then stands in its place (Terms.md:85, Privacy.md:87, Imprint.md:55).
 */
@Composable
private fun LegalFault(page: LegalPage, state: LegalUiState.Failed, onRetry: () -> Unit, modifier: Modifier) {
    if (rememberParticiple(state.reading)) {
        LegalWait(page, modifier, late = true)
        return
    }
    LegalColumn(page, rememberScrollState(), modifier, Modifier.dataNode(page.node / "fault")) {
        Column(Modifier.padding(top = Space.x2), verticalArrangement = Arrangement.spacedBy(Space.x3)) {
            val line = when (state.fault) {
                ReadFault.NO_SERVER -> page.fault
                ReadFault.NOT_THROUGH -> R.string.legal_not_through
            }
            ErrorLine(line, "legal_error")
            CograButton(
                text = stringResource(R.string.legal_retry),
                onClick = onRetry,
                kind = ButtonKind.Outlined,
                size = ButtonSize.Compact,
                testTag = (page.node / "fault" / "retry").tag,
            )
        }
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
        modifier = Modifier.padding(top = Space.x2),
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
    ConsentFault.NOT_THROUGH -> R.string.legal_not_through
    ConsentFault.RATE_LIMITED -> DesignR.string.limit_reached_for_now
}
