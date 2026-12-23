//! ´mod:module:age´
//!
//! The age check of a registration (auth.md "The age check"): nobody under
//! 18 can register.
//!
//! The date of birth lives only inside the check. It is taken as a
//! [`DateOfBirth`], whose `Debug` prints no digit of it; the check answers
//! passed or one of two refusals, neither of which carries the date; and
//! the store is told only that the check passed.

use std::fmt;

use chrono::{Datelike, NaiveDate};

/// The age an applicant must have reached.
const MINIMUM_AGE_YEARS: i32 = 18;

/// A date of birth as the applicant sent it, not yet read. It has no way
/// out but [`DateOfBirth::check`], and its `Debug` is redacted, so a
/// struct that carries one can be logged without carrying the date along.
#[derive(Clone)]
pub struct DateOfBirth(String);

impl From<String> for DateOfBirth {
    fn from(sent: String) -> Self {
        Self(sent)
    }
}

impl fmt::Debug for DateOfBirth {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("DateOfBirth(redacted)")
    }
}

/// Why the check refused. Neither case says which date was sent.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum AgeRefusal {
    #[error("not a calendar date in the form YYYY-MM-DD")]
    NotADate,
    #[error("the account can't be created")]
    Underage,
}

impl DateOfBirth {
    /// Whether the holder is past the minimum age on `today`, the UTC date.
    ///
    /// The birthday itself is still refused: on that UTC date it is the
    /// day before in the time zones west of Greenwich, so the applicant
    /// may not have reached it yet. One UTC day later every time zone has.
    /// A birthday on 29 February is counted on 1 March in a year without
    /// one.
    pub fn check(&self, today: NaiveDate) -> Result<(), AgeRefusal> {
        let born = self.date().ok_or(AgeRefusal::NotADate)?;
        let year = born.year() + MINIMUM_AGE_YEARS;
        let of_age = born
            .with_year(year)
            .or_else(|| NaiveDate::from_ymd_opt(year, 3, 1))
            .ok_or(AgeRefusal::NotADate)?;
        if today > of_age {
            Ok(())
        } else {
            Err(AgeRefusal::Underage)
        }
    }

    /// The calendar date, when the text is one: exactly `YYYY-MM-DD` (RFC
    /// 3339 `full-date`), from year 1 on. The shape is checked first
    /// because chrono's `%Y-%m-%d` also reads signs, spaces and single
    /// digits.
    fn date(&self) -> Option<NaiveDate> {
        let shaped = self.0.len() == 10
            && self.0.bytes().enumerate().all(|(at, byte)| match at {
                4 | 7 => byte == b'-',
                _ => byte.is_ascii_digit(),
            });
        if !shaped {
            return None;
        }
        NaiveDate::parse_from_str(&self.0, "%Y-%m-%d")
            .ok()
            .filter(|date| date.year() > 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(born: &str, today: &str) -> Result<(), AgeRefusal> {
        let today = today.parse().expect("a date");
        DateOfBirth::from(born.to_string()).check(today)
    }

    /// The day in doubt is refused: the check passes from the day after
    /// the eighteenth birthday, in UTC.
    ///
    /// The age check passes from the UTC day after the eighteenth birthday.
    /// ´claim:auth:the-age-check-passes-from-the-day-after-the-birthday´
    #[test]
    fn the_check_passes_from_the_day_after_the_birthday() {
        for today in ["2026-12-21", "2026-12-22"] {
            assert_eq!(check("2008-12-22", today), Err(AgeRefusal::Underage));
        }
        assert_eq!(check("2008-12-22", "2026-12-23"), Ok(()));
        assert_eq!(check("2008-12-31", "2027-01-01"), Ok(()));
        assert_eq!(check("1950-01-01", "2026-12-22"), Ok(()));
    }

    /// No year eighteen years after a leap year is one, so the birthday is
    /// always counted on 1 March.
    ///
    /// A 29 February birthday is counted on 1 March.
    /// ´claim:auth:a-leap-day-birthday-is-counted-on-the-first-of-march´
    #[test]
    fn a_leap_day_birthday_is_counted_on_the_first_of_march() {
        for today in ["2026-02-28", "2026-03-01"] {
            assert_eq!(check("2008-02-29", today), Err(AgeRefusal::Underage));
        }
        assert_eq!(check("2008-02-29", "2026-03-02"), Ok(()));
    }

    /// A date still to come is a calendar date, and nobody born on it is
    /// of age.
    ///
    /// A date of birth in the future is refused as under age.
    /// ´claim:auth:a-future-date-of-birth-is-under-age´
    #[test]
    fn a_future_date_is_under_age() {
        for born in ["2026-12-23", "9999-12-31"] {
            assert_eq!(check(born, "2026-12-22"), Err(AgeRefusal::Underage));
        }
    }

    /// One text per way of naming no calendar date in the one accepted form.
    ///
    /// Text that names no calendar date is refused as no date, never as under age.
    /// ´claim:auth:no-calendar-date-is-told-apart-from-under-age´
    #[test]
    fn no_calendar_date_is_no_date() {
        for born in [
            "",
            "1990-02-30",
            "1990-13-01",
            "1990-00-10",
            "1990-01-00",
            "1900-02-29",
            "0000-01-01",
            "1990-1-1",
            "01.01.1990",
            "19900101",
            "+990-01-01",
            " 990-01-01",
            "1990-01-01T00:00:00Z",
        ] {
            assert_eq!(check(born, "2026-12-22"), Err(AgeRefusal::NotADate));
        }
    }

    /// Debug output carries no part of the date, alone or inside the
    /// registration form that holds it.
    ///
    /// A date of birth's debug output carries no part of the date.
    /// ´claim:redaction:a-date-of-birth-never-prints´
    #[test]
    fn a_date_of_birth_never_prints() {
        let form = crate::onboarding::RegistrationInput {
            invite_link: uuid::Uuid::nil(),
            handle: "noa".into(),
            email: "noa@example.com".into(),
            password: "a strong password".into(),
            device_label: None,
            date_of_birth: Some("1991-07-23".to_string().into()),
        };
        let shown = format!("{form:?}");
        assert!(shown.contains("DateOfBirth(redacted)"), "{shown}");
        for part in ["1991", "07", "23"] {
            assert!(!shown.contains(part), "{shown}");
        }
    }
}
