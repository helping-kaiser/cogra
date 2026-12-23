// The enum fallbacks: a server value this build does not know maps to
// the explicit UNKNOWN variant — degrade, never a crash (the server's
// vocabulary can grow before the app updates).

package com.cogra.network

import com.cogra.crypto.Family
import com.cogra.domain.AccountState
import com.cogra.domain.ActFamily
import com.cogra.domain.WriteState
import com.cogra.network.graphql.type.RecordFamily
import com.cogra.network.graphql.type.StagedWriteState
import com.cogra.network.repo.toActFamily
import com.google.common.truth.Truth.assertThat
import org.junit.Test

class MappingTest {

    @Test
    fun unknownEnumValuesDegradeToUnknown() {
        assertThat(StagedWriteState.UNKNOWN__.toDomain()).isEqualTo(WriteState.UNKNOWN)
        assertThat(RecordFamily.UNKNOWN__.toDomain()).isEqualTo(Family.UNKNOWN)
        assertThat(com.cogra.network.graphql.type.AccountState.UNKNOWN__.toDomain())
            .isEqualTo(AccountState.UNKNOWN)
    }

    @Test
    fun knownEnumValuesMapByName() {
        assertThat(StagedWriteState.RELAYING.toDomain()).isEqualTo(WriteState.RELAYING)
        assertThat(RecordFamily.REGISTRATION.toDomain()).isEqualTo(Family.REGISTRATION)
    }

    /** The chronicle's families map by name; every other one, unknown included, is OTHER. */
    @Test
    fun aFamilyTheChronicleHasNoWordsForReadsOther() {
        val named = ActFamily.entries.map { it.name } - ActFamily.OTHER.name
        val served = RecordFamily.knownValues().toList() + RecordFamily.UNKNOWN__
        assertThat(served.map { it.rawValue }).containsAtLeastElementsIn(named)
        served.forEach { family ->
            val expected = if (family.rawValue in named) family.rawValue else ActFamily.OTHER.name
            assertThat(family.toActFamily().name).isEqualTo(expected)
        }
    }
}
