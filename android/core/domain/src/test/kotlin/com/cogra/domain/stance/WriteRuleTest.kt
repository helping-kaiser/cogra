// Which refusals a signing surface reads as the write rule's notice
// (WriteRuleFailed.md:13): the contract's `WRITE_RULE_FAILED` alone, never
// the `RATE_LIMITED` of things that are not a signed act (round 87, limits C).

package com.cogra.domain.stance

import com.cogra.domain.ErrorCode
import com.cogra.domain.UserError
import com.google.common.truth.Truth.assertThat
import org.junit.Test

class WriteRuleTest {

    @Test
    fun theContractsWriteRuleRefusalIsTheWriteRule() {
        assertThat(isWriteRule(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "spent")))).isTrue()
    }

    @Test
    fun aRateLimitIsNeverTheWriteRule() {
        assertThat(isWriteRule(listOf(UserError(ErrorCode.RATE_LIMITED, "slow down")))).isFalse()
    }

    @Test
    fun anyOtherRefusalIsNotTheWriteRule() {
        assertThat(isWriteRule(listOf(UserError(ErrorCode.BAD_INPUT, "no")))).isFalse()
        assertThat(isWriteRule(emptyList())).isFalse()
    }
}
