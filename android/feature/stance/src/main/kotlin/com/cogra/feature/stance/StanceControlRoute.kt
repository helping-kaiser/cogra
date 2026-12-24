// The thin route that binds the design system's stance control to its
// state holder (android/CLAUDE.md "Stateless screens"). Host surfaces —
// post cards, comments, profiles — drop this in and pass the target.

package com.cogra.feature.stance

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.EmptySignPrompt
import com.cogra.core.designsystem.KeptFace
import com.cogra.core.designsystem.LocalGuestGate
import com.cogra.core.designsystem.LocalOnOpenKeptPicks
import com.cogra.core.designsystem.LocalSnackbarHostState
import com.cogra.core.designsystem.SeverancePrompt
import com.cogra.core.designsystem.StanceAxes
import com.cogra.core.designsystem.StanceControl
import com.cogra.core.designsystem.StanceControlState
import com.cogra.core.designsystem.StanceInputSurface
import com.cogra.core.designsystem.StanceLanding
import com.cogra.core.designsystem.StancePadMode
import com.cogra.core.designsystem.StancePadVariant
import com.cogra.core.designsystem.StancePoint
import com.cogra.core.designsystem.StanceZeroWords
import com.cogra.core.designsystem.v2.token.StateTokens
import com.cogra.domain.stance.KeptFamily
import com.cogra.domain.stance.KeptPick
import com.cogra.domain.stance.StanceInputMode
import com.cogra.domain.stance.StancePair
import com.cogra.domain.stance.StanceTarget
import com.cogra.domain.stance.isEmptySign
import com.cogra.domain.stance.keptFor
import kotlinx.coroutines.launch

/**
 * The stance control for one [target]. The view model is scoped to the
 * destination, so every control on a screen shares one holder and one
 * map of per-target state.
 *
 * [onRequireAccount] is the guest gate: non-null means the reader is
 * signed out, and every gesture that would stage a priced act raises it
 * instead — ask, never bounce (design.md §6). It defaults to the shell's
 * own ([LocalGuestGate]), so a card host need not thread it. The FACE is
 * not gated: a guest's face wears the borrowed view's own stance, read-only,
 * and the hollow face where that view holds none (FeedBare.md:7,
 * GuestGate.md:11); what a guest must not reach is the signing, not the page.
 */
@Composable
fun StanceControlRoute(
    target: StanceTarget,
    testTagPrefix: String,
    modifier: Modifier = Modifier,
    axes: StanceAxes = StanceAxes.Opinion,
    /**
     * The family's words for reaching zero — every kind but a topic
     * severs; a topic disconnects (jakob's I2 ruling, copy-voice.md "the
     * topic disconnects").
     */
    zeroWords: StanceZeroWords = StanceZeroWords.Severed,
    targetLabel: String? = null,
    wide: Boolean = false,
    onRequireAccount: (() -> Unit)? = LocalGuestGate.current,
    /** The control's data-node on a registered screen; see [StanceControl]. */
    node: DataNode? = null,
    /** The pad opened as something in particular (the vouch-back); see [StancePadVariant]. */
    variant: StancePadVariant? = null,
    /** A plain pad's registered node (`tagPage.actionRow.stance.pad`); see [StanceControl]. */
    padNode: DataNode? = null,
    /**
     * The host is the opening gesture (the vouch card's `Vouch back`): the
     * pad opens with the route, no resting target is drawn, and
     * [onPadClosed] hears it close with nothing taken.
     */
    padOnly: Boolean = false,
    onPadClosed: (() -> Unit)? = null,
    /**
     * A signing on [target] was taken — by Set or by the hold. The host
     * routes on (the ceremony), so the control's own confirmation does not
     * also answer: the ceremony replaces it (VouchBackPad.md:33).
     */
    onTaken: (() -> Unit)? = null,
    /** The vouch card's empty face is a line face in this ink; see [StanceControl]. */
    lineFaceInk: Color? = null,
    /** The stream's dress; see [StanceControl]. */
    overMedia: Boolean = false,
    /**
     * The opinion vouches its target in (approving, a vouch asked for): an
     * empty sign's ask warns that they start out cut off, and `Set it anyway`
     * still vouches them in. See [StanceControl].
     */
    vouchesIn: Boolean = false,
    viewModel: StanceViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val guest by viewModel.guest.collectAsStateWithLifecycle()
    KeptEffects(target, variant, state.reviewFrom, viewModel)
    val lends = isLent(onRequireAccount, variant, padOnly)
    ObserveEffect(target, onRequireAccount, lends, viewModel)
    // Leaving the screen dismisses the pad and stages nothing
    // (design.md §8.3). The pad is a popup — its own window, drawn over
    // whatever the app navigates to — and the holder outlives the
    // composition, so without this a pad left open bleeds over the next
    // destination and is still open on the way back. The lifecycle here
    // is the destination's own back-stack entry, so this fires when the
    // screen is covered, not when a card scrolls out of view.
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) {
        viewModel.onDismissPad(target)
    }
    val entry = state.targets[target] ?: TargetStance()
    if (padOnly) {
        LaunchedEffect(target) { viewModel.onOpenPad(target) }
        // Closed once it has been open: Cancel, the wash, or a taken
        // signing — the host stops drawing the pad either way.
        var opened by remember(target) { mutableStateOf(false) }
        LaunchedEffect(entry.pad) {
            if (entry.pad != PadMode.CLOSED) {
                opened = true
            } else if (opened) {
                onPadClosed?.invoke()
            }
        }
    }
    if (onTaken != null) TakenEffect(entry.taken, target, viewModel, onTaken)
    // AN APPLICANT'S FACE IS LOCKED, NOT GONE ([rememberGate]); a [variant]'s pad stays open.
    val gate = rememberGate(onRequireAccount, locked = state.applicant && variant == null)
    val controlState = if (lends) guest.toControlState(target) else state.controlStateOf(target, entry)
    StanceControl(
        state = if (onTaken != null) controlState.copy(confirmation = null) else controlState,
        // Every gesture that ENTERS the ceremony, so a guest meets the
        // gate at the first touch rather than inside a pad whose Set
        // button can only fail — bounced by a longer road is still
        // bounced. The tap and the hold each raise it, as a tap raises it
        // (`VouchAsk`: "press and hold … GIVEN a guest -> the guest gate
        // rises"). Picking and dismissing are left alone: neither is
        // reachable without the tap first.
        onHoldDefault = gate ?: { viewModel.onHoldDefault(target) },
        onOpenPad = gate ?: { viewModel.onOpenPad(target) },
        onPick = { viewModel.onPick(target, it.toPair()) },
        onCommit = { viewModel.onCommit(target) },
        onDismissPad = { viewModel.onDismissPad(target) },
        onOpenAlternates = gate ?: { viewModel.onOpenAlternates(target) },
        onOpenSeverance = { viewModel.onOpenSeverance(target) },
        onConfirmSeverance = { viewModel.onConfirmSeverance(target) },
        onDismissSeverance = { viewModel.onDismissSeverance(target) },
        onConfirmationShown = { viewModel.onConfirmationShown(target) },
        testTagPrefix = testTagPrefix,
        modifier = if (gate != null && onRequireAccount == null) modifier.alpha(StateTokens.DISABLED) else modifier,
        axes = axes,
        zeroWords = zeroWords,
        targetLabel = targetLabel,
        wide = wide,
        node = node,
        variant = variant,
        padNode = padNode,
        padOnly = padOnly,
        lineFaceInk = lineFaceInk,
        overMedia = overMedia,
        onConfirmEmptySign = { viewModel.onConfirmEmptySign(target) },
        onDismissEmptySign = { viewModel.onDismissEmptySign(target) },
        vouchesIn = vouchesIn,
        onRetrySigning = { viewModel.onRetrySigning(target) },
        onKeepPending = { viewModel.onKeepPending(target) },
    )
}

/**
 * A GUEST'S OPINION FACE IS LENT (FeedBare.md:7): the borrowed view's own —
 * never a vouch-back's or an approval's pad (a [variant]) nor a pad-only host:
 * those are the reader's own acts, never the view's.
 */
private fun isLent(onRequireAccount: (() -> Unit)?, variant: StancePadVariant?, padOnly: Boolean): Boolean =
    onRequireAccount != null && variant == null && !padOnly

/**
 * What the control reads, once per target and reader: a reader with a session
 * their own standing; a guest — who has no bundle, and asking for one costs a
 * refused round trip and the guard's wasted refresh per control — the
 * borrowed view's ([isLent]); a gated face that is not lent, nothing.
 */
@Composable
private fun ObserveEffect(
    target: StanceTarget,
    onRequireAccount: (() -> Unit)?,
    lends: Boolean,
    viewModel: StanceViewModel,
) {
    LaunchedEffect(target, onRequireAccount) {
        when {
            onRequireAccount == null -> viewModel.observe(target)
            lends -> viewModel.observeAsGuest(target)
        }
    }
}

/** A reader's own control for [target], from the holder's state. */
private fun StanceUiState.controlStateOf(target: StanceTarget, entry: TargetStance) = entry.toControlState(
    coaching = coachingTarget == target,
    inputMode = inputMode,
    borrowed = borrowed,
    keyAbsent = keyAbsent,
    kept = kept.keptFor(target, entry.family),
    settling = target in settling,
)

/**
 * THE KEPT PICK'S WIRING for one control: what a pick kept here signs as —
 * the vouch-back's pad keeps a vouch-back, every other control a plain pick
 * (KeptPicksReview.md:9) — the key re-read on the way back from a restore
 * (PadPending.md:15), and the review a kept face opens (PadPendingReview.md:11).
 */
@Composable
private fun KeptEffects(
    target: StanceTarget,
    variant: StancePadVariant?,
    reviewFrom: StanceTarget?,
    viewModel: StanceViewModel,
) {
    val family = if (variant != null) KeptFamily.VOUCH_BACK else KeptFamily.OPINION
    LaunchedEffect(target, family) { viewModel.setFamily(target, family) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { viewModel.onResume() }
    val openKeptPicks = LocalOnOpenKeptPicks.current
    LaunchedEffect(reviewFrom) {
        if (reviewFrom == target) {
            viewModel.onReviewOpened()
            openKeptPicks?.invoke()
        }
    }
}

/**
 * A host that routes on a taken signing (the vouch-back's ceremony) consumes
 * the one-shot here, and the control's own confirmation with it: the
 * ceremony replaces it (VouchBackPad.md:33).
 */
@Composable
private fun TakenEffect(taken: Boolean, target: StanceTarget, viewModel: StanceViewModel, onTaken: () -> Unit) {
    LaunchedEffect(taken) {
        if (taken) {
            viewModel.onTakenShown(target)
            viewModel.onConfirmationShown(target)
            onTaken()
        }
    }
}

private fun StanceInputMode.toSurface(): StanceInputSurface = when (this) {
    StanceInputMode.PAD -> StanceInputSurface.PAD
    StanceInputMode.SLIDERS -> StanceInputSurface.SLIDERS
    StanceInputMode.ENTRY -> StanceInputSurface.ENTRY
}

internal fun TargetStance.toControlState(
    coaching: Boolean,
    inputMode: StanceInputMode,
    borrowed: Boolean = false,
    keyAbsent: Boolean = false,
    kept: KeptPick? = null,
    settling: Boolean = false,
) = StanceControlState(
    pick = pick.toPoint(),
    pad = when (pad) {
        PadMode.CLOSED -> StancePadMode.CLOSED
        PadMode.STICKY -> StancePadMode.STICKY
        PadMode.ALTERNATES -> StancePadMode.ALTERNATES
    },
    standing = standing?.toPoint(),
    severed = standingSevered,
    landing = landing?.let {
        StanceLanding(
            net = it.net.toPoint(),
            inertDirected = it.inertDirected,
            inertInterest = it.inertInterest,
            severance = it.severance,
            // The trigger split's own reading (`isEmptySign`): the landing
            // routes the line exactly as Set routes the ask.
            // Once the pick is taken, as it read before the sums moved.
            empty = landedEmpty ?: isEmptySign(it, standingRecords, standingSevered),
        )
    },
    busy = busy,
    failed = failed,
    refused = refused,
    needsKey = needsKey,
    inputMode = inputMode.toSurface(),
    severance = severance?.let {
        SeverancePrompt(
            standing = it.quote.standing.toPoint(),
            raw = it.quote.raw.toPoint(),
            // The pick route signs exactly one record, the pick (P5).
            records = if (it.fromPick) 1 else it.quote.records,
            alreadySevered = it.quote.alreadySevered,
            fromPick = it.fromPick,
            working = it.working,
            failed = it.failed,
            refused = it.refused,
            pick = it.pick?.toPoint(),
            bundleRecords = it.quote.bundleRecords,
            writeRule = it.writeRule,
        )
    },
    emptySign = emptySign?.let {
        EmptySignPrompt(
            working = it.working,
            failed = it.failed,
            refused = it.refused,
            writeRule = it.writeRule,
        )
    },
    coaching = coaching,
    confirmation = confirmation?.toPoint(),
    walkedBack = walkedBack,
    borrowed = borrowed,
    writeRule = writeRule,
    keyAbsent = keyAbsent,
    // A kept vouch-back or approval with the key back signs through its own
    // pad, holding the pick, and wears no waiting line (VouchBackPad.md:49);
    // a kept plain pick waits on the review once the key is here (PadPendingReview.md).
    kept = kept?.takeIf { keyAbsent || it.family == KeptFamily.OPINION }?.let {
        KeptFace(pick = it.pick.toPoint(), review = !keyAbsent)
    },
    settling = settling && kept == null,
)

/**
 * A GUEST'S RESTING FACE (FeedBare.md:7, :9): the borrowed view's own stance
 * through the same readout a member's own uses — read-only, so nothing else
 * of a member's control rides it (no pad, no kept pick, no landing). Until
 * the view is named the face stays hollow and speaks as today's: a held face
 * nobody owns would read as the reader's own.
 */
internal fun GuestFaces.toControlState(target: StanceTarget): StanceControlState {
    val handle = vantage ?: return StanceControlState()
    val face = faces[target]
    return StanceControlState(
        standing = face?.resting?.toPoint(),
        severed = face?.severed == true,
        vantage = handle,
    )
}

internal fun StancePair.toPoint() = StancePoint(pDirected, pInterest)

internal fun StancePoint.toPair() = StancePair(directed, interest)

/**
 * AN APPLICANT'S FACE IS LOCKED, NOT GONE (ApplicantFeed.md:43-53,
 * ProfileOther.md:45-49; copy-voice *The applicant-foot family*; PR-103): the
 * disabled opacity, still tappable, and the tap and the hold each say what
 * unlocks it — nothing blooms, nothing is signed, staged or kept. The vouch
 * flow's pads (a `variant`) are the application's own and stay open.
 *
 * What a gesture that would enter the ceremony meets instead, or null for the
 * ceremony itself: a guest's gate first, then — on a [locked] face — the
 * applicant's answer, `You can give your opinion once you're in.`, on the host
 * the signing's confirmation reads ([LocalSnackbarHostState]): the shell's, or
 * a sheet's own.
 */
@Composable
private fun rememberGate(onRequireAccount: (() -> Unit)?, locked: Boolean): (() -> Unit)? {
    val host = LocalSnackbarHostState.current
    val scope = rememberCoroutineScope()
    val line = stringResource(R.string.stance_opinion_locked)
    val answer: () -> Unit = { scope.launch { host?.showSnackbar(line) } }
    return onRequireAccount ?: answer.takeIf { locked }
}
