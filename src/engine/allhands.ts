import { problems, seatWorries } from "./planning";
import { runway } from "./runway";
import { feedMsg, sentencesMsg, type FeedMessage, type FeedText, say } from "../i18n/messages";
import { numLoc, daysBetween } from "./core";
import { tr } from "../i18n/core";
// [M120] The quarterly all-hands: what happened in a quarter, with the numbers against the quarter before.
// Built from the records the game keeps (monthly books, career logs, exits, products, client jobs, rounds, the world
// ranking, the executive team's goal reviews). The current quarter is shown "so far".
import { groupSubHeads } from "./outsourcing";
import type { GameState, Person } from "./types";
import { measure, scoreOf, fmtOkr, SEATS, SEAT_INFO, seatHolder, cooWork, productManagers, secFloor, testedCount } from "./exec";
import { seenReport } from "./strategist";
import { atRisk, legalCov } from "./employment";
import { dateOf, fmt$, fmtN, feed } from "./core";
import { maDeals, type MaRationale } from "./maHistory";
import { logCareer, outputRate, phi } from "./people";
import { eventCost } from "./events";
import { CNAME, roleOf } from "./data/people";
import { cityById } from "./data/offices";
import { preTax } from "./ledger";

export interface QReport {
  q: string;
  from: number;
  to: number;
  live: boolean;
  months: string[];
  rev: number;
  cost: number;
  profit: number;
  monthly: { l: string; rev: number; cost: number }[];
  mrrStart: number;
  mrrEnd: number;
  users: number;
  usersStart: number;
  headsStart: number;
  headsEnd: number;
  hires: { id: string; name: string; role: string; day: number }[];
  promos: { id: string; name: string; to: string; day: number }[];
  leavers: { id: string; name: string; kind: string; day: number }[];
  launches: { name: string; what: "launched" | "beta" | "started" | "acquired"; day: number }[];
  shipped: { product: string; feature: string; day: number }[];
  gigs: { n: number; pay: number; late: number; biggest?: { client: string; pay: number } };
  rounds: { l: string; inv: number; pre: number; by: string; day: number }[];
  /** offices taken, bought, given up or sold, and subsidiaries registered, in the quarter */
  places?: { what: "leased" | "bought" | "cowork" | "closed" | "sold" | "entity"; name: string; city?: string; cc?: string; day: number }[];
  /** [#264] company size-stage transitions in the quarter */
  stageTransitions?: {
    day: number;
    from: number;
    to: number;
    heads: number;
    rev: number;
    users: number;
    mrr: number;
    countries: number;
    value: number;
    rank: number;
  }[];
  /** [#276] acquisitions, mergers, sales and closures in the quarter */
  acquisitions?: {
    key: string;
    name: string;
    cc?: string;
    city?: string;
    founded?: number;
    what?: string;
    price?: number;
    heads?: number;
    productIds: string[];
    products: string[];
    day: number;
    kind: "bought" | "merged" | "sold" | "closed";
    rationale?: MaRationale;
    teamName?: string;
  }[];
  rankStart?: number;
  rankEnd?: number;
  okrs?: { title: FeedText; score: number }[];
  okrAvg?: number;
  cash: number;
}

/** Day number of a calendar date. */
const dayOfDate = (s: GameState, d: Date) => daysBetween(dateOf(s, 0), d);
const qName = (y: number, qi: number) => `${y} Q${qi + 1}`;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Quarters with any history, newest first (the current one included). */
export function quarters(s: GameState): string[] {
  const out: string[] = [],
    d0 = dateOf(s, 0),
    d1 = dateOf(s);
  for (
    let y = d1.getFullYear(), qi = Math.floor(d1.getMonth() / 3);
    y > d0.getFullYear() || (y === d0.getFullYear() && qi >= Math.floor(d0.getMonth() / 3));
    qi--
  ) {
    if (qi < 0) {
      qi = 3;
      y--;
    }
    out.push(qName(y, qi));
    if (out.length > 120) break;
  }
  return out;
}
const mrrAt = (s: GameState, day: number) =>
  s.products.reduce((a, p) => {
    const h = [...(p.hist ?? [])].reverse().find((x) => x.d <= day);
    return a + (h?.mrr ?? 0);
  }, 0);
const usersAt = (s: GameState, day: number) =>
  s.products.reduce((a, p) => {
    const h = [...(p.hist ?? [])].reverse().find((x) => x.d <= day);
    return a + (h?.users ?? 0);
  }, 0);

export function quarterReport(s: GameState, q: string): QReport {
  const [ys, qs] = q.split(" Q"),
    y = +ys,
    qi = +qs - 1;
  const from = Math.max(0, dayOfDate(s, new Date(y, qi * 3, 1))),
    end = dayOfDate(s, new Date(y, qi * 3 + 3, 1)) - 1,
    to = Math.min(end, s.day),
    live = s.day <= end;
  const in_ = (d?: number) => d != null && d >= from && d <= to;
  const months = [0, 1, 2].map((i) => `${MON[qi * 3 + i]} ${y}`);
  const ms: { label: string; rev: number; cost: number; books: GameState["books"]; heads?: number }[] = s.monthly.filter((m) =>
    months.includes(m.label),
  );
  // the month still open counts too (so far), from the running books
  const curL = `${MON[dateOf(s).getMonth()]} ${dateOf(s).getFullYear()}`,
    sumO = (o: Record<string, number>) => Object.values(o ?? {}).reduce((x, v) => x + v, 0);
  if (live && months.includes(curL) && !ms.some((m) => m.label === curL) && s.books)
    ms.push({ label: curL, rev: sumO(s.books.rev), cost: sumO(s.books.exp), books: s.books });
  const rev = ms.reduce((a, m) => a + m.rev, 0),
    cost = ms.reduce((a, m) => a + m.cost, 0),
    profit = ms.reduce((a, m) => a + preTax(m as GameState["monthly"][number]), 0);
  const prevM = s.monthly[s.monthly.findIndex((m) => m.label === months[0]) - 1];
  const staffN = s.people.filter((p) => !p.founder).length; // employees, as the monthly books count them
  const headsStart = prevM?.heads ?? ms[0]?.heads ?? staffN,
    headsEnd = live ? staffN : (ms[ms.length - 1]?.heads ?? staffN);
  const exits = s.exits ?? [];
  const hires = [
    ...s.people.filter((p) => !p.founder && in_(p.hired)).map((p) => ({ id: p.id, name: p.name, role: p.role, day: p.hired })),
    ...exits.filter((x) => in_(x.d - x.days)).map((x) => ({ id: x.id, name: x.name, role: x.role, day: x.d - x.days })),
  ].sort((a, b) => a.day - b.day);
  const promos = s.people
    .flatMap((p) =>
      (p.log ?? [])
        .filter((e) => e.k === "promo" && in_(e.d))
        .map((e) => ({ id: p.id, name: p.name, to: e.t.replace(/^Promoted to /, ""), day: e.d })),
    )
    .sort((a, b) => a.day - b.day);
  const leavers = exits.filter((x) => in_(x.d)).map((x) => ({ id: x.id, name: x.name, kind: x.kind, day: x.d }));
  const launches: QReport["launches"] = [];
  for (const p of s.products) {
    if (in_(p.acquired)) launches.push({ name: p.name, what: "acquired", day: p.acquired! });
    else if (in_(p.created)) launches.push({ name: p.name, what: "started", day: p.created });
    if (in_(p.betaDay)) launches.push({ name: p.name, what: "beta", day: p.betaDay! });
    if (in_(p.launchDay)) launches.push({ name: p.name, what: "launched", day: p.launchDay! });
  }
  const shipped = s.products.flatMap((p) =>
    p.features.filter((f) => f.status === "done" && in_(f.shipped)).map((f) => ({ product: p.name, feature: f.name, day: f.shipped! })),
  );
  const gh = s.gigHist.filter((g) => in_(g.day)),
    big = gh.slice().sort((a, b) => b.pay - a.pay)[0];
  const rh = s.world?.rankHist ?? [],
    rb = rh.filter(([d]) => d <= from).pop() ?? rh.find(([d]) => d >= from),
    re = rh.filter(([d]) => d <= to).pop();
  // offices and subsidiaries: from the property history and the legal entities
  const places: NonNullable<QReport["places"]> = [];
  for (const h of Object.values(s.propHist ?? {})) {
    if (h.kind !== "office" && h.kind !== "cowork") continue;
    const name = h.name.split(",")[0],
      first = h.ev[0],
      last = h.ev[h.ev.length - 1];
    if (first && in_(first.d))
      places.push({
        what: h.kind === "cowork" ? "cowork" : first.t.startsWith("Bought") ? "bought" : "leased",
        name,
        city: h.city,
        day: first.d,
      });
    if (h.closed != null && in_(h.closed))
      places.push({ what: last?.t.startsWith("Sold") ? "sold" : "closed", name, city: h.city, day: h.closed });
  }
  for (const e of s.entities ?? []) if (e.kind === "sub" && in_(e.ready)) places.push({ what: "entity", name: "", cc: e.cc, day: e.ready });
  places.sort((a, b) => a.day - b.day);
  const acquisitions: NonNullable<QReport["acquisitions"]> = [];
  for (const deal of maDeals(s)) {
    const evs = deal.events.filter((e) => e.kind !== "footprint" && in_(e.day) && ["bought", "merged", "sold", "closed"].includes(e.kind));
    if (!evs.length) continue;
    const ev = evs.find((e) => e.kind === "merged") ?? evs.find((e) => e.kind === "bought") ?? evs[0],
      productIds = deal.productIds,
      products = deal.productNames.length
        ? deal.productNames
        : productIds.map((id) => s.products.find((p) => p.id === id)?.name).filter((x): x is string => !!x);
    acquisitions.push({
      key: deal.key,
      name: deal.targetName || tr("Acquired company"),
      cc: deal.targetCc,
      city: deal.targetCity,
      founded: deal.founded,
      what: deal.what,
      price: deal.price,
      heads: ev.heads ?? (ev.employeeIds?.length || undefined),
      productIds,
      products,
      day: ev.day,
      kind: ev.kind as "bought" | "merged" | "sold" | "closed",
      rationale: deal.rationale,
      teamName: deal.teamName,
    });
  }
  acquisitions.sort((a, b) => a.day - b.day);
  const stageTransitions = (s.stageHistory ?? [])
    .filter((e) => in_(e.day))
    .slice()
    .sort((a, b) => a.day - b.day);
  const okrQ = (s.exec?.hist ?? []).find((h) => h.q === q);
  const cur = live && s.exec?.q === q ? (s.exec.props ?? []).filter((o) => s.exec!.picked.includes(o.id)) : null;
  return {
    q,
    from,
    to,
    live,
    months,
    rev,
    cost,
    profit,
    monthly: ms.map((m) => ({ l: m.label.split(" ")[0], rev: m.rev, cost: m.cost })),
    mrrStart: mrrAt(s, from - 1),
    mrrEnd: live ? s.products.reduce((a, p) => a + p.mrr, 0) : mrrAt(s, to),
    users: live ? s.products.reduce((a, p) => a + p.users, 0) : usersAt(s, to),
    usersStart: usersAt(s, from - 1),
    headsStart,
    headsEnd,
    hires,
    promos,
    leavers,
    launches: launches.sort((a, b) => a.day - b.day),
    shipped,
    gigs: {
      n: gh.length,
      pay: gh.reduce((a, g) => a + g.pay, 0),
      late: gh.filter((g) => g.late).length,
      biggest: big ? { client: big.client, pay: big.pay } : undefined,
    },
    places,
    acquisitions,
    stageTransitions,
    rounds: (s.rounds ?? []).filter((r) => in_(r.day)).map((r) => ({ l: r.l, inv: r.inv, pre: r.pre, by: r.by, day: r.day })),
    rankStart: rb?.[1],
    rankEnd: re?.[1],
    okrs: okrQ
      ? okrQ.okrs.map((o) => ({ title: o.title, score: o.score ?? 0 }))
      : cur
        ? cur.map((o) => ({ title: o.title, score: -1 }))
        : undefined,
    okrAvg: okrQ?.avg,
    cash: s.cash,
  };
}

/** The quarter's headlines, most important first (whole sentences). */
function headlines(_s: GameState, r: QReport, prev?: QReport): FeedMessage[] {
  const h: [number, FeedMessage][] = [];
  const n = (v: number) => v.toLocaleString(numLoc());
  for (const x of r.acquisitions ?? []) {
    const company = _s.company?.name ?? "";
    if (x.kind === "bought")
      h.push([
        96,
        feedMsg("🤝 We acquired {{name}}{{what}} for {{price}}: {{heads}} people and {{n}} product{{v1}} joined the group.", {
          name: x.name,
          what: x.what ? feedMsg(" ({{v0}})", { v0: x.what }) : "",
          price: fmt$(x.price ?? 0),
          heads: x.heads ?? 0,
          n: x.products.length,
          v1: x.products.length === 1 ? "" : "s",
        }),
      ]);
    else if (x.kind === "merged")
      h.push([
        96,
        feedMsg("🤝 {{name}}{{what}} merged into {{company}}: {{heads}} people and {{n}} product{{v1}} joined us.", {
          name: x.name,
          what: x.what ? feedMsg(" ({{v0}})", { v0: x.what }) : "",
          company: company || feedMsg("the company"),
          heads: x.heads ?? 0,
          n: x.products.length,
          v1: x.products.length === 1 ? "" : "s",
        }),
      ]);
    else if (x.kind === "sold") h.push([70, feedMsg("We sold {{name}} for {{price}}.", { name: x.name, price: fmt$(x.price ?? 0) })]);
    else h.push([40, feedMsg("{{name}} was wound up.", { name: x.name })]);
  }
  for (const x of r.rounds)
    h.push([
      100,
      feedMsg("🎉 Raised {{inv}} in the {{round}} from {{by}}, at {{pre}} pre-money ({{pct}}% of the company).", {
        inv: fmt$(x.inv),
        round: feedMsg(x.l),
        by: x.by,
        pre: fmt$(x.pre),
        pct: Math.round((x.inv / (x.pre + x.inv)) * 100),
      }),
    ]);
  for (const x of r.launches.filter((l) => l.what === "launched")) h.push([90, feedMsg("{{name}} launched.", { name: x.name })]);
  for (const x of r.launches.filter((l) => l.what === "acquired"))
    h.push([85, feedMsg("{{name}} joined us through an acquisition.", { name: x.name })]);
  // [#222] where we work: offices bought or taken, subsidiaries registered, offices given up
  for (const x of r.places ?? []) {
    const city = x.city ? feedMsg(cityById(x.city).l) : "";
    if (x.what === "entity")
      h.push([
        82,
        feedMsg("We registered a subsidiary in {{country}}: we can employ people there ourselves.", { country: CNAME[x.cc!] ?? x.cc! }),
      ]);
    else if (x.what === "bought") h.push([78, feedMsg("We bought an office: {{name}}, in {{city}}.", { name: x.name, city })]);
    else if (x.what === "leased") h.push([72, feedMsg("We moved into a new office: {{name}}, in {{city}}.", { name: x.name, city })]);
    else if (x.what === "cowork") h.push([45, feedMsg("We took coworking desks at {{name}}, in {{city}}.", { name: x.name, city })]);
    else if (x.what === "sold") h.push([42, feedMsg("We sold our office {{name}}, in {{city}}.", { name: x.name, city })]);
    else h.push([25, feedMsg("We gave up {{name}}, in {{city}}.", { name: x.name, city })]);
  }
  if (r.rankStart && r.rankEnd && r.rankEnd < r.rankStart)
    h.push([80, feedMsg("Up {{n}} places in the world ranking, to #{{rank}}.", { n: n(r.rankStart - r.rankEnd), rank: n(r.rankEnd) })]);
  if (r.mrrStart > 0 && r.mrrEnd > r.mrrStart * 1.1)
    h.push([
      75,
      feedMsg("Recurring revenue grew {{pct}}%, to {{mrr}} a month.", {
        pct: Math.round((r.mrrEnd / r.mrrStart - 1) * 100),
        mrr: fmt$(r.mrrEnd),
      }),
    ]);
  if (prev && prev.profit < 0 && r.profit > 0) h.push([70, feedMsg("Back in profit.")]);
  if (r.headsEnd - r.headsStart >= 3)
    h.push([60, feedMsg("The team grew from {{a}} to {{b}} people.", { a: r.headsStart, b: r.headsEnd })]);
  if (r.shipped.length)
    h.push([
      50,
      r.shipped.length === 1
        ? feedMsg("1 feature shipped: {{list}}.", { list: `${r.shipped[0].feature} (${r.shipped[0].product})` })
        : r.shipped.length <= 3
          ? feedMsg("{{n}} features shipped: {{list}}.", {
              n: r.shipped.length,
              list: r.shipped.map((f) => `${f.feature} (${f.product})`).join(", "),
            })
          : feedMsg("{{n}} features shipped.", { n: r.shipped.length }),
    ]);
  if (r.gigs.n)
    h.push([
      40,
      r.gigs.n === 1
        ? feedMsg("1 client job delivered for {{pay}}.", { pay: fmt$(r.gigs.pay) })
        : r.gigs.biggest
          ? feedMsg("{{n}} client jobs delivered for {{pay}}; the biggest for {{client}}.", {
              n: r.gigs.n,
              pay: fmt$(r.gigs.pay),
              client: r.gigs.biggest.client,
            })
          : feedMsg("{{n}} client jobs delivered for {{pay}}.", { n: r.gigs.n, pay: fmt$(r.gigs.pay) }),
    ]);
  if (r.promos.length) h.push([35, r.promos.length === 1 ? feedMsg("1 promotion.") : feedMsg("{{n}} promotions.", { n: r.promos.length })]);
  if (r.okrAvg != null)
    h.push([30, feedMsg("The executive team delivered {{pct}}% of the quarter's plan.", { pct: Math.round(r.okrAvg * 100) })]);
  if (r.rankStart && r.rankEnd && r.rankEnd > r.rankStart)
    h.push([20, feedMsg("Down {{n}} places in the world ranking.", { n: n(r.rankEnd - r.rankStart) })]);
  const quits = r.leavers.filter((l) => l.kind === "resigned" || l.kind === "poached").length;
  if (quits >= 3) h.push([15, feedMsg("{{n}} people quit or were hired away.", { n: quits })]);
  return h.sort((a, b) => b[0] - a[0]).map((x) => x[1]);
}
/** The same in the player's language. */
export const highlights = (s: GameState, r: QReport, prev?: QReport): string[] => headlines(s, r, prev).map(say);

export interface QStar {
  id: string;
  name: string;
  role: string;
  group: string;
  pct: number;
  peers: number;
  why: string;
}
/** Everyone's standing in their department (output per day against the others: the same as perfOf), in one pass. */
export function deptScores(s: GameState): Map<string, { pct: number; peers: number }> {
  const by = new Map<string, Person[]>(),
    out = new Map<string, { pct: number; peers: number }>();
  for (const p of s.people)
    if (!p.founder && p.workDays >= 20) {
      const d = roleOf(p.role).d;
      (by.get(d) ?? by.set(d, []).get(d)!).push(p);
    }
  for (const ps of by.values()) {
    if (ps.length < 3) continue; // you need 2 peers to compare with
    const xs = ps.map(outputRate),
      S1 = xs.reduce((a, b) => a + b, 0),
      S2 = xs.reduce((a, b) => a + b * b, 0),
      n = ps.length - 1;
    ps.forEach((p, i) => {
      const m = (S1 - xs[i]) / n,
        raw = Math.sqrt(Math.max(0, (S2 - xs[i] ** 2) / n - m * m)),
        sd = Math.max(raw, m * 0.25) || 1;
      out.set(p.id, { pct: phi((xs[i] - m) / sd), peers: n });
    });
  }
  return out;
}
/** [M120] Top performers: the best 3 of each organization (teams outside one: by department), ranked by how far each
 * stands out in their own department (output per day, as Team → Top performers measures it). */
export function starsByGroup(s: GameState): QStar[] {
  const out: QStar[] = [],
    sc = deptScores(s);
  for (const p of s.people) {
    const x = sc.get(p.id);
    if (!x) continue;
    const t = s.teams.find((tt) => tt.members.includes(p.id)),
      o = t ? (s.orgs ?? []).find((oo) => oo.teams.includes(t.id)) : undefined;
    out.push({
      id: p.id,
      name: p.name,
      role: p.role,
      group: o?.name ?? DEPT_L[roleOf(p.role).d] ?? "Other",
      pct: x.pct,
      peers: x.peers,
      why: "",
    });
  }
  const by = new Map<string, QStar[]>();
  for (const x of out.sort((a, b) => b.pct - a.pct)) {
    const g = by.get(x.group) ?? [];
    if (g.length < 3) g.push(x);
    by.set(x.group, g);
  }
  return [...by.values()].flat();
}
/** Medals rank people within their organization (top 3 each): the same words on the all-hands page and in the person's
 * history. The percentage (against their own department, company-wide) is the detail behind it. */
export const MEDAL = ["🥇", "🥈", "🥉"];
export const medalLabel = (i: number, group: string) => `Top ${i + 1} in ${group}`;
/** [M120] Recognition: a medal lifts morale (gold +6, silver +5, bronze +4), fading over the following quarter
 * (Bradler, Dur, Neckermann & Non 2016, public recognition raised performance in a field experiment). */
export const MEDAL_MORALE = [6, 5, 4];
export function recognitionMorale(s: GameState, p: Person): number {
  let best = 0;
  for (const e of p.log ?? [])
    if (e.k === "star" && s.day - e.d < 91) {
      const i = MEDAL.findIndex((m) => e.t.startsWith(m));
      if (i >= 0) best = Math.max(best, MEDAL_MORALE[i] * (1 - (s.day - e.d) / 91));
    }
  return best;
}
export const topPct = (x: QStar) => Math.max(1, Math.round((1 - x.pct) * 100));
const DEPT_L: Record<string, string> = {
  eng: "Engineering",
  qa: "Engineering",
  design: "Design",
  support: "Support",
  marketing: "Marketing",
  sales: "Sales",
  ops: "Operations",
  product: "Product",
  finance: "Finance",
  people: "People",
};
/** [M120] Medals saved for a closed quarter that never reached someone's history (quarters closed before the history
 * kept them): written in now, on the day the quarter closed. Returns how many. */
export function backfillMedals(s: GameState): number {
  let n = 0;
  for (const [q, stars] of Object.entries(s.qStars ?? {})) {
    const [ys, qs] = q.split(" Q"),
      day = dayOfDate(s, new Date(+ys, (+qs - 1) * 3 + 3, 1));
    for (const x of stars) {
      const p = s.people.find((pp) => pp.id === x.id);
      if (!p) continue;
      if ((p.log ?? []).some((e) => e.k === "star" && e.t.includes(q))) continue;
      const i = stars.filter((y) => y.group === x.group).indexOf(x);
      const e = { d: day, k: "star" as const, t: `${MEDAL[i] ?? "★"} ${medalLabel(i, x.group)} · ${q} all-hands`, sal: p.salary };
      const log = (p.log ??= []),
        at = log.findIndex((z) => z.d > day);
      if (at < 0) log.push(e);
      else log.splice(at, 0, e);
      n++;
    }
  }
  return n;
}
/** [M120] Daily: on the first day of a quarter, keep the closing quarter's top performers and send the all-hands mail. */
export function allHandsTick(s: GameState) {
  const d = dateOf(s);
  if (d.getDate() !== 1 || d.getMonth() % 3 !== 0 || !s.company || s.day < 2) return;
  const prev = dateOf(s, s.day - 1),
    q = `${prev.getFullYear()} Q${Math.floor(prev.getMonth() / 3) + 1}`;
  if (s.qStars?.[q]) return;
  const stars = starsByGroup(s);
  s.qStars = { ...(s.qStars ?? {}), [q]: stars };
  // [M120] each medal goes in the person's career history
  for (const x of stars) {
    const p = s.people.find((pp) => pp.id === x.id);
    if (!p) continue;
    const i = stars.filter((y) => y.group === x.group).indexOf(x);
    logCareer(s, p, "star", `${MEDAL[i] ?? "★"} ${medalLabel(i, x.group)} · ${q} all-hands`);
  }
  const ks = Object.keys(s.qStars);
  if (ks.length > 40) delete s.qStars[ks.sort()[0]];
  if (!s.people.some((p) => !p.founder)) return; // nobody to tell yet (the stars are kept anyway)
  const r = quarterReport(s, q),
    h = headlines(s, r).slice(0, 3);
  const medals = stars
    .filter((x, i) => stars.findIndex((y) => y.group === x.group) === i)
    .slice(0, 4)
    .map((x) => `🥇 ${x.name} (${x.group})`);
  const G = quarterGoals(s, q);
  feed(
    s,
    "decision",
    feedMsg("Your {{q}} all-hands is ready", { q }),
    feedMsg(
      "{{v0}}{{v1}}{{v2}}\n\nCompany → All hands has the numbers, products, goals, notes from each C-level and the medals. Hold it to share them with everyone: {{v3}}, morale up to +3 for everyone.",
      {
        v0: h.length ? sentencesMsg(h) : feedMsg("A quiet quarter."),
        v1: G.avg != null ? feedMsg(" Leadership delivered {{v0}}% of its goals.", { v0: Math.round(G.avg * 100) }) : "",
        v2: medals.length
          ? feedMsg("\n\nTop performers: {{v0}}{{v1}}.", {
              v0: medals.join(", "),
              v1: stars.length > medals.length ? feedMsg(" and {{v0}} more", { v0: stars.length - medals.length }) : "",
            })
          : "",
        v3: fmt$(eventCost(s, "allhands").cost),
      },
    ),
    [
      { label: feedMsg("Hold the all-hands"), action: { t: "holdEvent", k: "allhands" } as never },
      { label: feedMsg("Not this time"), action: { t: "noop" } },
    ],
  );
}

export interface GoalLine {
  title: FeedText;
  who: string;
  whoId: string;
  seat: string;
  pct: number;
  base: string;
  now: string;
  target: string;
  steps: [number, number];
  done: boolean /** what the number counts, when it isn't obvious */;
  note?: string;
}
/** [M120] Headcount goals count the group, as the world ranking does: say so, so it doesn't clash with "Employees". */
export function groupNote(s: GameState): string {
  const emp = s.people.filter((p) => !p.founder).length,
    sub = groupSubHeads(s);
  return tr("Counts the whole group, as the world ranking does: {{emp}} employees + you{{v1}}.", {
    emp,
    v1: sub ? tr(" + {{sub}} at companies you acquired", { sub }) : "",
  });
}
/** [M120] The leadership's goals for a quarter: live progress for the current one, final scores for closed ones. */
export function quarterGoals(
  s: GameState,
  q: string,
): { goals: GoalLine[]; avg: number | null; strategy?: FeedText; why?: FeedText; misread?: FeedText } {
  const e = s.exec;
  if (!e) return { goals: [], avg: null };
  const h = e.hist.find((x) => x.q === q),
    live = !h && e.q === q;
  const okrs = h ? h.okrs : live ? e.props.filter((o) => e.picked.includes(o.id)) : [];
  const goals = okrs.map((o) => {
    const v = h ? (o.end ?? o.base) : measure(s, o),
      sc = h ? (o.score ?? 0) : scoreOf(s, o);
    const who = s.people.find((p) => p.id === o.who);
    return {
      title: o.title,
      whoId: o.who,
      who: who ? (who.founder ? "You" : who.name) : "Former colleague",
      seat: o.seat,
      pct: sc,
      base: fmtOkr(o, o.base),
      now: fmtOkr(o, v),
      target: fmtOkr(o, o.target),
      steps: [(o.steps ?? []).filter((x) => x.done).length, (o.steps ?? []).length] as [number, number],
      done: !live,
      note: o.kind === "heads" ? groupNote(s) : undefined,
    };
  });
  const avg = goals.length ? goals.reduce((a, g) => a + g.pct, 0) / goals.length : null;
  const st = live ? e.strategy : undefined;
  return { goals, avg, strategy: st?.title, why: st?.why, misread: h?.misread };
}

export interface ExecNote {
  d: string;
  seat: string;
  who: Person | null;
  you: boolean;
  scope: string;
  lines: string[];
  lack?: string;
}
/** [M120] A short note from each executive about their scope, built from the quarter's real numbers. */
export function execNotes(s: GameState, r: QReport, prev?: QReport): ExecNote[] {
  const pc = (a: number, b: number) => (b ? `${a >= b ? "+" : "−"}${Math.abs(Math.round((a / b - 1) * 100))}%` : "");
  const allGoals = quarterGoals(s, r.q).goals;
  const bugs = Math.round(s.products.reduce((a, p) => a + p.bugs, 0));
  const staff = s.people.filter((p) => !p.founder),
    morale = staff.length ? Math.round(staff.reduce((a, p) => a + p.morale, 0) / staff.length) : 0;
  const run = runway(s),
    seen = seenReport(s),
    worries = seatWorries(seen);
  const out: ExecNote[] = [];
  for (const [d, seat, from] of SEATS) {
    const h = seatHolder(s, d),
      info = SEAT_INFO[d];
    if (!h.who && s.people.length < from) continue;
    const lines: string[] = [];
    if (d === "exec") {
      const st = s.exec?.strategy;
      if (st) lines.push(tr("Our focus: {{v0}}. {{why}}", { v0: say(st.title), why: say(st.why) }));
      lines.push(
        r.profit >= 0
          ? tr("{{q}}: {{rev}} revenue, {{v0}} profit.", { q: r.q, rev: fmt$(r.rev), v0: fmt$(r.profit) })
          : tr("{{q}}: {{rev}} revenue, {{v0}} loss.", { q: r.q, rev: fmt$(r.rev), v0: fmt$(-r.profit) }),
      );
      if (prev?.rev) lines.push(tr("Revenue is {{v0}} on {{q}}.", { v0: pc(r.rev, prev.rev), q: prev.q }));
      if (r.rankEnd) {
        const n = r.rankEnd.toLocaleString(numLoc()),
          by = Math.abs((r.rankStart || r.rankEnd) - r.rankEnd).toLocaleString(numLoc());
        lines.push(
          !r.rankStart || r.rankStart === r.rankEnd
            ? tr("We're #{{n}} in the world.", { n })
            : r.rankEnd < r.rankStart
              ? tr("We're #{{n}} in the world, up {{by}} places.", { n, by })
              : tr("We're #{{n}} in the world, down {{by}} places.", { n, by }),
        );
      }
    } else if (d === "eng") {
      const out = r.launches.filter((l) => l.what === "launched").map((l) => l.name);
      lines.push(tr("Features shipped: {{n}}.", { n: r.shipped.length }));
      if (out.length) lines.push(tr("We launched {{names}}.", { names: out.join(", ") }));
      lines.push(tr("Open bugs across our products: {{n}}.", { n: bugs }));
    } else if (d === "marketing") {
      lines.push(tr("Users {{a}} → {{b}}.", { a: fmtN(r.usersStart), b: fmtN(r.users) }));
      lines.push(tr("Recurring revenue {{a}} → {{b}} a month.", { a: fmt$(r.mrrStart), b: fmt$(r.mrrEnd) }));
    } else if (d === "sales") {
      lines.push(
        tr("Client jobs delivered: {{n}}, for {{pay}}. Late: {{late}}.", { n: r.gigs.n, pay: fmt$(r.gigs.pay), late: r.gigs.late }),
      );
      if (r.gigs.biggest)
        lines.push(tr("The biggest: {{client}}, {{pay}}.", { client: r.gigs.biggest.client, pay: fmt$(r.gigs.biggest.pay) }));
    } else if (d === "finance") {
      lines.push(tr("Costs {{a}} against {{b}} revenue; cash today {{c}}.", { a: fmt$(r.cost), b: fmt$(r.rev), c: fmt$(s.cash) }));
      lines.push(
        run === Infinity
          ? tr("We cover our costs every month.")
          : tr("Runway: {{v0}} months at today's pace.", { v0: run > 120 ? "120+" : run.toFixed(1) }),
      );
      for (const x of r.rounds) lines.push(tr("We closed the {{l}}: {{v0}} from {{by}}.", { l: tr(x.l), v0: fmt$(x.inv), by: x.by }));
    } else if (d === "people") {
      lines.push(
        tr("{{a}} → {{b}} people. Joined {{v0}}, left {{v1}}, promoted {{v2}}.", {
          a: r.headsStart,
          b: r.headsEnd,
          v0: r.hires.length,
          v1: r.leavers.length,
          v2: r.promos.length,
        }),
      );
      lines.push(tr("Average morale {{v0}}%.", { v0: morale }));
      if (morale < 45) lines.push(tr("That's my top worry: pay against market and workload first."));
    } else if (d === "legal") {
      const risky = atRisk(s).length,
        open = (s.suits ?? []).filter((x) => x.done == null).length;
      lines.push(
        tr("Legal coverage {{v0}}%: {{v1}} at-risk contractor{{v2}}, {{v3}} open case{{v4}}.", {
          v0: Math.round(legalCov(s) * 100),
          v1: risky,
          v2: risky === 1 ? "" : "s",
          v3: open,
          v4: open === 1 ? "" : "s",
        }),
      );
      if (legalCov(s) < 0.3) lines.push(tr("With little in-house counsel, inspections and subsidiaries carry full risk and cost."));
    } else if (d === "product") {
      const pms = productManagers(s),
        tested = testedCount(s);
      lines.push(tr("{{v0}} product manager{{v1}}, {{v2}} ideas tested so far.", { v0: pms, v1: pms === 1 ? "" : "s", v2: tested }));
      lines.push(
        r.shipped.length ? tr("Features shipped this quarter: {{v0}}.", { v0: r.shipped.length }) : tr("No features shipped this quarter."),
      );
    } else if (d === "security") {
      const floor = Math.round(secFloor(s) * 100),
        eng = s.people.filter((p) => !p.founder && roleOf(p.role).d === "security").length;
      lines.push(
        tr("Security maturity of the least secure live product: {{v0}}%. {{v1}} security engineer{{v2}}, {{v3}} breach{{v4}} on record.", {
          v0: floor,
          v1: eng,
          v2: eng === 1 ? "" : "s",
          v3: (s.breaches ?? []).length,
          v4: (s.breaches ?? []).length === 1 ? "" : "s",
        }),
      );
      if (!eng) lines.push(tr("No security engineers yet: the seat proposes the hire, but no security work happens until one joins."));
    } else if (d === "coo") {
      const w = cooWork(s, r.q);
      lines.push(
        tr("Carried {{v0}} plan step{{v1}} for empty seats this quarter; {{v2}} still waiting.", {
          v0: w.done,
          v1: w.done === 1 ? "" : "s",
          v2: w.pending,
        }),
      );
      if (w.seats) lines.push(tr("Covering {{v0}} empty seat{{v1}} on the executive team.", { v0: w.seats, v1: w.seats === 1 ? "" : "s" }));
    } else if (d === "cso" && h.who) {
      const n = problems(seen).length;
      lines.push(n ? tr("Problems I see across the company: {{n}}.", { n }) : tr("I see no problem that needs a plan across the company."));
    }
    const gs = h.who ? allGoals.filter((g) => g.whoId === h.who!.id) : [];
    if (gs.length) lines.push(tr("My goals: {{v0}}.", { v0: gs.map((g) => `${say(g.title)} ${Math.round(g.pct * 100)}%`).join("; ") }));
    // [#352] the same worry the advisor and the Leadership screen show for this seat
    const w = h.who ? worries.get(d) : undefined;
    if (w) lines.push(tr("What worries me now: {{v0}}.", { v0: w.title }));
    out.push({ d, seat, who: h.who, you: h.you, scope: info?.is ?? "", lines, lack: h.who ? undefined : info?.lack });
  }
  return out;
}
