package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.core.designsystem.v2.token.ThemePreviews
import kotlin.math.roundToInt
import androidx.compose.ui.semantics.error as markError

/**
 * THE LATE COUNTER (jakob's ruling, the caps-affordance round,
 * `design/components/forms/TextField.jsx:32-93`). A capped field is silent
 * until the writer is within the last tenth of it, never fewer than the
 * last 20 scalar values — the count appears at
 * `remaining <= max(20, round(cap / 10))`, reading "N left" with room left
 * and "N over" past it. The unit is the Unicode scalar value
 * (`codePointCount`), which is what every ruled cap counts in — `.length`
 * counts UTF-16 code units, and would tell a writer of emoji they had spent
 * twice what they had.
 *
 * [used] overrides the arithmetic for a fixture drawing only a tail of a
 * longer value; every live field passes null and is counted whole.
 */
private const val COUNT_WINDOW_MINIMUM = 20

/** The late counter's window is the last TENTH of the cap, at minimum. */
private const val COUNT_WINDOW_DIVISOR = 10f

internal data class FieldCountReading(val text: String, val over: Boolean)

internal fun fieldCountReading(value: String, cap: Int?, used: Int? = null): FieldCountReading? {
    if (cap == null) return null
    val spent = used ?: value.codePointCount(0, value.length)
    val remaining = cap - spent
    val window = maxOf(COUNT_WINDOW_MINIMUM, (cap / COUNT_WINDOW_DIVISOR).roundToInt())
    if (remaining > window) return null
    return if (remaining < 0) {
        FieldCountReading("${-remaining} over", over = true)
    } else {
        FieldCountReading("$remaining left", over = false)
    }
}

/**
 * The 2.0 text field, as `ComposeDetails` draws it: a label row carrying an
 * `Optional` marker on its right, over a field on the extra-small (4dp) rung
 * with a one-hairline `outline` border.
 *
 * Material's own `OutlinedTextField` is not used here because it draws the
 * notched-label treatment, and the canvas puts the label *above* the box as
 * its own row with a second value on the same line. Rebuilding the box is
 * the smaller divergence: the alternative is fighting a component's built-in
 * label placement on every screen.
 *
 * The `Optional` marker is folded into the field's accessible name rather
 * than left as a floating word, so a screen reader hears "Title, optional"
 * instead of two unrelated fragments.
 *
 * **The field atom's one error state** (the caps-affordance round, closing
 * the web/Android divergence design/backlog.md item 52 named: the outline
 * and label take `error`, and the message renders below, replacing a house
 * `ErrorLine` a caller used to draw separately. [cap]/[used] drive the late
 * counter in the same row, beside the message when both are live.
 */
@Composable
fun CograTextField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    optional: Boolean = false,
    optionalLabel: String = "Optional",
    singleLine: Boolean = true,
    minLines: Int = 1,
    /**
     * Stretches the box to whatever height the caller gave the field —
     * what `ComposeWords` draws, where the body's box takes the rest of
     * the screen rather than a line count.
     *
     * **The caller has to give the field a height too** — a
     * `Modifier.weight` from its own column — because this only passes
     * that height down to the box. Without it the surrounding column
     * wraps its content, there is no leftover space to distribute, and
     * the box sits at its 44dp minimum under an empty screen.
     */
    fillHeight: Boolean = false,
    /**
     * THE GROWTH LAW (jakob 2026-09-22). The box grows line by line with what
     * is written and stops at whatever room is left, from where the words
     * scroll inside it — so a sheet's Done button never walks off the screen
     * behind a long description.
     *
     * **The caller has to make the field the yielding child** — a
     * `Modifier.weight(1f, fill = false)` from its own column — because the
     * room left is not a number this atom can know: it is whatever the sheet's
     * own chrome did not take. `fill = false` is the whole law in one flag:
     * the box asks for its content's height and is granted at most the
     * leftover, which is the maximum DERIVED rather than summed.
     *
     * Past that height `BasicTextField` scrolls its own contents and keeps the
     * cursor in view — the same bounded box [fillHeight] already relies on.
     */
    growToFit: Boolean = false,
    /**
     * A field the surface is not currently accepting. Used where the
     * contract would refuse the value anyway — `ComposeSensitive`'s
     * reason before the mark is on — so an author never types into a box
     * whose contents would be thrown away.
     */
    enabled: Boolean = true,
    /** The field's ruled length cap, in Unicode scalar values — drives the late counter. */
    cap: Int? = null,
    /** Overrides the counter's own count, for a fixture drawing only a tail of the value. */
    used: Int? = null,
    /** The field's one refusal, worded by the caller — replaces the hint were there one. */
    error: String? = null,
    testTag: String? = null,
    /**
     * The field's data-node on a registered screen (`composeDetails.title`):
     * the field, its label, its `Optional` corner and its box then wear the
     * registered paths; the box's replaces [testTag], which still names the
     * supporting row's message and counter (no board registers those).
     */
    node: DataNode? = null,
    /**
     * The supporting line's base state — what the field will accept
     * (`TextField.jsx`'s `hint`). [error] replaces it rather than joining
     * it: two lines under one input is where the eye stops knowing which
     * is live.
     */
    hint: String? = null,
    /**
     * The field kind's keyboard, capitalization and return key
     * (`TextField.prompt.md`'s kinds table, the K13 round).
     */
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    visualTransformation: VisualTransformation = VisualTransformation.None,
    /**
     * The autofill hint the kind names — Compose's
     * `androidx.compose.ui.autofill.ContentType` on the input's semantics
     * (`ContentType.EmailAddress`, `Password`, `NewPassword`, `SmsOtpCode`).
     */
    contentType: ContentType? = null,
    /** Read character by character — `mono` (a code). */
    monospace: Boolean = false,
    /** A control beside the box (the password field's reveal), outside the input. */
    trailing: (@Composable () -> Unit)? = null,
    /**
     * The box's inset inside its border, where a surface draws a box that is
     * not a `TextField` — the words body (`_shared.jsx` `WordsBody`: padding
     * 12). Null is the field's own: one line or an area.
     */
    boxPadding: PaddingValues? = null,
    /**
     * Where a surface hands the field its opening focus (EditWords.md: "the
     * body takes focus with its caret at the end AND the keyboard rises").
     * A field given one keeps its caret at the END of whatever value arrives
     * from outside — a read that lands after the field was drawn included —
     * rather than at the start, where the text overload would leave it.
     */
    focusRequester: FocusRequester? = null,
    /**
     * Whether the supporting line spans the field. `TextField.jsx`'s
     * `FieldSupport` sets the line in a row, where it is as wide as its words;
     * `PasswordField.jsx` sets it straight into the field's column, where it
     * stretches across — [CograPasswordField] passes true.
     */
    supportSpans: Boolean = false,
    /**
     * The shape of what the field takes, shown while it is empty
     * (`TextField.jsx`'s `placeholder`) — never the field's name, which is
     * [label].
     */
    placeholder: String? = null,
) {
    val colors = MaterialTheme.colorScheme
    val reading = fieldCountReading(value, cap, used)
    val hasError = error != null
    val inputTag = node?.div("input")?.tag ?: testTag
    Column(
        modifier = modifier.fillMaxWidth().dataNode(node),
        verticalArrangement = Arrangement.spacedBy(Space.x1),
    ) {
        FieldLabelRow(label, optional, optionalLabel, fieldLabelColor(colors, hasError, enabled), node)
        val box: @Composable (Modifier) -> Unit = { boxModifier ->
            FieldInput(
                value = value,
                onValueChange = onValueChange,
                spoken = if (optional) "$label, ${optionalLabel.lowercase()}" else label,
                enabled = enabled,
                singleLine = singleLine,
                minLines = minLines,
                error = error,
                keyboardOptions = keyboardOptions,
                keyboardActions = keyboardActions,
                visualTransformation = visualTransformation,
                contentType = contentType,
                monospace = monospace,
                inputTag = inputTag,
                boxPadding = boxPadding,
                focusRequester = focusRequester,
                modifier = boxModifier,
                placeholder = placeholder,
            )
        }
        if (trailing == null) {
            box(
                Modifier
                    .fillMaxWidth()
                    .then(
                        when {
                            fillHeight -> Modifier.weight(1f)
                            growToFit -> Modifier.weight(1f, fill = false)
                            else -> Modifier
                        },
                    ),
            )
        } else {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Space.x2),
            ) {
                box(Modifier.weight(1f))
                trailing()
            }
        }
        FieldSupportRow(error, hint, reading, testTag, node, supportSpans)
    }
}

/** The box itself: the hairline field, its words, and what it tells the keyboard and autofill. */
@Composable
internal fun FieldInput(
    value: String,
    onValueChange: (String) -> Unit,
    spoken: String,
    enabled: Boolean,
    singleLine: Boolean,
    minLines: Int,
    error: String?,
    keyboardOptions: KeyboardOptions,
    keyboardActions: KeyboardActions,
    visualTransformation: VisualTransformation,
    contentType: ContentType?,
    monospace: Boolean,
    inputTag: String?,
    boxPadding: PaddingValues?,
    focusRequester: FocusRequester?,
    modifier: Modifier,
    placeholder: String? = null,
) {
    val colors = MaterialTheme.colorScheme
    val baseStyle = MaterialTheme.typography.bodyLarge.copy(
        color = if (enabled) colors.onSurface else colors.onSurface.copy(alpha = DISABLED),
    )
    // THE SELECTION IS HELD HERE, exactly as Compose's own text overload of
    // `BasicTextField` holds it internally (remembered, the text copied in
    // from the caller, a change handed out only when the text moved) — with
    // one difference: a field opens with its caret at the END of what it
    // holds, not at the start, so a prefilled field focused on open lands
    // where writing continues (EditWords.md: "the body takes focus with its
    // caret at the end").
    var held by remember { mutableStateOf(TextFieldValue(value, TextRange(value.length))) }
    val shown = held.copy(text = value)
    SideEffect {
        if (shown.selection != held.selection || shown.composition != held.composition) held = shown
    }
    var lastText by remember(value) { mutableStateOf(value) }
    BasicTextField(
        value = shown,
        onValueChange = { next ->
            held = next
            val moved = lastText != next.text
            lastText = next.text
            if (moved) onValueChange(next.text)
        },
        enabled = enabled,
        singleLine = singleLine,
        minLines = minLines,
        textStyle = LocalTextStyle.current.merge(
            if (monospace) baseStyle.copy(fontFamily = FontFamily.Monospace) else baseStyle,
        ),
        keyboardOptions = keyboardOptions,
        keyboardActions = keyboardActions,
        visualTransformation = visualTransformation,
        cursorBrush = SolidColor(colors.primary),
        // The node names the whole drawn box (`TextField.jsx`'s
        // `data-node="input"` is the input element, border included), so
        // the semantics and the tag lead the chain.
        modifier = modifier
            .then(if (focusRequester != null) Modifier.focusRequester(focusRequester) else Modifier)
            .semantics {
                this.contentDescription = spoken
                if (error != null) markError(error)
                if (contentType != null) this.contentType = contentType
            }
            .then(if (inputTag != null) Modifier.testTag(inputTag) else Modifier)
            .border(
                BorderStroke(1.dp, fieldOutlineColor(colors, error != null, enabled)),
                MaterialTheme.shapes.extraSmall,
            ),
        // `TextField.jsx`: 8px of padding inside a 1px border-box border
        // (`8px 12px` on one line, 8 all round on an area) — a border drawn
        // INSIDE the box, so each inset is the master's plus 1. The inset is
        // the decoration's (the documented way to dress a BasicTextField), so
        // the field's own node spans the whole drawn box.
        decorationBox = { inner ->
            Box(Modifier.padding(boxPadding ?: if (singleLine) FieldLinePadding else FieldAreaPadding)) {
                if (value.isEmpty() && placeholder != null) FieldPlaceholder(placeholder, monospace, singleLine)
                inner()
            }
        },
    )
}

@Composable
private fun FieldPlaceholder(text: String, monospace: Boolean, singleLine: Boolean) {
    val style = MaterialTheme.typography.bodyLarge
    Text(
        text = text,
        style = if (monospace) style.copy(fontFamily = FontFamily.Monospace) else style,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        maxLines = if (singleLine) 1 else Int.MAX_VALUE,
    )
}

/** One line's inset inside its border: 42dp for a body-large line. */
private val FieldLinePadding = PaddingValues(horizontal = 13.dp, vertical = 9.dp)

/** An area's inset inside its border. */
private val FieldAreaPadding = PaddingValues(9.dp)

/** [error] takes the outline over the disabled state, which takes it over rest. */
private fun fieldOutlineColor(colors: ColorScheme, hasError: Boolean, enabled: Boolean): Color = when {
    hasError -> colors.error
    !enabled -> colors.outline.copy(alpha = DISABLED)
    else -> colors.outline
}

/** The label follows the same precedence as the outline. */
private fun fieldLabelColor(colors: ColorScheme, hasError: Boolean, enabled: Boolean): Color = when {
    hasError -> colors.error
    !enabled -> colors.onSurface.copy(alpha = DISABLED)
    else -> colors.onSurface
}

@Composable
private fun FieldLabelRow(
    label: String,
    optional: Boolean,
    optionalLabel: String,
    labelColor: Color,
    node: DataNode?,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(Space.x2),
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelLarge,
            color = labelColor,
            modifier = Modifier
                .weight(1f)
                .alignByBaseline()
                .dataNode(node?.div("label")),
        )
        if (optional) {
            Text(
                text = optionalLabel,
                // `FieldLabel`'s corner: `label-small` whole, quiet, on the
                // label's baseline.
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier
                    .alignByBaseline()
                    .dataNode(node?.div("corner")),
            )
        }
    }
}

/**
 * The supporting row below the field: the caller's own error message and the
 * late counter, which is a third element in this row rather than a third
 * state of it — it sits beside the message when both are live, or alone at
 * the row's far end (the spacer standing in for an absent message).
 */
@Composable
private fun FieldSupportRow(
    error: String?,
    hint: String?,
    reading: FieldCountReading?,
    testTag: String?,
    node: DataNode?,
    spans: Boolean,
) {
    if (error == null && hint == null && reading == null) return
    val colors = MaterialTheme.colorScheme
    // A registered field names its one supporting line `support`, in
    // either state; an unregistered one keeps the `_error` tag.
    val lineTag = node?.div("support")?.tag ?: testTag?.let { if (error != null) "${it}_error" else "${it}_hint" }
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.Bottom,
        horizontalArrangement = Arrangement.spacedBy(Space.x2),
    ) {
        if (error != null || hint != null) {
            // The box takes the row, so the late counter still sits at the far end.
            Box(Modifier.weight(1f)) { SupportLine(error, hint, lineTag, spans) }
        } else {
            Spacer(Modifier.weight(1f))
        }
        if (reading != null) {
            Text(
                text = reading.text,
                style = MaterialTheme.typography.bodySmall,
                color = if (reading.over) colors.error else colors.onSurfaceVariant,
                modifier = Modifier
                    .semantics { liveRegion = LiveRegionMode.Polite }
                    .then(if (testTag != null) Modifier.testTag("${testTag}_count") else Modifier),
            )
        }
    }
}

/**
 * The supporting line itself: the error in its place when there is one, else
 * the hint. Its node is as wide as its words unless the field spans it
 * ([CograTextField]'s `supportSpans`).
 */
@Composable
internal fun SupportLine(error: String?, hint: String?, lineTag: String?, spans: Boolean) {
    Text(
        text = error ?: hint.orEmpty(),
        style = MaterialTheme.typography.bodySmall,
        color = if (error != null) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier
            .then(if (spans) Modifier.fillMaxWidth() else Modifier)
            .then(if (error != null) Modifier.semantics { liveRegion = LiveRegionMode.Polite } else Modifier)
            .then(if (lineTag != null) Modifier.testTag(lineTag) else Modifier),
    )
}

@ThemePreviews
@Composable
private fun CograTextFieldVariants() {
    Cogra2PreviewTheme {
        PreviewColumn(canvasWidth = true) {
            CograTextField(
                value = "Salt maps of the coast road",
                onValueChange = {},
                label = "Title",
                optional = true,
            )
            CograTextField(
                value = "Rubbings from three weekends at low tide — paper against the salt crust.",
                onValueChange = {},
                label = "Description",
                optional = true,
                singleLine = false,
                minLines = 3,
            )
            CograTextField(value = "", onValueChange = {}, label = "Title", optional = true)
            CograTextField(
                value = "",
                onValueChange = {},
                label = "Why?",
                optional = true,
                optionalLabel = "Optional — shown on the veil",
                enabled = false,
            )
        }
    }
}

/** Material's own disabled-content opacity (`--state-disabled`). */
private const val DISABLED = 0.38f
