// The profile change registers in the `Didn't sign` seam (`DidntSignSeamModule`):
// its feeder and its kind's landing, contributed to the two sets with
// `@Binds @IntoSet` (Dagger multibindings).

package com.cogra.feature.profile

import com.cogra.domain.didntsign.DidntSignFeeder
import com.cogra.domain.didntsign.DidntSignKindHooks
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import dagger.multibindings.IntoSet

@Module
@InstallIn(SingletonComponent::class)
interface ProfileChangeFeederModule {
    @Binds
    @IntoSet
    fun profileChangeFeeder(feeder: ProfileChangeFeeder): DidntSignFeeder

    @Binds
    @IntoSet
    fun profileChangeKind(hooks: ProfileChangeKindHooks): DidntSignKindHooks
}
