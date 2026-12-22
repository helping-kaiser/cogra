// The shell's bottom bar (design.md §6): five slots left to right —
// feed, search, create post, wallet, profile — all five in V1.0, the
// wallet's opening its coming-soon door (BottomNav.jsx). The center slot is an action, not a
// destination — a deliberate, documented deviation from M3's
// destinations-only navigation-bar guidance — and wears
// primaryContainer, the one loud surface per screen (design.md §2.4).
// The short navigation bar (64dp) is the compact M3 default — the
// classic 80dp NavigationBar reads oversized next to the bars popular
// apps carry (design.md §6). Above 1.3× text size the slots' words drop
// and the glyphs stand alone, so the bar never grows (jakob's ruling of
// 2026-11-23, which replaces readme §4's "may wrap to a second line").

package com.cogra.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.DynamicFeed
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.PersonOutline
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Wallet
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationItemColors
import androidx.compose.material3.ShortNavigationBar
import androidx.compose.material3.ShortNavigationBarItem
import androidx.compose.material3.ShortNavigationBarItemDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.cogra.app.R
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNodeSurface
import com.cogra.core.designsystem.v2.token.StateTokens
import com.cogra.core.designsystem.v2.token.TypeTokens

@Composable
fun CograBottomBar(
    feedSelected: Boolean,
    profileSelected: Boolean,
    onFeed: () -> Unit,
    onCompose: () -> Unit,
    onProfile: () -> Unit,
    modifier: Modifier = Modifier,
    slots: List<NavSlot> = NavSlot.entries,
    onSearch: () -> Unit = {},
    onWallet: () -> Unit = {},
    searchSelected: Boolean = false,
    walletSelected: Boolean = false,
    /**
     * An applicant's centre slot: LOCKED, NOT GONE (BottomNav.jsx
     * `composeOpacity`) — the whole slot at the disabled opacity, still
     * tappable, [onCompose] answering the tap.
     */
    composeLocked: Boolean = false,
    /**
     * The bar's data-node under a registered screen (`feed.bottomBar`): the
     * bar and its slots then wear the registered paths in place of their
     * shell tags, and expose them to the conformance harness.
     */
    node: DataNode? = null,
) {
    // The hairline the master draws on top of the bar
    // (`BottomNav.jsx:72`, `design.md` §4): M3's navigation bars carry no
    // divider of their own, and the web client draws it, so without this the
    // two platforms disagree about where the page ends.
    val hairline = MaterialTheme.colorScheme.outlineVariant
    ShortNavigationBar(
        modifier = modifier
            .drawBehind {
                drawLine(
                    color = hairline,
                    start = Offset(0f, 0f),
                    end = Offset(size.width, 0f),
                    strokeWidth = 1.dp.toPx(),
                )
            }
            .then(if (node != null) Modifier.dataNodeSurface() else Modifier)
            .testTag(node?.tag ?: "bottom_bar"),
    ) {
        slots.forEach { slot ->
            when (slot) {
                NavSlot.Feed -> DestinationSlot(
                    slot = slot,
                    selected = feedSelected,
                    onClick = onFeed,
                    glyph = Icons.Filled.DynamicFeed,
                    testTag = node?.div("feedSlot")?.tag ?: "bar_feed",
                )
                NavSlot.Search -> DestinationSlot(
                    slot = slot,
                    selected = searchSelected,
                    onClick = onSearch,
                    glyph = Icons.Filled.Search,
                    testTag = node?.div("searchSlot")?.tag ?: "bar_explore",
                )
                NavSlot.Compose -> ComposeSlot(
                    onCompose = onCompose,
                    testTag = node?.div("composeSlot")?.tag ?: "bar_compose",
                    locked = composeLocked,
                )
                NavSlot.Wallet -> DestinationSlot(
                    slot = slot,
                    selected = walletSelected,
                    onClick = onWallet,
                    glyph = Icons.Filled.Wallet,
                    testTag = node?.div("walletSlot")?.tag ?: "bar_wallet",
                )
                NavSlot.Profile -> DestinationSlot(
                    slot = slot,
                    selected = profileSelected,
                    onClick = onProfile,
                    glyph = Icons.Filled.PersonOutline,
                    selectedGlyph = Icons.Filled.Person,
                    testTag = node?.div("profileSlot")?.tag ?: "bar_profile",
                )
            }
        }
    }
}

/**
 * A destination slot. Selection shows in COLOUR — `onSurfaceVariant` to
 * `primary`, icon and word, the word at 700 (jakob 2026-12-16, round 88
 * point 4) — and, on the profile's slot alone, in the filled cut; never
 * an indicator pill (`BottomNav.jsx`, `Icon.jsx`: every other glyph keeps
 * the one filled cut whatever its state). The colour is never alone,
 * because `ShortNavigationBarItem` announces the selection too.
 */
@Composable
private fun DestinationSlot(
    slot: NavSlot,
    selected: Boolean,
    onClick: () -> Unit,
    glyph: ImageVector,
    testTag: String,
    selectedGlyph: ImageVector = glyph,
) {
    val name = stringResource(slot.label)
    val wordsShown = barWordsShown(LocalDensity.current.fontScale)
    ShortNavigationBarItem(
        selected = selected,
        onClick = onClick,
        // Shown, the word under the glyph names the slot; dropped, the glyph
        // carries the same name, so TalkBack reads the slot alike either way.
        icon = {
            Icon(
                if (selected) selectedGlyph else glyph,
                contentDescription = if (wordsShown) null else name,
            )
        },
        // Dropped, the word leaves its place empty at the line it takes at
        // 1.0× — the bar's own label style, `labelMedium` (M3's short bar
        // token) — so the bar holds today's height and the glyph its place.
        label = if (wordsShown) {
            { Text(name, fontWeight = if (selected) TypeTokens.SelectedTabWeight else null) }
        } else {
            { Spacer(Modifier.height(heldWordLine())) }
        },
        modifier = Modifier.testTag(testTag),
        colors = barItemColors(),
    )
}

/**
 * The text size above which the slots' words drop and the glyphs stand
 * alone (jakob 2026-11-23: the bar never grows, a word never wraps and is
 * never cut).
 */
private const val BAR_WORDS_MAX_FONT_SCALE = 1.3f

/**
 * Whether the slots wear their words at the reader's text size. The size is
 * [androidx.compose.ui.unit.Density.fontScale] — the user's font-size
 * preference as Compose carries it from `Configuration.fontScale`.
 */
private fun barWordsShown(fontScale: Float): Boolean = fontScale <= BAR_WORDS_MAX_FONT_SCALE

/** The word's line at 1.0× text size: its sp height read as dp, as a 1.0× density reads it. */
@Composable
private fun heldWordLine(): Dp = MaterialTheme.typography.labelMedium.lineHeight.value.dp

/**
 * The slots' colours by the master (`BottomNav.jsx`: `tone(selected)`, the lit
 * slot in `--primary`, round 88): M3's defaults would tint a selected slot `secondary` over a
 * `secondaryContainer` indicator pill, and the bar draws neither.
 */
@Composable
internal fun barItemColors(): NavigationItemColors = ShortNavigationBarItemDefaults.colors(
    selectedIconColor = MaterialTheme.colorScheme.primary,
    selectedTextColor = MaterialTheme.colorScheme.primary,
    selectedIndicatorColor = Color.Transparent,
    unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
    unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant,
)

/**
 * The centre slot: the compose ACTION, wearing the one loud surface. Locked,
 * the opacity rides the whole slot as the master's `opacity` rides its
 * button — the badge and its touch target alike — and the click stays.
 */
@Composable
private fun ComposeSlot(onCompose: () -> Unit, testTag: String, locked: Boolean) {
    ShortNavigationBarItem(
        selected = false,
        onClick = onCompose,
        icon = {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(40.dp)
                    .clip(CircleShape)
                    .background(MaterialTheme.colorScheme.primaryContainer),
            ) {
                Icon(
                    Icons.Filled.Add,
                    contentDescription = stringResource(R.string.bar_compose),
                    tint = MaterialTheme.colorScheme.onPrimaryContainer,
                )
            }
        },
        // The compose action is icon-only: the badge is its label.
        label = null,
        modifier = Modifier
            .then(if (locked) Modifier.alpha(StateTokens.DISABLED) else Modifier)
            .testTag(testTag),
    )
}
