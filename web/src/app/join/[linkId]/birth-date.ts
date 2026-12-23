// Join's date of birth as typed: three fields, sent as one `YYYY-MM-DD`
// (schema `RegisterInput.dateOfBirth`). Only whether the date exists is
// decided here, and a date more than 120 years back does not (Join.md:137);
// who is old enough is the server's answer alone (auth.md "The age check").
// The date is never written anywhere on the device.

export type BirthDate = { readonly day: string; readonly month: string; readonly year: string };

export const NO_BIRTH_DATE: BirthDate = { day: "", month: "", year: "" };

const DAY_OR_MONTH = /^\d{1,2}$/;
const YEAR = /^\d{4}$/;
const OLDEST_YEARS_BACK = 120;

/** The date in the contract's zero-padded form, or null where the three name no date that exists. */
export function birthDateWire(typed: BirthDate, today: Date = new Date()): string | null {
  const day = typed.day.trim();
  const month = typed.month.trim();
  const year = typed.year.trim();
  if (!DAY_OR_MONTH.test(day) || !DAY_OR_MONTH.test(month) || !YEAR.test(year)) return null;
  // `setUTCFullYear` takes the year as written, and rolls a day or month past
  // its end over into the next one, which the read-back then shows.
  const date = new Date(0);
  date.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
  if (date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day)) return null;
  if (isBeforeOldest(Number(year), Number(month), Number(day), today)) return null;
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

// Year, month and day compared as numbers against today's UTC date, so a
// 29 February needs no rule of its own.
function isBeforeOldest(year: number, month: number, day: number, today: Date): boolean {
  const oldestYear = today.getUTCFullYear() - OLDEST_YEARS_BACK;
  if (year !== oldestYear) return year < oldestYear;
  const todayMonth = today.getUTCMonth() + 1;
  if (month !== todayMonth) return month < todayMonth;
  return day < today.getUTCDate();
}
