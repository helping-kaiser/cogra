package com.cogra.core.designsystem.v2.atom

import androidx.compose.material3.ColorScheme
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PointMode
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.luminance
import kotlin.math.hypot
import kotlin.math.max

/**
 * THE WALK (`design/components/brand/WalkDrawing.jsx`): one orange dot, the
 * pick, and dotted footpaths out of it. The composition is data, never
 * generated; every number here is the master's, in its own field's units.
 *
 * This is the drawing at rest. The master's reach dots and its pointer answer
 * belong to the landing, which the app does not have.
 */
internal data class WalkDot(val x: Float, val y: Float, val r: Float)

/** A dot a trail leads to: [from] is the dot before it, [bend] and [wig] the trail's two turns. */
internal data class WalkStep(val dot: WalkDot, val bend: Float, val wig: Float, val from: Int = 0)

/** A dot of the quiet field standing around the walk. */
internal data class WalkFieldDot(val dot: WalkDot, val alt: Boolean = false)

internal data class WalkSteps(
    val pick: WalkDot,
    val near: List<WalkStep>,
    val second: List<WalkStep>,
    val third: List<WalkStep>,
    val field: List<WalkFieldDot>,
)

/** What a piece of the drawing is, which is what colours it. */
internal enum class WalkRole { Pick, Near, Second, Third, Field, FieldAlt }

/** A dotted trail: its dots' centres along the curve, and the diameter they are drawn at. */
internal data class WalkTrail(val role: WalkRole, val points: List<Offset>, val width: Float)

/** A dot as it is drawn, its radius already scaled. */
internal data class WalkMark(val role: WalkRole, val centre: Offset, val radius: Float)

/** The resolved drawing in the field's units, trails under dots, each list in drawing order. */
internal data class WalkStill(
    val width: Float,
    val height: Float,
    val trails: List<WalkTrail>,
    val marks: List<WalkMark>,
)

/** How a trail of [role] is dotted: its [gap] from both dots, its dots' [spacing] and [width]. */
private class TrailLook(val role: WalkRole, val gap: Float, val spacing: Float, val width: Float)

private val NEAR_TRAIL = TrailLook(WalkRole.Near, gap = 14f, spacing = 13f, width = 5.2f)
private val SECOND_TRAIL = TrailLook(WalkRole.Second, gap = 12f, spacing = 11f, width = 4f)
private val THIRD_TRAIL = TrailLook(WalkRole.Third, gap = 10f, spacing = 10f, width = 3.2f)

/**
 * Resolves [steps] in a window [width] by [height] from the field's origin,
 * every dot and trail drawn [dotScale] times its pinned size. Without its
 * [pick] the walks leave the pick's place empty, for a head where something
 * else stands there.
 */
internal fun walkStill(
    steps: WalkSteps,
    width: Float,
    height: Float,
    dotScale: Float,
    pick: Boolean = true,
): WalkStill {
    val k = dotScale
    fun scaled(dot: WalkDot) = dot.copy(r = dot.r * k)
    fun trail(look: TrailLook, from: WalkDot, step: WalkStep) = WalkTrail(
        role = look.role,
        points = trailCurve(scaled(from), scaled(step.dot), step, look.gap * k).every(look.spacing * k),
        width = look.width * k,
    )
    fun mark(role: WalkRole, dot: WalkDot) = WalkMark(role, Offset(dot.x, dot.y), dot.r * k)
    val trails = buildList {
        steps.near.forEach { add(trail(NEAR_TRAIL, steps.pick, it)) }
        steps.second.forEach { add(trail(SECOND_TRAIL, steps.near[it.from].dot, it)) }
        steps.third.forEach { step -> steps.beforeThird(step)?.let { add(trail(THIRD_TRAIL, it, step)) } }
    }
    val marks = buildList {
        steps.fieldInside(width, height, k).forEach {
            add(mark(if (it.alt) WalkRole.FieldAlt else WalkRole.Field, it.dot))
        }
        steps.second.forEach { add(mark(WalkRole.Second, it.dot)) }
        steps.third.forEach { add(mark(WalkRole.Third, it.dot)) }
        steps.near.forEach { add(mark(WalkRole.Near, it.dot)) }
        if (pick) add(mark(WalkRole.Pick, steps.pick))
    }
    return WalkStill(width, height, trails, marks)
}

/** The dot a third step grows from: the first second step out of the same near dot. */
private fun WalkSteps.beforeThird(step: WalkStep): WalkDot? = second.firstOrNull { it.from == step.from }?.dot

/**
 * The field dots this window keeps: one is dropped where it would cross the
 * drawing's edge, stand on a trail, or crowd a dot of the walk.
 */
@Suppress("MagicNumber")
private fun WalkSteps.fieldInside(width: Float, height: Float, k: Float): List<WalkFieldDot> {
    val lit = listOf(pick) + (near + second + third).map { it.dot }
    val walked = near.map { trailCurve(pick, it.dot, it) } +
        second.map { trailCurve(near[it.from].dot, it.dot, it) } +
        third.mapNotNull { step -> beforeThird(step)?.let { trailCurve(it, step.dot, step) } }
    val path = walked.flatMap { curve -> (0..20).map { curve.at(it / 20f) } }
    return field.filter { (dot) ->
        val reach = dot.r * k + 6f
        dot.x >= reach && dot.x <= width - reach && dot.y >= reach && dot.y <= height - reach &&
            path.all { hypot(it.x - dot.x, it.y - dot.y) > 44f } &&
            lit.all { hypot(it.x - dot.x, it.y - dot.y) > 64f }
    }
}

internal data class WalkCurve(val start: Offset, val c1: Offset, val c2: Offset, val end: Offset) {
    @Suppress("MagicNumber")
    fun at(t: Float): Offset {
        val u = 1f - t
        return start * (u * u * u) + c1 * (3f * u * u * t) + c2 * (3f * u * t * t) + end * (t * t * t)
    }
}

/**
 * A trail from [a] to [b]: a cubic with two turns, stopping [gap] short of
 * both dots; with no [gap] it runs from centre to centre, which is what the
 * field's clearings are measured from.
 */
@Suppress("MagicNumber")
internal fun trailCurve(a: WalkDot, b: WalkDot, step: WalkStep, gap: Float? = null): WalkCurve {
    val from = Offset(a.x, a.y)
    val to = Offset(b.x, b.y)
    val length = (to - from).getDistance()
    val along = (to - from) / length
    val across = Offset(-along.y, along.x) * length
    val start = if (gap == null) from else from + along * (a.r + gap)
    val end = if (gap == null) to else to - along * (b.r + gap)
    return WalkCurve(
        start = start,
        c1 = start + (end - start) / 3f + across * step.bend,
        c2 = start + (end - start) * 2f / 3f + across * step.wig,
        end = end,
    )
}

/**
 * The points standing [spacing] apart along the curve, from its start. The
 * master writes them as a dash of no length under a round cap, which Android's
 * path effect does not promise to paint; as points they always are.
 */
@Suppress("MagicNumber")
internal fun WalkCurve.every(spacing: Float): List<Offset> {
    val points = mutableListOf(start)
    var walked = 0f
    var last = start
    for (i in 1..CURVE_PIECES) {
        val next = at(i / CURVE_PIECES.toFloat())
        val piece = (next - last).getDistance()
        while (points.size * spacing <= walked + piece) {
            points += last + (next - last) * ((points.size * spacing - walked) / piece)
        }
        walked += piece
        last = next
    }
    return points
}

private const val CURVE_PIECES = 200

/**
 * Fills the canvas with [still], centred and cut at the canvas's edges where
 * the two shapes differ (the master's `xMidYMid slice`).
 */
internal fun DrawScope.drawWalk(still: WalkStill, colors: Map<WalkRole, Color>) {
    val fill = max(size.width / still.width, size.height / still.height)
    clipRect {
        withTransform({
            translate((size.width - still.width * fill) / 2f, (size.height - still.height * fill) / 2f)
            scale(fill, fill, pivot = Offset.Zero)
        }) {
            still.trails.forEach {
                drawPoints(
                    points = it.points,
                    pointMode = PointMode.Points,
                    color = colors.getValue(it.role),
                    strokeWidth = it.width,
                    cap = StrokeCap.Round,
                )
            }
            still.marks.forEach { drawCircle(colors.getValue(it.role), it.radius, it.centre) }
        }
    }
}

/**
 * Whether the painted scheme is the dark one. Read off the scheme itself: the
 * reader's theme choice can differ from the system's.
 */
@Suppress("MagicNumber")
internal val ColorScheme.isDark: Boolean get() = surface.luminance() < 0.5f

/** The walk's roles. On the wash the whole field takes one ink, since the plain ground's two are lost on it. */
internal fun ColorScheme.walkColors(onWash: Boolean): Map<WalkRole, Color> {
    val dark = isDark
    val field = when {
        onWash -> if (dark) surfaceVariant else surfaceContainerHigh
        else -> if (dark) surfaceContainerHigh else surfaceContainerHighest
    }
    val fieldAlt = when {
        onWash -> field
        else -> if (dark) surfaceContainerHighest else outlineVariant
    }
    return mapOf(
        WalkRole.Pick to primaryContainer,
        WalkRole.Near to primary,
        WalkRole.Second to if (dark) inversePrimary else secondaryContainer,
        WalkRole.Third to tertiaryContainer,
        WalkRole.Field to field,
        WalkRole.FieldAlt to fieldAlt,
    )
}
