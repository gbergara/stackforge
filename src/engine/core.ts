import { feedMsg, renderMessage, type FeedText } from "../i18n/messages";
import { messageFields } from "./feedText";
import { tr, en, lang, locale } from "../i18n/core";
import { roleOf } from "./data/people";
// Shared helpers: calendar, ids, feed, money. Every system imports from here.
import type { FeedItem, FeedType, GameState, Person, Team, Product } from "./types";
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
export const uid = (s: GameState, prefix: string) => prefix + (s.nextId++).toString(36);

/** Important news arrives as an email too: decisions, money, people leaving, the yearly rituals. Returns the sender, or "". */
const MAIL_RE =
  /^New tenant in|^Your tenant in|eviction went through|executive meeting$| review: \d+% of the plan|is fighting back|^Top [\d,]+ in the world|^You are the world|: now a |enters |^Research complete|^New rival|cut its prices|raised money|pay review| hired |no match yet|budget|has left|accepted .* offer|hands in their notice|wants (you|\w+)\b|tax|loan|bank|mortgage|investor|term sheet|valuation|IPO|acquisition|property deal|has been empty|wants to rent|moved out|out of money|runway|lawsuit|court|invoice|bought|sold|paid off|you're|probation review|promotion|asks for|layoff|recession|closure|registered|is now a/i;
export function mailOf(s: GameState, f: FeedItem): string {
  return renderMessage(mailSender(s, f));
}
function mailSender(s: GameState, f: FeedItem): FeedText {
  // routine traffic stays in the news feed and pop-ups: applications, holiday requests and approvals
  const t = f.en ?? f.title; // [M139] match the English wording
  if (
    /wants to work with you|asked for an internship|asks for \d+ days off|(approved|moved) \S+'s holiday|sent a request for proposal/.test(
      t,
    )
  )
    return "";
  if (!f.choices?.length && !MAIL_RE.test(t)) return "";
  if (/^Estate agent/.test(t)) return feedMsg("Estate agent");
  if (/^New tenant in|^Your tenant in|eviction went through/.test(t)) return feedMsg("Letting agent"); // [M120] your buy-to-let
  if (/^Research complete/.test(t)) return feedMsg("R&D team");
  if (/executive meeting$| review: \d+% of the plan| plan approved by |^The executive team worked/.test(t))
    return feedMsg("Executive team");
  if (/is fighting back|^Top [\d,]+ in the world|^You are the world|world.s podium|enters /.test(t)) return feedMsg("Industry news");
  if (/^New rival|cut its prices|raised money|shipped a big release/.test(t)) return feedMsg("Market watch");
  if (/tax|social security/i.test(t)) return feedMsg("Tax office");
  if (/loan|bank|mortgage|credit/i.test(t)) return feedMsg("Your bank");
  if (/investor|term sheet|valuation|IPO|round/i.test(t)) return feedMsg("Investors");
  const first = t.split(/[ :]/)[0],
    p = s.people.find((x) => !x.founder && (x.name.split(" ")[0] === first || t.startsWith(x.name)));
  if (p) {
    const r = roleOf(p.role);
    return `${p.name} · ${p.track === "mgr" && p.level >= 3 ? "Manager" : r.l}`;
  }
  if (/pay review|probation|has left|notice|holiday|promotion/i.test(t)) return feedMsg("People team");
  if (/budget|invoice|deal|empty|rent/i.test(t)) return feedMsg("Finance");
  if (/wants|offer|proposal/i.test(t)) return feedMsg("External");
  return "Stackforge";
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
/** [M140] `from`: who sends it. Given, the news is always an email from them (an employer's answer, for example). */
type FeedChoice = Omit<NonNullable<FeedItem["choices"]>[number], "label"> & { label: FeedText };
/** [#31] From this many people, routine news is grouped instead of listed one by one. */
export const DIGEST_AT = 25;
/** Routine news: frequent, informative, nothing to decide (English titles). */
const ROUTINE = [
  /holiday request lapsed$/,
  / wants to work with you$/,
  / asked for an internship$/,
  / is in public beta$/,
  / shipped /,
  /^Users of .* want more$/,
  / never took \d+ days of holiday$/,
];
export function isRoutine(s: GameState, it: FeedItem) {
  if (it.choices || it.mail || s.people.length < DIGEST_AT) return false;
  const t = it.en ?? it.title;
  return ROUTINE.some((r) => r.test(t));
}

export function feed(s: GameState, type: FeedType, title: FeedText, text: FeedText, choices?: FeedChoice[], from?: FeedText): FeedItem {
  const it: FeedItem = {
    id: uid(s, "f"),
    day: s.day,
    type,
    ...messageFields(title, text),
    choices: choices?.map((c) =>
      typeof c.label === "string" ? { ...c, label: c.label } : { ...c, label: renderMessage(c.label), labelMsg: c.label },
    ),
  };
  const e = it.titleMsg ? renderMessage(it.titleMsg, true) : en(it.title);
  if (e !== it.title) it.en = e;
  const sender = from || mailSender(s, it);
  const m = renderMessage(sender);
  if (m) {
    it.mail = true;
    it.from = m;
    const fe = typeof sender === "object" ? renderMessage(sender, true) : en(m);
    if (fe !== m) it.fromEn = fe;
    if (typeof sender === "object") it.fromMsg = sender;
  }
  if (isRoutine(s, it)) it.quiet = true;
  s.feed.unshift(it);
  // keep unresolved decisions, the last 150 emails, 40 news items and 60 routine ones (#31: routine news in a big
  // company doesn't push the rest out)
  if (s.feed.length > 60) {
    let mails = 0,
      news = 0,
      quiet = 0;
    s.feed = s.feed.filter((f) => (f.choices && !f.done) || (f.mail && ++mails <= 150) || (f.quiet ? ++quiet <= 60 : ++news <= 40));
  }
  return it;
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
export const product = (s: GameState, id: string): Product | undefined => s.products.find((p) => p.id === id);
export const firstName = (p: Person) => (p.founder ? "You" : p.name.split(" ")[0]);
export const isSolo = (s: GameState) => s.people.length === 1;

/** Change reputation and record why. Repeated reasons within 30 days are merged into one line. */
export function repAdd(s: GameState, d: number, why: string) {
  if (!d) return;
  const before = s.rep;
  s.rep = Math.max(0, Math.min(100, s.rep + d));
  const real = s.rep - before;
  const last = s.repLog.find((e) => e.why === why && s.day - e.day < 30);
  if (last) last.d += real;
  else {
    s.repLog.push({ day: s.day, d: real, why });
    if (s.repLog.length > 300) s.repLog.shift();
  }
}

/** Unanswered decisions don't wait forever: after 45 days, at the end of the year for the pay review, or at once
 * when the person, job, candidate, team or office they refer to has changed/gone. They close as "expired"
 * (nothing happens); clicking a stale choice fails with a clear message instead of applying a wrong action. */
const PERSON_ACTS = new Set([
  "retain",
  "promote",
  "acceptResignation",
  "poach",
  "letGo",
  "vacation",
  "refusePromo",
  "keepIntern",
  "raise",
  "relocate",
  "replaceNotice",
]);
/** Why a choice action is no longer valid ("" when valid). */
export function actionInvalidReason(s: GameState, a: { t: string }): string {
  const x = a as Record<string, unknown>;
  if (PERSON_ACTS.has(a.t)) {
    const id = typeof x.id === "string" ? x.id : "";
    const p = s.people.find((q) => q.id === id);
    if (!p) return tr("The person is no longer on the team.");
    if (a.t === "poach" && !p.poach) return tr("They are no longer considering the offer.");
    if (a.t === "keepIntern" && p.internUntil == null) return tr("Their internship has ended.");
    return "";
  }
  switch (a.t) {
    case "hire": {
      const j = s.jobs.find((q) => q.id === x.job);
      if (!j) return tr("The job is closed.");
      if (!j.apps.some((q) => q.id === x.app)) return tr("That candidate is no longer available.");
      return "";
    }
    case "hireInbound":
      return s.inbound.some((q) => q.id === x.id) ? "" : tr("That candidate is no longer available.");
    case "approveHeadcount": {
      const t = s.teams.find((q) => q.id === x.team);
      if (!t) return tr("The team is gone.");
      if (s.jobs.some((j) => j.team === x.team && j.role === x.role)) return tr("That role is already posted.");
      return "";
    }
    case "createTeamFor": {
      if (!s.teams.some((t) => t.id === x.from)) return tr("The team changed.");
      const people = Array.isArray(x.people) ? (x.people as string[]) : [];
      if (!people.some((id) => s.people.some((p) => p.id === id))) return tr("Everyone that team was for has left.");
      return "";
    }
    case "moveMember": {
      const p = typeof x.person === "string" ? s.people.find((q) => q.id === x.person) : undefined;
      if (!p) return tr("The person is no longer on the team.");
      return s.teams.some((t) => t.id === x.team) ? "" : tr("The team is gone.");
    }
    case "termSheet":
      return s.termSheet ? "" : tr("The term sheet is gone.");
    case "letOffice":
      return s.offices.some((o) => o.id === x.id) ? "" : tr("The office is gone.");
    case "resolve":
      // never recursive
      return "";
    default:
      return "";
  }
}
/** Why an open decision is stale ("" when still actionable). */
export function decisionInvalidReason(s: GameState, f: FeedItem): string {
  const choices = (f.choices ?? []).filter((c) => c.action.t !== "noop");
  if (!choices.length) return "";
  const reasons = choices.map((c) => actionInvalidReason(s, c.action));
  if (reasons.every(Boolean)) return reasons.find(Boolean) ?? "";
  // A decision about a person closes as soon as one of their own actions is no longer valid (they left, their
  // internship ended, they are no longer considering an offer), even if cover options for others remain.
  const gone = choices.findIndex((c, i) => reasons[i] && PERSON_ACTS.has(c.action.t));
  return gone >= 0 ? reasons[gone] : "";
}
export function expireDecisions(s: GameState) {
  const y = dateOf(s).getFullYear();
  for (const f of s.feed) {
    if (!f.choices?.length || f.done) continue;
    const stale = decisionInvalidReason(s, f);
    const review = /^Annual pay review (\d+)/.exec(f.title);
    if (stale || s.day - f.day > 45 || (review && +review[1] < y)) {
      f.done = true;
      f.expired = true;
      f.read = true;
    }
  }
}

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
