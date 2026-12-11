// THE `Didn't sign` PAGE'S SHELL (`DidntSign.jsx`; DidntSign.md:49, :51): the
// header the feed's door opens onto, `Didn't sign` with its back arrow, and
// the page's empty state, `Nothing here yet.`. Its rows and their Retry are
// the next bite (A-DS2); until then the page reads its drawn empty state, and
// no feeder writes a row yet, so the door never stands over it.
//
// The twin is `KeptPicksReview` (`DidntSign.jsx`): its header and its spacing.

package com.cogra.feature.content.didntsign

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNodeSurface
import com.cogra.core.designsystem.v2.atom.EmptyState
import com.cogra.core.designsystem.v2.atom.PageHeader
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.feature.content.R

/** The page's registered prefix (`nodes.json` `DidntSign`). */
internal val DIDNT_SIGN = DataNode("didntSign")

/**
 * The page. The header's arrow and the system's Back close it to where it was
 * opened from, and nothing is signed or dropped (DidntSign.md:51).
 */
@Composable
fun DidntSignScreen(onBack: () -> Unit) {
    BackHandler(onBack = onBack)
    Column(
        Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.surface)
            .dataNodeSurface(),
    ) {
        PageHeader(
            title = stringResource(R.string.content_didnt_sign_header),
            onBack = onBack,
            backContentDescription = stringResource(R.string.content_didnt_sign_back),
            node = DIDNT_SIGN / "header",
        )
        // `DidntSign.jsx` draws the empty state once per `rows` value, keyed `empty`.
        EmptyState(
            testTag = (DIDNT_SIGN / "empty").tag,
            title = stringResource(R.string.content_didnt_sign_empty),
            node = (DIDNT_SIGN / "empty").keyed("empty"),
            modifier = Modifier.padding(horizontal = Space.x6, vertical = Space.x2),
        )
    }
}
