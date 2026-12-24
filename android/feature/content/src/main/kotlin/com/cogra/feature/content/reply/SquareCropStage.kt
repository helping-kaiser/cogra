package com.cogra.feature.content.reply

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.ui.Modifier
import com.cogra.domain.media.CropSpec

/** One picture handed to the comment's square crop. */
@Immutable
data class SquareCropPicture(
    val id: String,
    val uri: String,
    val sourceRatio: Float?,
    val crop: CropSpec? = null,
)

/** What the crop hands back for one picture. */
@Immutable
data class SquareFraming(val id: String, val crop: CropSpec, val reframed: Boolean)

/** The comment's square crop (`ReplyCrop`), not built yet. */
@Suppress("UnusedParameter")
@Composable
internal fun SquareCropStage(
    pictures: List<SquareCropPicture>,
    title: String,
    backLabel: String,
    leaveLabel: String,
    onBack: () -> Unit,
    onLeave: () -> Unit,
    onNext: (List<SquareFraming>) -> Unit,
    modifier: Modifier = Modifier,
    first: Int = 0,
) {
    Column(modifier.fillMaxSize()) {}
}
