import { describe, expect, it } from "vitest";

import { birthDateWire } from "./birth-date";

const wire = (day: string, month: string, year: string) => birthDateWire({ day, month, year });

describe("birthDateWire", () => {
  it("pads the day and the month to the contract's YYYY-MM-DD", () => {
    expect(wire("7", "3", "1996")).toBe("1996-03-07");
    expect(wire("07", "11", "1996")).toBe("1996-11-07");
    expect(wire(" 7 ", " 3 ", " 1996 ")).toBe("1996-03-07");
  });

  it("knows the leap years", () => {
    expect(wire("29", "2", "1996")).toBe("1996-02-29");
    expect(wire("29", "2", "2000")).toBe("2000-02-29");
    expect(wire("29", "2", "1900")).toBeNull();
    expect(wire("29", "2", "1997")).toBeNull();
  });

  it("answers a date in the future as it stands, the server's to refuse", () => {
    expect(wire("1", "1", "2999")).toBe("2999-01-01");
  });

  it.each([
    ["31", "02", "1996"],
    ["31", "4", "1996"],
    ["0", "1", "1996"],
    ["1", "0", "1996"],
    ["1", "13", "1996"],
    ["32", "1", "1996"],
    ["1", "1", "96"],
    ["1", "1", "19960"],
    ["007", "1", "1996"],
    ["1", "May", "1996"],
    ["-1", "1", "1996"],
    ["1.5", "1", "1996"],
    [" ", "1", "1996"],
  ])("names no date for %j %j %j", (day, month, year) => {
    expect(wire(day, month, year)).toBeNull();
  });
});

describe("birthDateWire, a date more than 120 years back", () => {
  const today = new Date("2026-12-23T23:30:00Z");
  const back = (day: string, month: string, year: string, at: Date = today) =>
    birthDateWire({ day, month, year }, at);

  it("passes a normal date", () => {
    expect(back("7", "3", "1996")).toBe("1996-03-07");
  });

  it("passes the date exactly 120 years back", () => {
    expect(back("23", "12", "1906")).toBe("1906-12-23");
    expect(back("1", "1", "1907")).toBe("1907-01-01");
  });

  it.each([
    ["22", "12", "1906"],
    ["30", "11", "1906"],
    ["31", "12", "1905"],
    ["1", "1", "0096"],
  ])("names no date for %j %j %j", (day, month, year) => {
    expect(back(day, month, year)).toBeNull();
  });

  it("compares year, month and day as numbers on 29 February", () => {
    const leapDay = new Date("2020-02-29T12:00:00Z");
    expect(back("1", "3", "1900", leapDay)).toBe("1900-03-01");
    expect(back("28", "2", "1900", leapDay)).toBeNull();
  });
});
