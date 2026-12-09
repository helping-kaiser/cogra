package com.cogra.feature.settings

import com.google.common.truth.Truth.assertThat
import org.junit.Test
import java.io.File

/**
 * The About topics are the board's words, so the test reads them from the
 * board itself rather than from a second transcription that could drift
 * with the first. The module's test task declares `About.jsx` as an input
 * and runs from the module directory, which is what the relative path rests on.
 */
class AboutBoardTest {

    private val board = File("../../../design/designs/canonical/screens/About.jsx").readText()

    /** Each `<Topic title="…">{[ "…", … ]}</Topic>` of the board's Screen, in order. */
    private fun boardTopics(): List<AboutTopic> {
        val topic = Regex("""<Topic title="([^"]+)"[^>]*>\s*\{\[(.*?)]}""", RegexOption.DOT_MATCHES_ALL)
        val paragraph = Regex(""""((?:[^"\\]|\\.)*)"""")
        return topic.findAll(board).map { match ->
            AboutTopic(
                title = match.groupValues[1],
                answer = paragraph.findAll(match.groupValues[2]).map { it.groupValues[1] }.toList(),
            )
        }.toList()
    }

    @Test
    fun `the_board_parses_into_nine_topics`() {
        assertThat(boardTopics()).hasSize(9)
    }

    @Test
    fun `every_topic_reads_its_board_word_for_word`() {
        assertThat(AboutTopics).containsExactlyElementsIn(boardTopics()).inOrder()
    }

    // About.jsx:203-204: an applicant reads, and posts and gives opinions once in;
    // a closed application keeps the account, in a paragraph of its own.
    @Test
    fun `getting_in_says_an_applicant_reads_and_posts_once_in`() {
        val gettingIn = AboutTopics.single { it.key == "getting-in-and-being-let-in" }
        assertThat(gettingIn.answer[0]).endsWith(
            "you are an applicant: you can read everything, and you can post and give opinions once you're in.",
        )
        assertThat(gettingIn.answer[1])
            .isEqualTo("If your application is closed, your account stays — anyone can still vouch you in.")
        assertThat(gettingIn.answer.joinToString(" ")).doesNotContain("one post")
    }
}
