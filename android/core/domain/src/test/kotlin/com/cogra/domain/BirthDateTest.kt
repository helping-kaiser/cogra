package com.cogra.domain

import com.google.common.truth.Truth.assertThat
import org.junit.Test
import java.time.LocalDate

/** The date of birth's shape on the client (auth.md "The age check"). */
class BirthDateTest {

    @Test
    fun aDateIsSentZeroPadded() {
        assertThat(BirthDate("7", "1", "1996").iso()).isEqualTo("1996-01-07")
        assertThat(BirthDate("07", "11", "1996").iso()).isEqualTo("1996-11-07")
        assertThat(BirthDate(" 29 ", "2", "2000").iso()).isEqualTo("2000-02-29")
    }

    @Test
    fun aDateThatDoesNotExistIsNone() {
        assertThat(BirthDate("31", "02", "1996").iso()).isNull()
        assertThat(BirthDate("29", "2", "1999").iso()).isNull()
        assertThat(BirthDate("1", "13", "1996").iso()).isNull()
        assertThat(BirthDate("0", "1", "1996").iso()).isNull()
    }

    @Test
    fun whatIsNotDigitsOrAFourDigitYearIsNone() {
        assertThat(BirthDate("1", "may", "1996").iso()).isNull()
        assertThat(BirthDate("+1", "1", "1996").iso()).isNull()
        assertThat(BirthDate("1", "1", "96").iso()).isNull()
        assertThat(BirthDate("001", "1", "1996").iso()).isNull()
        assertThat(BirthDate("١", "1", "1996").iso()).isNull()
    }

    @Test
    fun aDateExactlyAHundredAndTwentyYearsBackStillNamesADate() {
        assertThat(BirthDate("23", "12", "1906").iso(TODAY)).isEqualTo("1906-12-23")
    }

    @Test
    fun aDateOneDayMoreThanAHundredAndTwentyYearsBackNamesNone() {
        // Join.md:143.
        assertThat(BirthDate("22", "12", "1906").iso(TODAY)).isNull()
    }

    @Test
    fun onALeapDayTheDayBeforeTheLineNamesNoDate() {
        // Join.md:143: 28 February 1900 is a day more than 120 years before 29 February 2020.
        val leapDay = LocalDate.of(2020, 2, 29)
        assertThat(BirthDate("1", "3", "1900").iso(leapDay)).isEqualTo("1900-03-01")
        assertThat(BirthDate("28", "2", "1900").iso(leapDay)).isNull()
    }

    @Test
    fun aYearLongPastNamesNoDate() {
        assertThat(BirthDate("7", "11", "0096").iso(TODAY)).isNull()
    }

    @Test
    fun aDateOfALivingReaderPasses() {
        assertThat(BirthDate("7", "11", "1996").iso(TODAY)).isEqualTo("1996-11-07")
    }

    @Test
    fun itIsCompleteOnceEveryFieldHoldsACharacter() {
        assertThat(BirthDate("1", "1", "").complete).isFalse()
        assertThat(BirthDate("", "1", "1").complete).isFalse()
        assertThat(BirthDate("1", "", "1").complete).isFalse()
        assertThat(BirthDate("x", "x", "x").complete).isTrue()
    }

    @Test
    fun itNeverPrintsWhatItHolds() {
        assertThat(BirthDate("7", "11", "1996").toString()).doesNotContain("1996")
    }

    private companion object {
        val TODAY: LocalDate = LocalDate.of(2026, 12, 23)
    }
}
