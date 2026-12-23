// The date of birth the joining form asks for (auth.md "The age check"):
// three typed fields, sent to the server as `YYYY-MM-DD`. The age rule is
// the server's alone; the client only says whether the three name a date.
// A date of birth is held in memory only, never stored or logged.

package com.cogra.domain

import java.time.DateTimeException
import java.time.LocalDate
import java.time.ZoneOffset

/** What the Day, Month and Year fields hold, as typed. */
data class BirthDate(val day: String = "", val month: String = "", val year: String = "") {

    /** Each of the three holds a character. */
    val complete: Boolean get() = day.isNotEmpty() && month.isNotEmpty() && year.isNotEmpty()

    /**
     * The date as the contract's `YYYY-MM-DD`, or null where the three name
     * no date. The year is all four digits: a shorter one would be padded
     * into a year long past and pass as an age nobody typed.
     *
     * A date more than 120 years before [today] does not exist either
     * (Join.md:137); who is old enough stays the server's answer alone.
     * The years are added to the typed date: taken from a 29 February [today]
     * they would clamp to the 28th and let that day of 120 years ago pass.
     */
    fun iso(today: LocalDate = LocalDate.now(ZoneOffset.UTC)): String? {
        val d = number(day, DAY_OR_MONTH)
        val m = number(month, DAY_OR_MONTH)
        val y = number(year, YEAR)
        if (d == null || m == null || y == null) return null
        return try {
            LocalDate.of(y, m, d).takeUnless { it.plusYears(OLDEST_YEARS).isBefore(today) }?.toString()
        } catch (_: DateTimeException) {
            null
        }
    }

    /** Keeps a date of birth out of anything that prints a state object. */
    override fun toString(): String = "BirthDate(redacted)"

    private fun number(typed: String, shape: Regex): Int? = typed.trim().takeIf { shape.matches(it) }?.toInt()
}

private val DAY_OR_MONTH = Regex("[0-9]{1,2}")
private val YEAR = Regex("[0-9]{4}")
private const val OLDEST_YEARS = 120L
