package com.cogra.feature.home

import androidx.compose.runtime.Composable
import com.cogra.core.designsystem.v2.atom.LoadingState
import com.cogra.core.designsystem.v2.atom.PARTICIPLE_DELAY_MS
import com.cogra.core.designsystem.v2.atom.rememberWaitedPast

/**
 * The applicant's progress, not yet read: M3's ladder and nothing else
 * (design/readme.md "Loading"; EmptyState.prompt.md) — nothing under 200ms,
 * then `Loading…` in the slot the cards will take, never a spinner.
 *
 * The wait belongs to the read it stands for: this stands only while the
 * progress is unknown, so a read that starts again composes it anew and
 * times its own 200ms, never an older read's clock.
 */
@Composable
internal fun ApplicantChecking() {
    if (rememberWaitedPast(active = true, millis = PARTICIPLE_DELAY_MS)) LoadingState(testTag = "home_status_loading")
}
