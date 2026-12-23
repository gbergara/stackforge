import { tr } from "../i18n/core";
// [M89] Public holidays by country. Fixed dates, nth-weekday rules and Easter-based days. Western Easter by the
// Anonymous Gregorian algorithm (Meeus/Jones/Butcher, 1876); Orthodox Easter by Meeus's Julian algorithm + the
// Julian→Gregorian offset (13 days from 1900 to 2099). National holidays only (no regional ones); lunar and Islamic
// holidays are not modelled. Ukraine: no public holidays off work under martial law from 24 Feb 2022.
import type { GameState, Person } from "./types";
import { dateOf } from "./core";
import { worldOf } from "./data/world";
import { workPlace } from "./people";

type H = string | [string, number, number?];
const BASE: Record<string, H[]> = {
  ES: ["1-1", "1-6", "GF", "5-1", "8-15", "10-12", "11-1", "12-6", "12-8", "12-25"],
  PT: [
    "1-1",
    "GF",
    "4-25",
    "5-1",
    ["CC", 1990, 2012],
    ["CC", 2016],
    "6-10",
    "8-15",
    ["10-5", 1990, 2012],
    ["10-5", 2016],
    ["11-1", 1990, 2012],
    ["11-1", 2016],
    ["12-1", 1990, 2012],
    ["12-1", 2016],
    "12-8",
    "12-25",
  ],
  FR: ["1-1", "EM", "5-1", "5-8", "AS", ["WM", 1990, 2004], ["WM", 2008], "7-14", "8-15", "11-1", "11-11", "12-25"],
  DE: ["1-1", "GF", "EM", "5-1", "AS", "WM", "10-3", "12-25", "12-26"],
  GB: ["1-1", "GF", "EM", "1Mon-5", "LMon-5", "LMon-8", "12-25", "12-26"],
  IT: ["1-1", "1-6", "EM", "4-25", "5-1", "6-2", "8-15", "11-1", "12-8", "12-25", "12-26"],
  PL: ["1-1", ["1-6", 2011], "EM", "5-1", "5-3", "CC", "8-15", "11-1", "11-11", "12-25", "12-26"],
  EE: ["1-1", "2-24", "GF", "5-1", "6-23", "6-24", "8-20", ["12-24", 2005], "12-25", "12-26"],
  RO: ["1-1", "1-2", ["1-24", 2017], "OEM", "5-1", ["6-1", 2017], "OWM", ["8-15", 2009], ["11-30", 2012], "12-1", "12-25", "12-26"],
  UA: ["1-1", ["1-7", 1990, 2023], "3-8", "OEM", "5-1", "5-9", "OWM", "6-28", "8-24", ["10-14", 2015], ["12-25", 2017]],
  IN: ["1-26", "8-15", "10-2"],
  MX: [
    "1-1",
    ["2-5", 1990, 2005],
    ["1Mon-2", 2006],
    ["3-21", 1990, 2005],
    ["3Mon-3", 2006],
    "5-1",
    "9-16",
    ["11-20", 1990, 2005],
    ["3Mon-11", 2006],
    "12-25",
  ],
  AR: ["1-1", ["CM", 2011], ["CT", 2011], "3-24", "GF", "4-2", "5-1", "5-25", "6-20", "7-9", "12-8", "12-25"],
  BR: ["1-1", "CM", "CT", "GF", "4-21", "5-1", "CC", "9-7", "10-12", "11-2", "11-15", ["11-20", 2024], "12-25"],
  NG: ["1-1", "GF", "EM", "5-1", ["5-29", 2000, 2018], ["6-12", 2019], "10-1", "12-25", "12-26"],
};
export const holidayList = (cc: string): H[] => BASE[cc] ?? worldOf(cc)?.hol ?? [];

/** Western Easter Sunday (month 1–12, day). */
export function easter(y: number): [number, number] {
  const a = y % 19,
    b = Math.floor(y / 100),
    c = y % 100,
    d = Math.floor(b / 4),
    e = b % 4,
    f = Math.floor((b + 8) / 25),
    g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4),
    k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7,
    m = Math.floor((a + 11 * h + 22 * l) / 451);
  return [Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1];
}
/** Orthodox Easter Sunday in the Gregorian calendar. */
export function orthodoxEaster(y: number): [number, number] {
  const a = y % 4,
    b = y % 7,
    c = y % 19,
    d = (19 * c + 15) % 30,
    e = (2 * a + 4 * b - d + 34) % 7;
  const jm = Math.floor((d + e + 114) / 31),
    jd = ((d + e + 114) % 31) + 1;
  const g = new Date(Date.UTC(y, jm - 1, jd + 13));
  return [g.getUTCMonth() + 1, g.getUTCDate()];
}
const OFF: Record<string, number> = { GF: -2, HT: -3, EM: 1, AS: 39, WM: 50, CC: 60, CM: -48, CT: -47 };
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const key = (d: Date) => `${d.getUTCMonth() + 1}-${d.getUTCDate()}`;
const cache = new Map<string, Map<string, string>>();
/** Holidays of a country in a year: "M-D" → the rule that produced it. */
export function holidaysIn(cc: string, y: number): Map<string, string> {
  const ck = cc + y;
  if (cache.has(ck)) return cache.get(ck)!;
  const out = new Map<string, string>();
  const [em, ed] = easter(y),
    [om, od] = orthodoxEaster(y);
  for (const h of holidayList(cc)) {
    const [code, from, to] = typeof h === "string" ? [h, 0, 9999] : [h[0], h[1], h[2] ?? 9999];
    if (y < from || y > to) continue;
    let m;
    if ((m = /^(O?)(GF|HT|EM|AS|WM|CC|CM|CT)(?:\+(\d+))?$/.exec(code))) {
      const [mm, dd] = m[1] ? [om, od] : [em, ed];
      out.set(key(new Date(Date.UTC(y, mm - 1, dd + OFF[m[2]] + (m[3] ? +m[3] : 0)))), code);
    } else if (code === "OCM") out.set(key(new Date(Date.UTC(y, om - 1, od - 48))), code);
    else if ((m = /^([1-5L])(Mon|Tue|Wed|Thu|Fri)-(\d+)(\*)?$/.exec(code))) {
      const mon = +m[3] - 1,
        wd = DOW.indexOf(m[2]);
      if (m[4]) {
        const d = new Date(Date.UTC(y, mon, 24));
        while (d.getUTCDay() !== wd) d.setUTCDate(d.getUTCDate() - 1);
        out.set(key(d), code);
        continue;
      } // the Monday before 25 May (Victoria Day)
      if (m[1] === "L") {
        const d = new Date(Date.UTC(y, mon + 1, 0));
        while (d.getUTCDay() !== wd) d.setUTCDate(d.getUTCDate() - 1);
        out.set(key(d), code);
      } else {
        const d = new Date(Date.UTC(y, mon, 1));
        while (d.getUTCDay() !== wd) d.setUTCDate(d.getUTCDate() + 1);
        d.setUTCDate(d.getUTCDate() + 7 * (+m[1] - 1));
        out.set(key(d), code);
      }
    } else out.set(code, code);
  }
  if (cc === "UA" && y >= 2022) {
    out.clear();
    if (y === 2022) for (const k of ["1-1", "1-7", "3-8"]) out.set(k, k);
  }
  cache.set(ck, out);
  return out;
}
export function isHoliday(cc: string, d: Date) {
  return holidaysIn(cc, d.getFullYear()).has(`${d.getMonth() + 1}-${d.getDate()}`);
}
/** Is today a public holiday where this person works? */
export const onHoliday = (s: GameState, p: Person, day = s.day) => isHoliday(workPlace(s, p).cc, dateOf(s, day));
/** Public holidays falling on weekdays in a year (for comparisons). */
export function weekdayHolidays(cc: string, y: number) {
  let n = 0;
  for (const k of holidaysIn(cc, y).keys()) {
    const [m, d] = k.split("-").map(Number);
    const w = new Date(y, m - 1, d).getDay();
    if (w !== 0 && w !== 6) n++;
  }
  return n;
}

const MOVE: Record<string, string> = {
  GF: "Good Friday",
  HT: "Maundy Thursday",
  EM: "Easter Monday",
  AS: "Ascension Day",
  WM: "Whit Monday",
  CC: "Corpus Christi",
  CM: "Carnival Monday",
  CT: "Carnival Tuesday",
  OCM: "Clean Monday",
};
const COMMON: Record<string, string> = {
  "1-1": "New Year's Day",
  "1-6": "Epiphany",
  "5-1": "Labour Day",
  "8-15": "Assumption Day",
  "11-1": "All Saints' Day",
  "12-8": "Immaculate Conception",
  "12-24": "Christmas Eve",
  "12-25": "Christmas Day",
  "12-26": "Boxing Day",
  "12-31": "New Year's Eve",
  "1-7": "Orthodox Christmas",
  "3-8": "Women's Day",
};
const NATIONAL: Record<string, Record<string, string>> = {
  ES: { "10-12": "Hispanic Day", "12-6": "Constitution Day", "12-26": "" },
  PT: { "4-25": "Freedom Day", "6-10": "Portugal Day", "10-5": "Republic Day", "12-1": "Restoration of Independence" },
  FR: { "5-8": "Victory in Europe Day", "7-14": "Bastille Day", "11-11": "Armistice Day" },
  DE: { "10-3": "German Unity Day", "12-26": "Second Christmas Day" },
  IT: { "4-25": "Liberation Day", "6-2": "Republic Day", "12-26": "St Stephen's Day" },
  PL: { "5-3": "Constitution Day", "11-11": "Independence Day", "12-26": "Second Christmas Day" },
  EE: { "2-24": "Independence Day", "6-23": "Victory Day", "6-24": "Midsummer Day", "8-20": "Restoration of Independence" },
  RO: {
    "1-2": "New Year (second day)",
    "1-24": "Union Day",
    "6-1": "Children's Day",
    "11-30": "St Andrew's Day",
    "12-1": "Great Union Day",
  },
  UA: { "5-9": "Victory Day", "6-28": "Constitution Day", "8-24": "Independence Day", "10-14": "Defenders' Day" },
  IN: { "1-26": "Republic Day", "8-15": "Independence Day", "10-2": "Gandhi Jayanti" },
  MX: { "2-5": "Constitution Day", "3-21": "Benito Juárez's birthday", "9-16": "Independence Day", "11-20": "Revolution Day" },
  AR: { "3-24": "Day of Remembrance", "4-2": "Malvinas Day", "5-25": "May Revolution", "6-20": "Flag Day", "7-9": "Independence Day" },
  BR: {
    "4-21": "Tiradentes",
    "9-7": "Independence Day",
    "10-12": "Our Lady of Aparecida",
    "11-2": "All Souls' Day",
    "11-15": "Republic Day",
    "11-20": "Black Consciousness Day",
  },
  NG: { "5-29": "Democracy Day", "6-12": "Democracy Day", "10-1": "Independence Day" },
  US: { "7-4": "Independence Day", "11-11": "Veterans Day" },
  GB: {},
  IE: { "3-17": "St Patrick's Day" },
  NL: { "4-27": "King's Day", "4-30": "Queen's Day", "5-5": "Liberation Day" },
  CZ: {
    "5-8": "Liberation Day",
    "7-5": "Saints Cyril and Methodius",
    "7-6": "Jan Hus Day",
    "9-28": "Statehood Day",
    "10-28": "Independence Day",
    "11-17": "Freedom and Democracy Day",
  },
  GR: { "3-25": "Independence Day", "10-28": "Ochi Day" },
  TR: { "4-23": "National Sovereignty Day", "5-19": "Youth Day", "8-30": "Victory Day", "10-29": "Republic Day" },
};
/** The holiday's name from its rule code. */
export function holidayLabel(cc: string, code: string): string {
  const m = /^(O?)(GF|HT|EM|AS|WM|CC|CM|CT)/.exec(code);
  if (m) return (m[1] ? "Orthodox " : "") + MOVE[m[2]];
  if (MOVE[code]) return MOVE[code];
  if (/^[1-5L](Mon|Tue|Wed|Thu|Fri)-\d+/.test(code))
    return cc === "GB" ? tr("Bank holiday") : cc === "US" || cc === "CA" ? tr("Federal holiday") : tr("Public holiday");
  return NATIONAL[cc]?.[code] || COMMON[code] || tr("National holiday");
}
/** The name of today's public holiday where this person works, if any. */
export function holidayName(s: GameState, p: Person, day = s.day) {
  const d = dateOf(s, day),
    cc = workPlace(s, p).cc,
    code = holidaysIn(cc, d.getFullYear()).get(`${d.getMonth() + 1}-${d.getDate()}`);
  return code ? holidayLabel(cc, code) : "";
}

/** [M109] Working days → calendar days: count forward from `from`, skipping weekends and the country's public holidays.
 * Client deadlines are agreed in working days (business days), as contracts usually are. */
export function calDaysFor(s: GameState, from: number, workdays: number, cc: string) {
  let d = from,
    n = 0;
  while (n < workdays && d - from < workdays * 3 + 30) {
    d++;
    const x = dateOf(s, d),
      w = x.getDay();
    if (w !== 0 && w !== 6 && !isHoliday(cc, x)) n++;
  }
  return d - from;
}
/** Working days between two days (after `from`, up to and including `to`). */
export function workdaysBetween(s: GameState, from: number, to: number, cc: string) {
  let n = 0;
  for (let d = from + 1; d <= to; d++) {
    const x = dateOf(s, d),
      w = x.getDay();
    if (w !== 0 && w !== 6 && !isHoliday(cc, x)) n++;
  }
  return n;
}
