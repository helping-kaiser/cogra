package com.cogra.feature.content.reply

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.EMPTY_PICK_LABEL
import com.cogra.core.designsystem.ErrorLine
import com.cogra.core.designsystem.NameInText
import com.cogra.core.designsystem.StancePadField
import com.cogra.core.designsystem.StancePoint
import com.cogra.core.designsystem.bundleReadout
import com.cogra.core.designsystem.pair
import com.cogra.core.designsystem.reading
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.CograReadoutChip
import com.cogra.core.designsystem.v2.atom.CograSheetSurface
import com.cogra.core.designsystem.v2.atom.Hairline
import com.cogra.core.designsystem.v2.atom.HelpDot
import com.cogra.core.designsystem.v2.atom.InlineAction
import com.cogra.core.designsystem.v2.atom.NoticeLine
import com.cogra.core.designsystem.v2.atom.NoticePanel
import com.cogra.core.designsystem.v2.atom.SEAL_NOT_THROUGH_LINE
import com.cogra.core.designsystem.v2.atom.SEAL_OFFLINE_LINE
import com.cogra.core.designsystem.v2.atom.SEAL_VERIFY_EMAIL_LINE
import com.cogra.core.designsystem.v2.atom.SettingRow
import com.cogra.core.designsystem.v2.atom.SheetTitle
import com.cogra.core.designsystem.v2.atom.SummaryRow
import com.cogra.core.designsystem.v2.atom.WRITE_RULE_TITLE
import com.cogra.core.designsystem.v2.atom.actsCountReading
import com.cogra.core.designsystem.v2.atom.actsTotal
import com.cogra.core.designsystem.v2.compose.HelpTopic
import com.cogra.core.designsystem.v2.compose.UploadGateFailedLine
import com.cogra.core.designsystem.v2.compose.UploadGateRefusedLine
import com.cogra.core.designsystem.v2.compose.UploadMedia
import com.cogra.core.designsystem.v2.compose.UploadStatusLine
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.feature.content.ReferenceRow
import com.cogra.feature.content.SEAL_TAG_GAP
import com.cogra.feature.content.SealTagsFold
import com.cogra.feature.content.manageTagsLabel
import com.cogra.feature.content.referenceLabel
import com.cogra.feature.content.removedCitationName
import com.cogra.feature.content.tagsCountWords
import com.cogra.feature.content.wizard.AssetUpload
import com.cogra.feature.content.wizard.SealBugNotice
import com.cogra.feature.content.wizard.SealBugTags
import com.cogra.feature.content.wizard.SealFaultFoot
import com.cogra.feature.content.wizard.sealLabel
import com.cogra.feature.content.wizard.uploadsLimited
import com.cogra.core.designsystem.R as DesignR

/**
 * `ReplySeal` — every act the reply signs, with its cost, before a
 * single signature.
 *
 * The same shape the post's seal takes, at comment scale: the act block
 * names what the batch carries, the rows under it are what the seal
 * still lets the author change, and the two pills commit or step back.
 *
 * The Sensitive row is the board's third term row (`ReplySeal` edge 8),
 * and it opens the one `ComposeSensitive` sheet the post's seal opens —
 * one sheet for every surface that marks, because a second copy is
 * where the two would silently drift apart.
 */
@Composable
internal fun ColumnScope.ReplySealStepBody(
    state: ReplyWizardState,
    onOpenSheet: (ReplySealSheet) -> Unit,
    /** `+ Add a tag`: the tag picker in the reply's place. */
    onAddTag: () -> Unit,
    /** `+ Cite something`: the citation picker in the reply's place. */
    onCite: () -> Unit,
    onTuneReference: (String) -> Unit,
    onRemoveReference: (String) -> Unit,
) {
    // It carries the answered thing's title, a person's words.
    NameInText(
        text = "${state.sealSummary}.",
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.testTag("reply_seal_summary"),
    )

    ReplyActBlock(
        state = state,
        doors = ReplyActDoors(
            onAddTag = onAddTag,
            onOpenTags = { onOpenSheet(ReplySealSheet.Tags) },
            onCite = onCite,
            onTuneReference = onTuneReference,
            onOpenCited = { onOpenSheet(ReplySealSheet.Cited) },
            onRemoveReference = onRemoveReference,
        ),
    )

    Column(Modifier.fillMaxWidth()) {
        // "Toward what you answer" — a reply's parameters are a stance
        // toward the thing it answers, which is why this row's Adjust
        // opens the two-axis pad rather than the post seal's slider.
        SettingRow(
            label = "Toward what you answer",
            value = stanceRowReading(StancePoint(state.pDirected, state.pInterest)),
            actionText = "Adjust",
            onAction = { onOpenSheet(ReplySealSheet.Stance) },
            testTag = "reply_seal_stance",
        )
        SettingRow(
            label = "License",
            value = state.license.sealLabel(),
            actionText = "Change",
            onAction = { onOpenSheet(ReplySealSheet.License) },
            testTag = "reply_seal_license",
        )
        SettingRow(
            label = "Sensitive",
            value = if (state.sensitive) "Marked" else "Not marked",
            actionText = if (state.sensitive) "Change" else "Mark",
            onAction = { onOpenSheet(ReplySealSheet.Sensitive) },
            testTag = "reply_seal_sensitive",
        )
        Hairline()
    }
}

/**
 * The seal's committing band, below the body rather than inside it.
 *
 * The reply seal carries two declaring rows the post's does not, so its
 * required controls are exactly the case `WizardBody` warns about: a
 * stage whose controls can fall below the fold scrolls, and the action
 * sits outside the scrolling column — otherwise a short screen hides
 * the only way to sign. Where the stage fits, this is the board.
 */
@Composable
internal fun ColumnScope.ReplySealActions(
    state: ReplyWizardState,
    onSign: () -> Unit,
    onBack: () -> Unit,
    onRestoreKey: () -> Unit,
    onLeave: () -> Unit,
    /** The bug notice's `Report a problem`: the report opens over the seal, which waits as it was. */
    onReport: () -> Unit = {},
    /** The bug notice's `Discard the reply`: asks first. */
    onDiscardAsked: () -> Unit = {},
    /** The write rule's notice's `?`. */
    onHelp: (HelpTopic) -> Unit = {},
    /** The write rule's notice's `Not now`. */
    onWriteRuleNotNow: () -> Unit = {},
    /** The failed gate's `Retry`: every failed upload starts again (ReplySealUploadFailed.md:27). */
    onRetryUploads: () -> Unit = {},
) {
    if (state.keyAbsent) {
        ReplyKeyAbsentCard(onRestoreKey = onRestoreKey, onLeave = onLeave)
    } else if (state.writeRuleRefused) {
        ReplyWriteRuleNotice(onHelp = onHelp, onNotNow = onWriteRuleNotNow)
    } else if (state.bugNotice) {
        // `ReplySealBugFoot`: the post seal's notice at reply scale, in Sign
        // comment's place and Back's (ReplySeal.md:25).
        SealBugNotice(
            onTryAgain = onSign,
            onReport = onReport,
            discardLabel = "Discard the reply",
            onDiscard = onDiscardAsked,
            tags = SealBugTags("reply_seal_bug", "reply_seal_try_again", "reply_seal_report", "reply_seal_discard"),
        )
    } else {
        // `ComposeSealUploading`: while this shows, the sign button is
        // held — nothing signs until the pictures it signs exist.
        if (state.uploadsRefused) {
            // ReplySealUploading.md:17, ReplySealUploadFailed.md:7, :9: what
            // no retry can change — a clip whose re-encode failed — reads the
            // fact alone, no wait and no Retry; Back leads to Remove it.
            UploadGateRefusedLine(
                media = if (state.isVideoComment) UploadMedia.Video else UploadMedia.Pictures,
                modifier = Modifier.fillMaxWidth(),
                testTag = "reply_seal_upload_refused",
            )
        } else if (state.uploadsFailed) {
            // ReplySealUploadFailed.md:3, :5: the fault's fact, `Signing waits
            // for it.` and Retry, Sign comment disabled beside it; :29: the rate
            // limit's short line in the fact's place.
            UploadGateFailedLine(
                onRetry = onRetryUploads,
                media = if (state.isVideoComment) UploadMedia.Video else UploadMedia.Pictures,
                failed = state.picked.count { it.upload is AssetUpload.Failed },
                limited = state.picked.uploadsLimited(),
                modifier = Modifier.fillMaxWidth(),
                testTag = "reply_seal_upload_failed",
            )
        } else if (state.hasPictures && !state.uploadsComplete) {
            UploadStatusLine(
                done = state.uploadsDone,
                total = state.picked.size,
                modifier = Modifier.fillMaxWidth(),
                testTag = "reply_seal_uploading",
            )
        }
        ReplyCommit(state, onSign)
        CograButton(
            text = "Back",
            onClick = onBack,
            kind = ButtonKind.Text,
            modifier = Modifier.fillMaxWidth(),
            testTag = "reply_seal_back",
        )
    }
}

/** Sign comment, or in its place the fault line and Retry, Back under either (ReplySeal.md:19). */
@Composable
private fun ReplyCommit(state: ReplyWizardState, onSign: () -> Unit) {
    val faultLine = state.sealFaultLine()
    if (faultLine != null) {
        SealFaultFoot(
            line = faultLine,
            onRetry = onSign,
            lineTag = "reply_seal_fault",
            retryTag = "reply_retry",
            retryEnabled = state.canSign,
        )
    } else {
        // Nothing was signed, and trying again now cannot help: the line stands and
        // the commit keeps its word (copy-voice, *Faults by code*, RATE_LIMITED).
        if (state.limited) {
            ErrorLine(DesignR.string.limit_reached_for_now, testTag = "reply_seal_limited")
        }
        CograButton(
            text = "Sign comment",
            onClick = onSign,
            enabled = state.canSign,
            modifier = Modifier.fillMaxWidth(),
            testTag = "reply_sign",
        )
    }
}

/** Why the last signing did not go through: an answered no, or no answer (NetworkError.md:5, :7, :43). */
private fun ReplyWizardState.sealFaultLine(): String? = when {
    notThrough -> SEAL_NOT_THROUGH_LINE
    unverifiedEmail -> SEAL_VERIFY_EMAIL_LINE
    transportFailed || signingFailed -> SEAL_OFFLINE_LINE
    else -> null
}

/**
 * The write rule's notice in Sign comment's place (ReplySeal.md:29,
 * WriteRuleFailed.md:25-31): the signing limit's words, the fact ending on
 * what is true of a reply, which keeps no draft; its "?" the reply's
 * `Why signing waits`; `Not now` back to the seal with the words kept.
 * NEVER Retry, and never a kept draft.
 */
@Composable
private fun ReplyWriteRuleNotice(onHelp: (HelpTopic) -> Unit, onNotNow: () -> Unit) {
    NoticePanel(
        title = WRITE_RULE_TITLE,
        helpLabel = HelpTopic.WhySigningWaitsAtReply.title,
        onHelp = { onHelp(HelpTopic.WhySigningWaitsAtReply) },
        helpTestTag = "reply_seal_write_rule_help",
        testTag = "reply_seal_write_rule",
    ) { NoticeLine(REPLY_WRITE_RULE_FACT) }
    CograButton(
        text = "Not now",
        onClick = onNotNow,
        kind = ButtonKind.Text,
        modifier = Modifier.fillMaxWidth(),
        testTag = "reply_seal_not_now",
    )
}

/** The write rule's fact at a reply's seal (WriteRuleFailed.md:25). */
internal const val REPLY_WRITE_RULE_FACT =
    "Only so much can be signed in a short time. Nothing was signed — your reply is still here."

/**
 * The act block: the comment, its tags, its citations, and the total.
 *
 * The board draws the two declaring rows as **offers** — "+ Add a tag …
 * 1 more", "+ Cite something" — on every state of the seal (ReplySeal.md,
 * ReplyCitedMany.md), each opening its picker in the reply's place, and what
 * is already declared reads back above them. A gallery adds no row either
 * way: attaching media mints nothing, which
 * is why the board reads "1 thing, signed" beside two pictures.
 *
 * EVERY TRAILING COUNT IS A BARE NUMBER, as `ActsCard` draws it. The
 * word form spent the row's width on a noun the kind column already
 * says, and what it spent came out of the value slot — the drawn
 * example name ellipsised on a device.
 */
@Composable
private fun ReplyActBlock(state: ReplyWizardState, doors: ReplyActDoors) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(MaterialTheme.shapes.medium)
            .background(MaterialTheme.colorScheme.surfaceContainerHighest)
            .padding(horizontal = Space.x4, vertical = Space.x1)
            .testTag("reply_seal_acts"),
    ) {
        ActRow(
            kind = "Comment",
            detail = state.target?.actLabel.orEmpty(),
            count = 1,
            countNoun = "comment",
        )
        Hairline()
        val tags = state.tagSection.tags
        if (tags.isNotEmpty()) {
            // The staged tags read back as the post seal's do; the row is the
            // door to their manager, the post seal's `TagsSheet`.
            ReplyTagsRow(tags.map { it.name }, doors.onOpenTags)
            Hairline()
        }
        // ReplySeal.md: ALWAYS the seal carries `+ Add a tag` (`ADD_ROWS`).
        OfferRow(text = "+ Add a tag", onClick = doors.onAddTag, testTag = "reply_seal_add_tag")
        Hairline()
        CitationRows(state.referenceSection.references, doors)
        // No all-or-nothing line under the total: the seal's "?" says it (ReplyCited.md:5).
        SummaryRow(headline = actsTotal(state.signedActionCount), testTag = "reply_seal_total")
    }
}

@Composable
private fun ActRow(
    kind: String,
    detail: String,
    count: Int,
    countNoun: String,
    onOpen: (() -> Unit)? = null,
    testTag: String? = null,
) {
    ActRowSlot(kind = kind, count = count, countNoun = countNoun, onOpen = onOpen, testTag = testTag) {
        ActDetail(detail)
    }
}

/** A row's value: `body-medium`, one line, an ellipsis where it runs past the card. */
@Composable
private fun ActDetail(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurface,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
    )
}

/**
 * One act row around its [value] slot: the kind's 76 column, the value, the
 * bare count. A [doorName] makes the whole row one control named for what it
 * opens (`ActsCard.jsx` `aria-label`), the count riding inside the name.
 */
@Composable
private fun ActRowSlot(
    kind: String,
    count: Int,
    countNoun: String,
    onOpen: (() -> Unit)? = null,
    testTag: String? = null,
    doorName: String? = null,
    value: @Composable () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            // The tag rides ahead of the door's clearing, which empties what follows it.
            .then(if (testTag != null) Modifier.testTag(testTag) else Modifier)
            .then(if (onOpen != null) Modifier.clickable(role = Role.Button, onClick = onOpen) else Modifier)
            .then(
                if (onOpen != null && doorName != null) {
                    Modifier.clearAndSetSemantics {
                        contentDescription = doorName
                        role = Role.Button
                        onClick {
                            onOpen()
                            true
                        }
                    }
                } else {
                    Modifier
                },
            )
            .padding(vertical = Space.x2),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.x2),
    ) {
        Text(
            text = kind,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.width(ACT_LABEL_WIDTH),
        )
        Box(Modifier.weight(1f)) { value() }
        ActsCount(count = count, noun = countNoun)
    }
}

/**
 * THE STAGED TAGS READ BACK AS THE POST SEAL'S DO (`sealTagsRow`, round 62;
 * "the reply seal mirrors the post seal exactly", seam 254 item 10): the chips
 * while they fit the value slot whole, past that `N tags` — `1 tag` for one
 * too long for the slot — the row named `Manage the N tags`. The row stays
 * the door to their manager in both readings: the reply has no details stage,
 * so the tags sheet is the only place a staged tag's pair is set.
 */
@Composable
internal fun ReplyTagsRow(names: List<String>, onOpen: () -> Unit) {
    if (names.isEmpty()) return
    SealTagsFold(names, labelWidth = ACT_LABEL_WIDTH, countStyle = MaterialTheme.typography.bodySmall) { folded ->
        ActRowSlot(
            kind = "Tags",
            count = names.size,
            countNoun = "tag",
            onOpen = onOpen,
            testTag = "reply_seal_tags",
            doorName = if (folded) manageTagsLabel(names.size) else null,
        ) {
            if (folded) {
                ActDetail(tagsCountWords(names.size))
            } else {
                Row(
                    modifier = Modifier.clipToBounds().testTag("reply_seal_tag_chips"),
                    horizontalArrangement = Arrangement.spacedBy(SEAL_TAG_GAP),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    names.forEach { CograReadoutChip(label = "#$it", testTag = "reply_seal_tag_$it") }
                }
            }
        }
    }
}

/**
 * The bare digit, spoken whole (jakob's ruling 2026-09-14, design backlog
 * item 73; `ActsCard.jsx:27-39`). An ear given the number alone gets nothing,
 * so the digit's node answers with the reading instead — and the noun is the
 * row's own, never its label's. A count already made of words ("1 more") keeps
 * them and says itself.
 */
@Composable
private fun ActsCount(count: Int, noun: String) {
    val spoken = actsCountReading(count, noun)
    Text(
        text = "$count",
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.semantics { contentDescription = spoken },
    )
}

/**
 * THE SAME THREE READINGS THE POST'S SEAL TAKES (jakob's ruling 2026-09-14,
 * design backlog item 70): the rule is about citations, not about which
 * composer staged them. One reads back as itself, two or more read back as
 * their count behind a door — and the add-row rides along in every state,
 * because a comment's seal IS its details stage and counting the citations
 * takes away no way to add another (`ReplyCitedMany.jsx:12-16`,
 * `_shared.jsx:1076-1099`).
 */
@Composable
private fun CitationRows(references: List<ReferenceRow>, doors: ReplyActDoors) {
    if (references.size == 1) {
        ReplyCitedRow(
            // Singular: the label names the EDGE staged rather than the block
            // it sits in, and one edge is a reference (`_shared.jsx:1046-1052`).
            name = referenceLabel(references.first().target),
            removed = removedCitationName(references.first().target) != null,
            // ReplyCited.md: the name opens the citation's pair sheet.
            onRepair = { doors.onTuneReference(references.first().targetId) },
            onRemove = { doors.onRemoveReference(references.first().targetId) },
        )
        Hairline()
    } else if (references.size > 1) {
        CitedDoorRow(count = references.size, onOpen = doors.onOpenCited, testTag = "reply_seal_cited")
        Hairline()
    }
    // "+ Cite something", the short form: the hand board spelled the kinds out
    // while the staged twin said the short form, so one surface said two things
    // depending on whether a reference had landed. The picker's own screen is
    // where the kinds are enumerated (`ReplySeal.jsx:14-17`).
    OfferRow(text = "+ Cite something", onClick = doors.onCite, testTag = "reply_seal_cite")
    Hairline()
}

/**
 * The reply's ONE staged citation, read back as itself: the name that opens
 * the citation's pair, and the × that drops it, each naming the citation it
 * acts on (`StagedReference`'s rule, jakob 2026-09-10).
 */
@Composable
private fun ReplyCitedRow(name: String, removed: Boolean, onRepair: () -> Unit, onRemove: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = Space.x1)
            .testTag("reply_seal_cited_one"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.x2),
    ) {
        Text(
            text = "Reference",
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.width(ACT_LABEL_WIDTH),
        )
        Text(
            text = name,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
            // A removed target's mark is never cut in the reply's seal (copy-voice).
            maxLines = if (removed) Int.MAX_VALUE else 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier
                .weight(1f)
                .heightIn(min = 48.dp)
                .wrapContentHeight()
                .clickable(
                    role = Role.Button,
                    onClickLabel = "$name — set how it relates",
                    onClick = onRepair,
                )
                .testTag("reply_seal_cited_repair"),
        )
        Icon(
            imageVector = Icons.Filled.Close,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier
                .heightIn(min = 48.dp)
                .clickable(role = Role.Button, onClickLabel = "Remove $name", onClick = onRemove)
                .testTag("reply_seal_cited_remove"),
        )
        ActsCount(count = 1, noun = "citation")
    }
}

/**
 * The References row once it COUNTS: "N cited", the bare count, and the whole
 * row as the control — the post seal's own door, said on this seal, opening
 * the one sheet both seals open (`ReplyCitedMany.jsx:17-20`). No chevron and
 * no trailing word, so the label on the gesture is what tells a listener the
 * line is a door, count folded in ("Manage the N citations", and at one
 * "Manage the 1 citation" — copy-voice.md:409-419).
 */
@Composable
private fun CitedDoorRow(count: Int, onOpen: () -> Unit, testTag: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(
                role = Role.Button,
                onClickLabel = "Manage the $count ${if (count == 1) "citation" else "citations"}",
                onClick = onOpen,
            )
            .padding(vertical = Space.x2)
            .testTag(testTag),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.x2),
    ) {
        Text(
            text = "References",
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.width(ACT_LABEL_WIDTH),
        )
        Text(
            text = "$count cited",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        ActsCount(count = count, noun = "citation")
    }
}

/** A row that is still an offer: the gesture, and what it would cost. */
@Composable
private fun OfferRow(text: String, onClick: () -> Unit, testTag: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = Space.x1),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.x2),
    ) {
        InlineAction(
            text = text,
            onClick = onClick,
            modifier = Modifier.weight(1f),
            testTag = testTag,
        )
        Text(
            text = "1 more",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/**
 * `ComposeKeyAbsent` at comment scale.
 *
 * The post's card offers "Keep the draft, restore later"; a comment has
 * no draft to keep (jakob 2026-09-01), so the second pill says only what
 * it does. Promising a draft that is not written would be worse than the
 * plainer word.
 */
@Composable
private fun ReplyKeyAbsentCard(onRestoreKey: () -> Unit, onLeave: () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(MaterialTheme.shapes.medium)
            .background(MaterialTheme.colorScheme.tertiaryContainer)
            .padding(Space.x4)
            .testTag("reply_key_absent"),
        verticalArrangement = Arrangement.spacedBy(Space.x3),
    ) {
        Text(
            text = "Your key isn't in this app",
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onTertiaryContainer,
        )
        CograButton(
            text = "Restore the key",
            onClick = onRestoreKey,
            modifier = Modifier.fillMaxWidth(),
            testTag = "reply_restore_key",
        )
        CograButton(
            text = "Leave",
            onClick = onLeave,
            kind = ButtonKind.Text,
            modifier = Modifier.fillMaxWidth(),
            testTag = "reply_key_absent_leave",
        )
    }
}

/**
 * `ReplyPad` — where the author stands on what they are answering.
 *
 * **This is the pad, not the post seal's slider.** `ComposePad` is a
 * documented divergence because a post's `pDirected` is a field of the
 * record being authored rather than a stance toward anything. A reply's
 * two parameters are exactly a stance toward the thing it answers, so
 * the board draws the real two-axis field and this draws the same one
 * the stance control does — the edges carrying the board's own words,
 * because the seal has no anchors row to learn the axes from.
 *
 * **It parks over the page; it is not a drawer.** `ReplyPadBody`
 * (`design/designs/canonical/screens/_shared.jsx`) draws a rounded card
 * inset from both edges and sitting off the bottom, over a wash that
 * covers the seal — and design/readme.md §"Fixed elements" gives the
 * rule the whole product's pads obey: the same place every time,
 * because muscle memory is part of the control. The caller owns the
 * wash and the parking; this draws the card.
 */
@Composable
internal fun ReplyPad(
    pDirected: Double,
    pInterest: Double,
    onChange: (Double, Double) -> Unit,
    onSet: () -> Unit,
    onCancel: () -> Unit,
    onHelp: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(PAD_CORNER))
            .background(MaterialTheme.colorScheme.surfaceContainerHigh)
            .padding(Space.x4)
            .testTag("reply_pad"),
        verticalArrangement = Arrangement.spacedBy(Space.x3),
    ) {
        Box(Modifier.fillMaxWidth()) {
            // The readout clears the corner the `?` sits in, so the two
            // never collide.
            Column(modifier = Modifier.padding(end = PAD_HELP_GUTTER)) {
                Text(
                    text = HelpTopic.TowardWhatYouAnswer.title,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.testTag("reply_pad_target"),
                )
                StanceReading(StancePoint(pDirected, pInterest))
            }
            HelpDot(
                onHelp = onHelp,
                contentDescription = HelpTopic.TowardWhatYouAnswer.title,
                modifier = Modifier.align(Alignment.TopEnd),
                testTag = "reply_pad_help",
            )
        }
        // The master field, stretched (`alignSelf: stretch`): its four pole
        // words stand in the gutters around it, never inside it where the
        // knob would cover them (StancePad.jsx, the 2026-09-15 ruling).
        StancePadField(
            pick = StancePoint(pDirected, pInterest),
            onPick = { onChange(it.directed, it.interest) },
            testTag = "reply_pad_field",
            modifier = Modifier.fillMaxWidth(),
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(Space.x2, Alignment.End),
        ) {
            CograButton("Cancel", onCancel, kind = ButtonKind.Text, testTag = "reply_pad_cancel")
            CograButton("Set", onSet, testTag = "reply_pad_set")
        }
    }
}

/**
 * The seal row's own reading: the face, then the pair, in the one string
 * a settings row carries (`ReplySeal`, `_shared.jsx:785`). The row's
 * announcement therefore names the emoji rather than the anchor's words
 * — the pad's readout, which is where the pick is actually made, says
 * both.
 */
@Composable
private fun stanceRowReading(pick: StancePoint): String =
    "${bundleReadout(pick, EMPTY_PICK_LABEL).emoji} ${pick.pair()}"

/**
 * THE PAIR WITH THE FACE IT READS AS — the anchor nearest the pick, one
 * type step up, beside the numbers (`ReplyPad`, `_shared.jsx:738-745`).
 *
 * A stance is always accompanied by words (design.md §10) and the face
 * rides on top of them, so the emoji leaves the semantics tree and the
 * readout announces the anchor's words plus both axes — the same split
 * the bloomed stance control's own readout runs, off the same twenty
 * anchors, so one face means one thing across the app.
 */
@Composable
private fun StanceReading(pick: StancePoint) {
    val anchor = bundleReadout(pick, EMPTY_PICK_LABEL)
    val words = stringResource(anchor.label)
    val spoken = pick.reading()
    Row(
        verticalAlignment = Alignment.Bottom,
        horizontalArrangement = Arrangement.spacedBy(Space.x2),
        // One readout, announced once and in words: the face's own name
        // and a bare pair of numbers are both noise read aloud.
        modifier = Modifier
            .semantics(mergeDescendants = true) { contentDescription = "$words, $spoken" }
            .testTag("reply_pad_reading"),
    ) {
        // The face sits one type step above the pair, which is the
        // board's own proportion for this readout.
        Text(
            text = anchor.emoji,
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.clearAndSetSemantics { },
        )
        Text(
            text = pick.pair(),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.clearAndSetSemantics { },
        )
    }
}

/** `--radius-extra-large`, the rung every parked pad and sheet wears. */
private val PAD_CORNER = 28.dp

/** What the readout leaves clear of the `?` in the corner (`_shared.jsx`). */
private val PAD_HELP_GUTTER = 40.dp

/** The act block's label column, read off `ReplySeal`. */
private val ACT_LABEL_WIDTH = 76.dp

/** The act block's doors: the two adds, the managers behind the counted rows, and a citation's own row. */
private data class ReplyActDoors(
    val onAddTag: () -> Unit,
    val onOpenTags: () -> Unit,
    val onCite: () -> Unit,
    val onTuneReference: (String) -> Unit,
    val onOpenCited: () -> Unit,
    val onRemoveReference: (String) -> Unit,
)
