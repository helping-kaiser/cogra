// THE `Didn't sign` FEEDER SEAM (the twin of web's `registerDidntSignFeeder` /
// `registerDidntSignKind`): a feeder registers by contributing its
// `DidntSignFeeder` and its kind's `DidntSignKindHooks` with `@Binds
// @IntoSet` from its own module. Declared here, apart from the bindings a
// test replaces, so the sets exist — empty — before the first feeder does
// (Dagger multibindings, `@Multibinds`).

package com.cogra.network.di

import com.cogra.domain.didntsign.DidntSignFeeder
import com.cogra.domain.didntsign.DidntSignKindHooks
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import dagger.multibindings.Multibinds

@Module
@InstallIn(SingletonComponent::class)
interface DidntSignSeamModule {
    @Multibinds
    fun didntSignFeeders(): Set<DidntSignFeeder>

    @Multibinds
    fun didntSignKindHooks(): Set<DidntSignKindHooks>
}
