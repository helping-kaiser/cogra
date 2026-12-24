// WHAT A PROFILE CHANGE'S `Didn't sign` ROW KEEPS (seam 650 point 2: "the
// device keeps ... the picture ... locked with the key, only as long as the
// row exists"): enough to rebuild the change's prepare-time expectation once
// it is staged (Android keeps no `Expectation` at rest, a-ds1), and enough to
// sign it afresh while nothing of it is staged on the server. The row rides
// the draft's custody tier, so these bytes are sealed with the key and leave
// with the row. web's twin is `ProfileChangeKept` in `profile-change.ts`.

package com.cogra.feature.profile

import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.didntsign.FeederContent
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.profile.Setting
import com.cogra.domain.profile.SignedPicture
import com.cogra.domain.profile.SignedProfileFields
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.KnownMedia
import com.cogra.domain.signing.SentProfile
import com.cogra.domain.signing.profileExpectation
import com.cogra.domain.signing.profileUpdate
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.IOException

/** The feeder name a profile change's rows carry ([FeederContent.feeder]); web's `PROFILE_CHANGE_FEEDER`. */
const val PROFILE_CHANGE_FEEDER = "profileChange"

/** The shape [ProfileChangeKept] is written in; a row of another shape has no Retry. */
const val PROFILE_CHANGE_KEPT_VERSION = 1

/** The new picture once it is up: what a Retry prepares from, never uploading it twice. */
data class KeptAsset(val mediaId: String, val url: String?, val known: KnownMedia?)

/**
 * One profile change as its row keeps it.
 *
 * [pictureOnly] is the picture's own seal (AvatarSeal): its change re-states
 * the rest of the profile as it stands when it is prepared, so [sent] is
 * known only from then on. The edit's change (ProfileEditSeal) states every
 * field from its form, so [sent] is there from the press.
 */
data class ProfileChangeKept(
    val pictureOnly: Boolean,
    /** The profile's own id: the node the payload binds to; null until read. */
    val profileId: String?,
    /** The fields sent to prepare, exactly; null before the picture-only change re-stated them. */
    val sent: SentProfile?,
    /** The framed picture's bytes, for a fresh upload; the edit's picture is already up. */
    val picture: ProcessedPicture?,
    /** The new picture on the server, once up. */
    val asset: KeptAsset?,
) {
    /** What the asset's entry in the intent check is held to. */
    private val ledger: Map<String, KnownMedia>
        get() = asset?.known?.let { mapOf(asset.mediaId to it) }.orEmpty()

    /**
     * The prepare-time expectation, exactly as the seals build it
     * (`ProfileChangeSigning.sign`, `AvatarChangeSigning`); null until the
     * fields sent to prepare are known.
     */
    fun expectation(): Expectation? {
        val node = profileId ?: return null
        val fields = sent ?: return null
        return Expectation(listOf(profileUpdate(profileExpectation(node, fields, ledger))))
    }

    /**
     * What the head wears once the change is taken: the edit sets its whole
     * field set and the picture where it changed it; the picture's own change
     * only its picture (the fields it re-states are not the change's).
     */
    fun signedFields(): SignedProfileFields? {
        val picture = asset?.url?.let { Setting(SignedPicture(asset.mediaId, it)) }
        if (pictureOnly) return picture?.let { SignedProfileFields(avatar = it) }
        val fields = sent ?: return null
        return SignedProfileFields(
            displayName = fields.displayName,
            bio = Setting(fields.bio),
            websiteUrl = Setting(fields.websiteUrl),
            avatar = when (fields.avatar) {
                MediaFieldUpdate.Clear -> Setting(null)
                is MediaFieldUpdate.Set -> picture
                MediaFieldUpdate.Untouched -> null
            },
        )
    }

    /** Whether a fresh signing has anything to sign from: fields to send, or a picture to send up. */
    val signable: Boolean
        get() = if (pictureOnly) asset != null || picture != null else sent != null && profileId != null

    fun content(): FeederContent = FeederContent(PROFILE_CHANGE_FEEDER, PROFILE_CHANGE_KEPT_VERSION, encode())

    private fun encode(): ByteArray {
        val bytes = ByteArrayOutputStream()
        DataOutputStream(bytes).use { out ->
            out.writeBoolean(pictureOnly)
            out.writeNullable(profileId)
            out.writeBoolean(sent != null)
            sent?.let { s ->
                out.writeUTF(s.displayName)
                out.writeNullable(s.bio)
                out.writeNullable(s.websiteUrl)
                when (val avatar = s.avatar) {
                    MediaFieldUpdate.Untouched -> out.writeByte(AVATAR_UNTOUCHED)
                    MediaFieldUpdate.Clear -> out.writeByte(AVATAR_CLEAR)
                    is MediaFieldUpdate.Set -> {
                        out.writeByte(AVATAR_SET)
                        out.writeUTF(avatar.mediaId)
                    }
                }
            }
            out.writeBoolean(picture != null)
            picture?.let { p ->
                out.writeInt(p.width)
                out.writeInt(p.height)
                out.writeInt(p.bytes.size)
                out.write(p.bytes)
            }
            out.writeBoolean(asset != null)
            asset?.let { a ->
                out.writeUTF(a.mediaId)
                out.writeNullable(a.url)
                out.writeBoolean(a.known != null)
                a.known?.let { k ->
                    out.writeUTF(k.digest)
                    out.writeUTF(k.uploadDigest)
                    out.writeUTF(k.mime)
                }
            }
        }
        return bytes.toByteArray()
    }

    companion object {
        private const val AVATAR_UNTOUCHED = 0
        private const val AVATAR_CLEAR = 1
        private const val AVATAR_SET = 2

        /** What [content] kept, or null for another feeder, another version, or bytes this build cannot read. */
        fun of(content: FeederContent): ProfileChangeKept? {
            if (content.feeder != PROFILE_CHANGE_FEEDER || content.version != PROFILE_CHANGE_KEPT_VERSION) return null
            return try {
                DataInputStream(ByteArrayInputStream(content.data)).use { decode(it) }
            } catch (e: IOException) {
                logUnanswered("a kept change could not be decoded", e)
                null
            }
        }

        private fun decode(input: DataInputStream): ProfileChangeKept? {
            val pictureOnly = input.readBoolean()
            val profileId = input.readNullable()
            val sent = if (input.readBoolean()) {
                val displayName = input.readUTF()
                val bio = input.readNullable()
                val website = input.readNullable()
                val avatar = when (input.readByte().toInt()) {
                    AVATAR_UNTOUCHED -> MediaFieldUpdate.Untouched
                    AVATAR_CLEAR -> MediaFieldUpdate.Clear
                    AVATAR_SET -> MediaFieldUpdate.Set(input.readUTF())
                    else -> return null
                }
                SentProfile(displayName, bio, website, avatar)
            } else {
                null
            }
            val picture = if (input.readBoolean()) {
                val width = input.readInt()
                val height = input.readInt()
                val size = input.readInt()
                if (size < 0 || size > input.available()) return null
                ProcessedPicture(ByteArray(size).also { input.readFully(it) }, width, height)
            } else {
                null
            }
            val asset = if (input.readBoolean()) {
                val mediaId = input.readUTF()
                val url = input.readNullable()
                val known = if (input.readBoolean()) {
                    KnownMedia(input.readUTF(), input.readUTF(), input.readUTF())
                } else {
                    null
                }
                KeptAsset(mediaId, url, known)
            } else {
                null
            }
            // Trailing bytes are a shape this build did not write.
            if (input.available() != 0) return null
            return ProfileChangeKept(pictureOnly, profileId, sent, picture, asset)
        }
    }
}

private fun DataOutputStream.writeNullable(value: String?) {
    writeBoolean(value != null)
    value?.let { writeUTF(it) }
}

private fun DataInputStream.readNullable(): String? = if (readBoolean()) readUTF() else null
