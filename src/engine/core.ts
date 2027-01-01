import { tr, lang, locale } from "../i18n/core";
// Shared helpers: calendar, ids, feed, money. Every system imports from here.
import type { FeedItem, GameState, Person, Team } from "./types";
import { Rng } from "./rng";

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function dateOf(s: GameState, day = s.day): Date {
  const d = new Date(s.start);
  d.setDate(d.getDate() + day);
  return d;
}
/** Whole days from one calendar date to another, whatever the hour or the clocks changing in between. */
export function daysBetween(from: Date, to: Date): number {
  const at = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((at(to) - at(from)) / 864e5);
}
/** the last day asked about: many rules ask for each person in turn */
let asked: { start: GameState["start"]; day: number; year: number } | undefined;
export const year = (s: GameState, day = s.day) => {
  if (asked?.day !== day || asked.start !== s.start) asked = { start: s.start, day, year: dateOf(s, day).getFullYear() };
  return asked.year;
};
export const dow = (s: GameState, day = s.day) => dateOf(s, day).getDay();
export const yearFrac = (s: GameState) => {
  const d = dateOf(s);
  return d.getFullYear() + (d.getMonth() + (d.getDate() - 1) / 31) / 12;
};
/** [M143] Dates and numbers in the player's language (Unicode CLDR rules through Intl); English keeps "Feb 08, 2002",
 *  "€1,234" and "€27k". Formatters are cached per locale. (fixes #8) */
const fmts = new Map<string, Intl.DateTimeFormat | Intl.NumberFormat>();
const F = <T extends Intl.DateTimeFormat | Intl.NumberFormat>(k: string, mk: () => T): T => {
  let f = fmts.get(k);
  if (!f) {
    f = mk();
    fmts.set(k, f);
  }
  return f as T;
};
const isEn = () => {
  try {
    return !lang() || lang() === "en";
  } catch {
    return true;
  }
};
const dloc = () => (isEn() ? "en-US" : locale());
const dfmt = (o: Intl.DateTimeFormatOptions, k: string) =>
  F("d" + k + dloc(), () => new Intl.DateTimeFormat(dloc(), { ...o, timeZone: "UTC" }));
const utc = (d: Date) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
export function dateStr(s: GameState, day = s.day): string {
  const d = dateOf(s, day);
  if (isEn()) return `${MONTHS[d.getMonth()]} ${String(d.getDate()).padStart(2, "0")}, ${d.getFullYear()}`;
  return dfmt({ day: "2-digit", month: "short", year: "numeric" }, "dmy").format(utc(d));
}
export const shortDate = (s: GameState, day = s.day) => {
  const d = dateOf(s, day);
  if (isEn()) return `${MONTHS[d.getMonth()]} ${String(d.getDate()).padStart(2, "0")}`;
  return dfmt({ day: "2-digit", month: "short" }, "dm").format(utc(d));
};
/** short weekday name in the player's language */
export const weekday = (s: GameState, day = s.day) => {
  const d = dateOf(s, day);
  return isEn() ? WD[d.getDay()] : dfmt({ weekday: "short" }, "w").format(utc(d));
};
const nloc = () => (isEn() ? "en-US" : locale());
/** the locale for numbers: en-US for English (1,234), the language's own otherwise (1.234) */
export const numLoc = nloc;
/** the locale for dates written out by hand (en-GB style "8 Feb 2002" in English) */
export const dateLoc = () => (isEn() ? "en-GB" : locale());
const nint = () => F("n" + nloc(), () => new Intl.NumberFormat(nloc(), { maximumFractionDigits: 0 }));
const n1 = () => F("n1" + nloc(), () => new Intl.NumberFormat(nloc(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
/** the euro sign goes before (en: €5) or after the number (es, de, fr…: 5 €), as CLDR says for the locale */
const eurAfter = () => {
  const k = "e" + nloc();
  let v = fmts.get(k) as unknown as boolean | undefined;
  if (v === undefined) {
    const p = new Intl.NumberFormat(nloc(), { style: "currency", currency: "EUR" }).formatToParts(1);
    v = p.findIndex((x) => x.type === "currency") > p.findIndex((x) => x.type === "integer");
    fmts.set(k, v as never);
  }
  return v;
};
const eur = (num: string, unit = "") => (eurAfter() ? `${num}\u00a0${unit}€` : `€${num}${unit}`);

/** The game's random stream; the Rng shares its state array with s.rng. */
const cache = new WeakMap<GameState, Rng>();
export function rng(s: GameState): Rng {
  let r = cache.get(s);
  if (!r || r.s !== s.rng) {
    r = new Rng(s.rng);
    r.draws = s.draws;
    cache.set(s, r);
  }
  return r;
}
/** [M120] Mail folders, from the sender and subject (rule-based, like a mail client's filters). */
export const MAIL_CATS = ["People", "Money", "Clients", "Products", "Leadership", "Market", "Offices", "Company"] as const;
export type MailCat = (typeof MAIL_CATS)[number];
/** folder names, for the language files (the folders themselves are keys) */
export const mailCatLabels = () => [
  tr("People"),
  tr("Money"),
  tr("Clients"),
  tr("Products"),
  tr("Leadership"),
  tr("Market"),
  tr("Offices"),
  tr("Company"),
];
export function mailCat(f: { from?: string; title: string; en?: string; fromEn?: string }): MailCat {
  const fr = f.fromEn ?? f.from ?? "",
    t = f.en ?? f.title;
  if (fr === "Letting agent") return "Money";
  if (fr === "Estate agent" || /office|desks|sublet|lease|rent\b|property|has been empt|renovat/i.test(t)) return "Offices";
  if (fr === "Executive team") return "Leadership";
  if (/paid their invoice|^Delivered:|client|contract|proposal|tender|signed /i.test(t)) return "Clients";
  if (/on call|outage|incident|release|launch|rating|bugs?\b|downtime|users/i.test(t)) return "Products";
  if (/^(Tax office|Your bank|Investors|Finance)$/.test(fr)) return "Money";
  if (/^(Industry news|Market watch|R&D team)$/.test(fr)) return "Market";
  if (fr === "People team" || fr.includes(" · ") || /hired|notice|has left|offer|pay review|promotion|probation|morale|quit/i.test(t))
    return "People";
  if (/budget|cash|loan|tax|revenue|payroll/i.test(t)) return "Money";
  return "Company";
}

/** Fixed-decimal money in the player's language, with an optional compact unit (`M`, `B`): €1.20 / 1,20 €; €1.2M / 1,2 M€. */
export function fmtMoney(n: number, digits = 0, unit = "") {
  const a = Math.abs(n),
    r = digits ? Math.round(a * 10 ** digits) / 10 ** digits : Math.round(a),
    f = digits
      ? F(`nf${digits}` + nloc(), () => new Intl.NumberFormat(nloc(), { minimumFractionDigits: digits, maximumFractionDigits: digits }))
      : nint();
  // a tiny negative amount rounded to zero is €0, not −€0
  return (n < 0 && r > 0 ? "−" : "") + eur(f.format(r), unit);
}
export const fmt$ = (n: number) => fmtMoney(n);
export const fmt$2 = (n: number) => fmtMoney(n, 2);
export const fmtK = (n: number) => {
  const a = Math.abs(n),
    sg = n < 0 ? "−" : "";
  return a >= 1e6 ? sg + eur(n1().format(a / 1e6), "M") : a >= 1e4 ? sg + eur(String(Math.round(a / 1e3)), "k") : fmt$(n);
};
export const fmtN = (n: number) =>
  n >= 1e6 ? n1().format(n / 1e6) + "M" : n >= 1e4 ? Math.round(n / 1e3) + "k" : nint().format(Math.round(n));

// [#321] Person lookups are on nearly every hot path. Cache one map per people array until its shape changes
// (identity, length, first or last person). Engine roster edits go through push/pop/filter/reassignment; role edits
// keep the map valid because objects are mutated in place. Call touchPeople() when an existing person changes fields
// that other stable-phase caches derive (promotion, new C-level, seat change).
const peopleCache = new WeakMap<Person[], { len: number; first?: Person; last?: Person; map: Map<string, Person> }>();
const peopleRev = new WeakMap<GameState, number>();
export function touchPeople(s: GameState): void {
  peopleRev.set(s, (peopleRev.get(s) ?? 0) + 1);
}
export function peopleRevision(s: GameState): number {
  return peopleRev.get(s) ?? 0;
}
export function peopleById(s: GameState): Map<string, Person> {
  const arr = s.people;
  let c = peopleCache.get(arr);
  if (!c || c.len !== arr.length || c.first !== arr[0] || c.last !== arr[arr.length - 1]) {
    const map = new Map<string, Person>();
    for (const p of arr) if (!map.has(p.id)) map.set(p.id, p);
    c = { len: arr.length, first: arr[0], last: arr[arr.length - 1], map };
    peopleCache.set(arr, c);
  }
  return c.map;
}
export const person = (s: GameState, id: string) => peopleById(s).get(id);
export const founder = (s: GameState) => s.people.find((p) => p.founder)!;
// [#321] People look up their team on every work, morale and payroll calculation. Index teams by member once per
// roster shape; engine edits either reassign `members` or push/splice it, so array identity, length and team order
// are enough to detect a stale index without touching every caller.
type TeamIndex = { teams: Team[]; refs: Team[]; members: string[][]; lens: number[]; map: Map<string, Team> };
const teamCache = new WeakMap<GameState, TeamIndex>();
export const teamOf = (s: GameState, pid: string): Team | undefined => teamsByPerson(s).get(pid);
/** Everybody's team by their id. For many people, ask once: each time it checks that no team has changed. */
export const teamsByPerson = (s: GameState): ReadonlyMap<string, Team> => {
  const teams = s.teams;
  let c = teamCache.get(s);
  let valid = !!c && c.teams === teams && c.teams.length === teams.length;
  if (valid && c)
    for (let i = 0; i < teams.length; i++) {
      const t = teams[i];
      if (t !== c.refs[i] || t.members !== c.members[i] || t.members.length !== c.lens[i]) {
        valid = false;
        break;
      }
    }
  if (!valid) {
    const map = new Map<string, Team>(),
      refs = teams.slice(),
      members = teams.map((t) => t.members),
      lens = teams.map((t) => t.members.length);
    for (const t of teams) for (const id of t.members) if (!map.has(id)) map.set(id, t);
    c = { teams, refs, members, lens, map };
    teamCache.set(s, c);
  }
  return c!.map;
};
export const firstName = (p: Person) => (p.founder ? "You" : p.name.split(" ")[0]);
export const isSolo = (s: GameState) => s.people.length === 1;

/** The people a message is about: anyone its buttons act on, or named in its title. */
export function peopleIn(s: GameState, f: FeedItem): Person[] {
  const ids = new Set<string>();
  for (const c of f.choices ?? []) {
    const a = c.action as { id?: string; person?: string; who?: string };
    for (const x of [a.id, a.person, a.who]) if (x) ids.add(x);
  }
  const first = (p: Person) => p.name.split(" ")[0],
    initial = f.title.charCodeAt(0),
    alone = new Map<string, boolean>();
  const only = (name: string) => {
    const known = alone.get(name) ?? s.people.filter((q) => first(q) === name).length === 1;
    alone.set(name, known);
    return known;
  };
  return s.people.filter(
    (p) =>
      !p.founder &&
      (ids.has(p.id) ||
        f.title.includes(p.name) ||
        (p.name.charCodeAt(0) === initial &&
          f.title.startsWith(first(p)) &&
          new RegExp(`^${first(p)}\\b`).test(f.title) &&
          only(first(p)))),
  );
}

/** An ownership share in %, for display: a positive stake never rounds to 0 ("<0.01"), small ones keep two decimals. */
export const ownPct = (x: number) => (x > 0 && x < 0.01 ? "<0.01" : x < 10 ? x.toFixed(2) : x.toFixed(1));
