// A DATE TYPED IN THREE PARTS (`design/designs/canonical/screens/_shared.jsx`
// `BirthDateFields`): one label over three fields in a row, each with its own
// word, and ONE supporting line for the whole group, because a refusal
// belongs to the date and not to a part.

package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.VisualTransformation
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.token.Space

/** One part of the date: its word, what it holds and how it takes the keyboard. */
data class DatePart(
    val name: String,
    val label: String,
    val value: String,
    val onValueChange: (String) -> Unit,
    /** The platform's birthday fill type for this part. */
    val contentType: ContentType,
    /** The part's share of the row; the year is wider for its four digits. */
    val weight: Float,
    val imeAction: ImeAction,
    /** Run by the keyboard's `Go`, on the last part. */
    val onGo: () -> Unit = {},
) {
    /** What is typed stays out of anything that prints the part. */
    override fun toString(): String = "DatePart($name)"
}

/**
 * The group. [error] stands once, under the row, and every part takes the
 * error state with it. [node] names the group (`join.birthDate`); each part
 * takes `node / part.name`, with its own `label` and `input`.
 */
@Composable
fun CograDateFields(
    label: String,
    parts: List<DatePart>,
    error: String?,
    node: DataNode,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier.fillMaxWidth().dataNode(node),
        verticalArrangement = Arrangement.spacedBy(Space.x1),
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelLarge,
            color = if (error != null) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.dataNode(node / "label"),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(Space.x3)) {
            parts.forEach { DatePartField(it, error, node / it.name) }
        }
        if (error != null) {
            SupportLine(error, hint = null, lineTag = (node / "support").tag, spans = false)
        }
    }
}

@Composable
private fun RowScope.DatePartField(part: DatePart, error: String?, node: DataNode) {
    val colors = MaterialTheme.colorScheme
    Column(
        modifier = Modifier.weight(part.weight).dataNode(node),
        verticalArrangement = Arrangement.spacedBy(Space.x1),
    ) {
        Text(
            text = part.label,
            style = MaterialTheme.typography.bodySmall,
            color = if (error != null) colors.error else colors.onSurfaceVariant,
            modifier = Modifier.dataNode(node / "label"),
        )
        FieldInput(
            value = part.value,
            onValueChange = part.onValueChange,
            spoken = part.label,
            enabled = true,
            singleLine = true,
            minLines = 1,
            error = error,
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.None,
                autoCorrectEnabled = false,
                keyboardType = KeyboardType.Number,
                imeAction = part.imeAction,
            ),
            keyboardActions = KeyboardActions(onGo = { part.onGo() }),
            visualTransformation = VisualTransformation.None,
            contentType = part.contentType,
            monospace = false,
            inputTag = (node / "input").tag,
            boxPadding = null,
            focusRequester = null,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}
