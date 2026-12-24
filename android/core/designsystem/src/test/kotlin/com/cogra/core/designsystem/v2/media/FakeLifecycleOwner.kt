package com.cogra.core.designsystem.v2.media

import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry

/** A lifecycle a test moves by hand through [registry]. */
internal class FakeLifecycleOwner : LifecycleOwner {
    // `createUnsafe` is the registry's own documented testing
    // constructor: it drops the main-thread assertions a real owner
    // relies on.
    val registry: LifecycleRegistry = LifecycleRegistry.createUnsafe(this)

    override val lifecycle: Lifecycle get() = registry
}
