// In a big company nearly everything that changes in a day is the same few numbers of everybody. The kernel hands them
// over as columns (dzygar/game/src/columns.rs), and each person reads their own from there when a screen asks. To the
// screens a person is the same object with the same fields as in a small company.
import type { GameState, Person } from "../engine";

/** People from which the daily numbers go in columns: below, sending what changed takes a few milliseconds. */
export const BIG = 2000;

const SKILLS = ["ops", "sales", "prog", "test", "design", "rel", "db", "sec", "mkt", "serv", "mgmt", "fin", "law"] as const;
/** where each single number is in a person's row, after the four skills, whether there are detailed ones, and those */
const NUMBERS = { morale: 18, fatigue: 19, paid: 20, lead: 21, workDays: 22, hours: 23 } as const;
const WIDTH = 24;
/** the parts that aren't numbers, in the order of their text */
const TEXTS = ["activities", "gains", "rec"] as const;
type Daily = "sk" | "skills" | keyof typeof NUMBERS | (typeof TEXTS)[number];
const DAILY: Daily[] = ["sk", "skills", ...(Object.keys(NUMBERS) as (keyof typeof NUMBERS)[]), ...TEXTS];

const text = new TextDecoder();

/** The columns of one day. What is read stays the same object until the next. */
class Day {
  readonly read: Partial<Record<Daily, unknown[]>> = {};
  constructor(
    private rows: Float64Array,
    private ends: Uint32Array,
    private texts: Uint8Array,
  ) {}
  get(at: number, field: Daily): unknown {
    const known = this.read[field];
    if (known && at in known) return known[at];
    if (field in NUMBERS) {
      const v = this.rows[at * WIDTH + NUMBERS[field as keyof typeof NUMBERS]];
      return Number.isNaN(v) ? undefined : v;
    }
    const row = at * WIDTH;
    if (field === "sk") return this.keep(at, field, Array.from(this.rows.subarray(row, row + 4)));
    if (field === "skills") {
      if (!this.rows[row + 4]) return undefined;
      const all: Partial<Record<(typeof SKILLS)[number], number>> = {};
      SKILLS.forEach((k, i) => {
        const v = this.rows[row + 5 + i];
        if (!Number.isNaN(v)) all[k] = v;
      });
      return this.keep(at, field, all);
    }
    const parts = JSON.parse(text.decode(this.texts.subarray(this.ends[at], this.ends[at + 1])));
    TEXTS.forEach((k, i) => {
      if (!(at in (this.read[k] ?? []))) this.keep(at, k, parts[i]);
    });
    return this.read[field]?.[at];
  }
  keep(at: number, field: Daily, v: unknown) {
    (this.read[field] ??= [])[at] = v;
    return v;
  }
}

/** Where a person's daily numbers are: the company's columns of today, and their row. */
const PLACE = Symbol("place");
type Placed = Person & { [PLACE]?: { company: Columns; at: number } };
const readers = Object.fromEntries(
  DAILY.map((field) => [
    field,
    {
      enumerable: true, // copies, comparisons and saves have them all
      configurable: true,
      get(this: Placed) {
        const p = this[PLACE];
        return p?.company.day.get(p.at, field);
      },
      set(this: Placed, v: unknown) {
        const p = this[PLACE];
        p?.company.day.keep(p.at, field, v);
      },
    },
  ]),
);

class Columns {
  day!: Day;
}
const companies = new WeakMap<GameState, Columns>();

/** Whether this game's daily numbers come in columns. Once they do they go on, however small it gets. */
export const inColumns = (s: GameState) => companies.has(s) || s.people.length >= BIG;

/** Splits what the kernel sent: the changes, as text, and today's columns. */
export function columnsOf(sent: Uint8Array): [string, Day] {
  const [length, people] = new Uint32Array(sent.buffer, sent.byteOffset, 2),
    start = sent.byteOffset + Math.ceil((8 + length) / 8) * 8,
    ends = start + people * WIDTH * 8,
    texts = ends + (people + 1) * 4;
  return [
    text.decode(sent.subarray(8, 8 + length)),
    new Day(
      new Float64Array(sent.buffer, start, people * WIDTH),
      new Uint32Array(sent.buffer, ends, people + 1),
      new Uint8Array(sent.buffer, texts, sent.byteOffset + sent.byteLength - texts),
    ),
  ];
}
/** Gives the people today's numbers. `before` is who there was: those who left keep the last ones they had. */
export function place(s: GameState, before: Person[], day: Day) {
  let company = companies.get(s);
  if (before !== s.people && company) {
    const now = new Set(s.people);
    for (const p of before) if (!now.has(p)) keepOwn(p);
  }
  if (!company) companies.set(s, (company = new Columns()));
  company.day = day;
  s.people.forEach((p: Placed, at) => {
    const known = p[PLACE];
    if (known?.company === company) known.at = at;
    else {
      Object.defineProperty(p, PLACE, { value: { company, at }, configurable: true });
      Object.defineProperties(p, readers);
    }
  });
}
/** A person with fields of their own again. */
function keepOwn(p: Placed) {
  if (!p[PLACE]) return;
  for (const field of DAILY) {
    const value = p[field];
    if (value === undefined) delete p[field as never];
    else Object.defineProperty(p, field, { value, enumerable: true, configurable: true, writable: true });
  }
  delete p[PLACE];
}
/** Everybody with fields of their own again: the TypeScript rules change them in place. */
export function leaveColumns(s: GameState) {
  s.people.forEach(keepOwn);
  companies.delete(s);
}
