package com.cogra.feature.profile.avatar

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.domain.media.CropWindow

/**
 * The profile-picture flow's route: the picked URI in, a signed change out
 * — or, opened from the edit form, the framed picture out.
 *
 * The pick happens before this destination, so the flow opens straight on
 * the crop, which is the first thing it has anything to draw. Its Next has
 * two outcomes (AvatarCrop.md): off the avatar's change badge it opens the
 * picture's own seal; opened from Change picture on the edit form
 * ([onFramed] given) it hands the framing back to that form, whose one seal
 * signs the picture with the fields — nothing is uploaded or signed here.
 */
@Composable
fun AvatarFlowRoute(
    uri: String,
    onSigned: () -> Unit,
    onLeave: () -> Unit,
    onFramed: ((CropWindow?) -> Unit)? = null,
    /** The seal's key-absent notice opens the app's restore route (AvatarSeal.md:53). */
    onRestoreKey: () -> Unit = {},
    /** The seal's bug notice `Report a problem`: the report opens over the seal. */
    onReportProblem: () -> Unit = {},
    viewModel: AvatarFlowViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()

    LaunchedEffect(uri) {
        viewModel.onPicked(uri)
    }

    // Only the badge's crop opens the picture's own seal, so only it holds
    // while the last change settles; the edit's crop just returns the framing.
    // A press refused because one change is in flight lands back on the crop
    // holding (ProfileEditSeal.md:91), which asks after it again.
    val fromEdit = onFramed != null
    LaunchedEffect(fromEdit, state.settling) {
        if (!fromEdit) viewModel.watchSettling()
    }

    LaunchedEffect(state.saved) {
        if (state.saved) {
            viewModel.onSavedConsumed()
            onSigned()
        }
    }

    // AvatarSeal.md:93: an expiry on the open seal closes it as Close does, the
    // feed carrying `Your profile change didn't land`; never the saved snackbar.
    LaunchedEffect(state.expired) {
        if (state.expired) {
            viewModel.onExpiredConsumed()
            viewModel.seal.onLeave()
            onLeave()
        }
    }

    AvatarFlowScreen(
        state = state,
        fromEdit = fromEdit,
        onNext = {
            if (onFramed != null) onFramed(state.crop?.window) else viewModel.onNext()
        },
        // The arrow steps a stage; from the first there is nowhere to step
        // to, and the gesture leaves — the draft here is only the pick. From
        // the press it closes the seal, and the change goes on (AvatarSeal.md:65).
        onBack = { if (!viewModel.onBack()) onLeave() },
        onLeave = {
            viewModel.seal.onLeave()
            onLeave()
        },
        onCropCommitted = viewModel::onCropCommitted,
        onSign = viewModel.seal::onSign,
        onRetryUpload = viewModel.seal::onRetryUpload,
        onNotNow = viewModel.seal::onNotNow,
        onRestoreKey = onRestoreKey,
        onReport = onReportProblem,
    )
}
