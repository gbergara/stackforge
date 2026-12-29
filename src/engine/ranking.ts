import { tr } from "../i18n/core";
import { businessAssets } from "./ledger";
import { feedMsg } from "../i18n/messages";
import { officesOf } from "./expansion";
import { rivalOffices } from "./founders";
import { numLoc } from "./core";
// [M111, M112] The world's software companies, your rank among them, and your company's stage.
// Industry size: software + IT services worldwide by year (Gartner IT spending; OECD IT Outlook).
// The giants: fictional megacorps on the revenue arcs of real archetypes (data/megacorps.ts), with noise and momentum.
// Below them: Zipf's law for firm size (Axtell 2001, Science 293: exponent ≈ 1). A few hundred large firms are simulated
// one by one; the long tail (hundreds of thousands of firms) is the Zipf curve itself, so any revenue maps to a rank.
// Growth of the simulated firms: Gibrat's law (proportionate random growth) with volatility falling with size
// (Stanley et al. 1996, Nature 379), momentum (AR(1) drift), and a weak pull back to the Zipf curve; firms that fall
// out of the top few hundred are replaced by risers. Market value: revenue × the era's software EV/Sales (Damodaran).
// Stages: the EU SME definition (96/280/EC, then 2003/361/EC from 2005) and the OECD-Eurostat
// high-growth enterprise (>20% annualised over three years, 10+ employees at the start).
import type { GameState } from "./types";
import { groupSubHeads } from "./outsourcing";
import { CATS, type CategoryId } from "./data/categories";
import { citiesIn, cityById } from "./data/offices";
import { MEGAS, megaTrend, type Mega } from "./data/megacorps";
import { dateOf, feed, fmt$, year, MONTHS } from "./core";
import { Rng } from "./rng";
import { clamp } from "./models";
import { newRival } from "./rivals";

export interface Firm {
  id: string;
  name: string;
  cc: string;
  city: string;
  founded: number;
  rev: number;
  lk: number;
  drift: number;
  prod: number;
  rpe: number;
  gone?: number;
  fate?: string;
  hist?: number[];
  fight?: number;
}
export interface RankRow {
  id: string;
  rank: number;
  name: string;
  cc: string;
  city: string;
  founded: number;
  rev: number;
  heads: number;
  products: number;
  users: number;
  value: number;
  growth: number;
  me?: boolean;
  rival?: string;
  mega?: string;
  synth?: boolean;
  /** [#123] countries with an office, home first */
  offices?: string[];
}

/** The world software and IT-services industry, € billions a year (Gartner IT spending: software + IT services;
 * OECD Information Technology Outlook): ≈ €330B in 1998, €750B in 2008, €1.6T in 2024. */
const WORLD_B: [number, number][] = [
  [1998, 330],
  [2000, 420],
  [2001, 410],
  [2003, 430],
  [2005, 520],
  [2008, 750],
  [2009, 720],
  [2012, 900],
  [2015, 1000],
  [2019, 1250],
  [2021, 1400],
  [2024, 1600],
  [2026, 1750],
];
const yfOf = (s: GameState) => {
  const d = dateOf(s);
  return d.getFullYear() + d.getMonth() / 12;
};
const lerp = (t: [number, number][], y: number) => {
  if (y <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++)
    if (y < t[i][0]) {
      const [a, va] = t[i - 1],
        [b, vb] = t[i];
      return va + (vb - va) * ((y - a) / (b - a));
    }
  return t[t.length - 1][1];
};
export const worldRevenue = (s: GameState) => lerp(WORLD_B, yfOf(s)) * 1e9;
/** Below the giants, the k-th firm makes A·k^−α (Zipf; Axtell 2001: α ≈ 1). */
export const ALPHA = 1.05;
export const zipfA = (s: GameState) => 0.035 * worldRevenue(s);
export const revAtRank = (s: GameState, k: number) => zipfA(s) * Math.pow(Math.max(1, k), -ALPHA);
/** [M122] How many software firms exist (Eurostat SBS + US Census SUSB, scaled to the world: ≈0.6M in 1998 → ≈2M by 2024). */
export const FIRMS: [number, number][] = [
  [1998, 600000],
  [2008, 1100000],
  [2016, 1600000],
  [2024, 2000000],
  [2030, 2300000],
];
export const firmCount = (s: GameState) => lerp(FIRMS, yfOf(s));
/** A revenue's place in the Zipf tail; below the smallest firm there is no lower place than last. */
export const rankAtRev = (s: GameState, rev: number) => Math.min(firmCount(s), Math.pow(zipfA(s) / Math.max(1, rev), 1 / ALPHA));
/** Revenue per employee of an established software firm: ≈ €150k in 1998, rising ≈2.5% a year (annual reports). */
export const revPerHead = (y: number) => 150000 * Math.pow(1.025, y - 1998);
/** Software EV/Sales by era (Damodaran): the dot-com bubble, its crash, 2008, the cheap-money peak of 2021. */
const MULT: [number, number][] = [
  [1998, 6],
  [1999, 11],
  [2000, 14],
  [2001, 5],
  [2002, 3],
  [2003, 3.5],
  [2005, 4.5],
  [2007, 5],
  [2008, 2.8],
  [2009, 3.2],
  [2013, 4.5],
  [2017, 6],
  [2020, 9],
  [2021, 12],
  [2022, 6],
  [2024, 7],
];
export const psMultiple = (yf: number) => lerp(MULT, yf);
const valueOf = (s: GameState, rev: number, growth: number) => rev * psMultiple(yfOf(s)) * clamp(1 + 2.5 * growth, 0.5, 3);
export const fmtRev = (v: number) =>
  v >= 1e9 ? `€${(v / 1e9).toFixed(v >= 1e11 ? 0 : 1)}B` : v >= 1e6 ? `€${(v / 1e6).toFixed(1)}M` : fmt$(Math.round(v));
export const fmtRank = (k: number) => `#${Math.round(k).toLocaleString(numLoc())}`;

const A = [
  "Ver",
  "Nor",
  "Tal",
  "Quan",
  "Ori",
  "Sil",
  "Del",
  "Mar",
  "Cor",
  "Hal",
  "Ast",
  "Bel",
  "Cyr",
  "Dyn",
  "Eri",
  "Fal",
  "Gal",
  "Hel",
  "Ion",
  "Kor",
  "Lux",
  "Mer",
  "Nov",
  "Ost",
  "Pal",
  "Rho",
  "Sev",
  "Tor",
  "Ulm",
  "Vel",
  "Wex",
  "Xen",
  "Yor",
  "Zed",
  "Ard",
  "Bri",
  "Cal",
  "Dor",
  "Esk",
  "Fyn",
];
const B = ["ant", "ex", "ion", "ara", "ica", "ent", "ova", "is", "on", "ix", "ia", "um", "ora", "eon", "ys"];
const C2 = [
  "Systems",
  "Software",
  "Technologies",
  "Group",
  "Labs",
  "Digital",
  "Solutions",
  "Networks",
  "Data",
  "Computing",
  "Consulting",
  "",
  "",
  "",
];
const BIG_CC = [
  "US",
  "US",
  "US",
  "US",
  "US",
  "US",
  "DE",
  "GB",
  "JP",
  "FR",
  "IN",
  "IN",
  "IL",
  "SE",
  "NL",
  "CA",
  "KR",
  "ES",
  "IE",
  "CN",
  "CN",
  "FI",
  "CH",
  "BR",
  "PL",
];
type R = Rng;
function firmName(r: R, taken: Set<string>) {
  for (let i = 0; i < 80; i++) {
    const c = r.pick(C2),
      n = `${r.pick(A)}${r.pick(B)}${c ? " " + c : ""}`;
    if (!taken.has(n)) {
      taken.add(n);
      return n;
    }
  }
  return `Firm ${taken.size}`;
}
const cityIn = (r: R, cc: string) => {
  const cs = citiesIn(cc);
  return cs.length ? r.pick(cs).l : "";
};
/** The league's own random stream (seeded once from the game's, without drawing from it). */
function wrng(s: GameState) {
  const w = s.world!;
  w.rng ??= new Rng(((s.rng?.[0] ?? 1) ^ 0x9e3779b9 ^ s.day) >>> 0).s as [number, number, number, number];
  return new Rng(w.rng);
}

const BIG = 260,
  OUT = Math.log(420);
function newFirm(s: GameState, r: R, k: number, founded: number, taken: Set<string>): Firm {
  const cc = r.pick(BIG_CC);
  const f: Firm = {
    id: `w${s.world!.next++}`,
    name: firmName(r, taken),
    cc,
    city: cityIn(r, cc),
    founded,
    rev: 0,
    lk: Math.log(k),
    drift: r.gauss(0, 0.02),
    prod: 0.5 + r.next(),
    rpe: Math.exp(r.gauss(0, 0.3)),
  };
  f.rev = revAtRank(s, k);
  return f;
}
/** The league from scratch: the giants (stateless trend × noise) and BIG simulated large firms on the Zipf curve. */
export function seedWorld(s: GameState) {
  if (s.world?.v === 2) return;
  const old = s.world;
  s.world = {
    v: 2,
    firms: [],
    next: 1,
    rankHist: [],
    best: 0,
    at1: 0,
    at1Best: 0,
    seen: [],
    mega: {},
    entered: old?.entered ?? [],
    stage: old?.stage,
    rng: old?.rng,
  };
  const r = wrng(s),
    y = year(s),
    taken = new Set(MEGAS.map((m) => m.name));
  for (let i = 0; i < BIG; i++)
    s.world.firms.push(newFirm(s, r, 3 + i * 1.5 * Math.exp(r.gauss(0, 0.1)), y - Math.round(r.range(3, 40)), taken));
}
const megaRev = (s: GameState, m: Mega) => megaTrend(m, yfOf(s)) * Math.exp(s.world?.mega?.[m.id]?.f ?? 0);
const growthOf = (h?: number[]) =>
  h && h.length >= 13
    ? h[h.length - 1] / Math.max(1, h[h.length - 13]) - 1
    : h && h.length >= 2
      ? Math.pow(h[h.length - 1] / Math.max(1, h[0]), 12 / (h.length - 1)) - 1
      : 0;

/** Your trailing-12-month revenue and growth on the 12 months before. */
export function myRevenue(s: GameState) {
  const m = s.monthly,
    ttm = m.slice(-12).reduce((a, x) => a + x.rev, 0),
    prev = m.slice(-24, -12).reduce((a, x) => a + x.rev, 0);
  return { ttm, growth: prev > 0 && m.length >= 24 ? ttm / prev - 1 : 0 };
}
/** [#327] Operating revenue over the last 12 closed months: all revenue except one-off asset sales (subsidiary
 * disposals). Under IFRS 5 / IAS 1, disposal proceeds are not operating revenue; growth goals use this so a
 * single sale doesn't inflate the base and target when it rolls out of the 12-month window. */
export function operatingRevenue(s: GameState) {
  let total = 0;
  for (const m of s.monthly.slice(-12)) {
    const oneOff = Object.entries(m.books?.rev ?? {}).reduce((a, [k, v]) => a + (k.startsWith("Asset sales|") ? v : 0), 0);
    total += m.rev - oneOff;
  }
  return total;
}
/** OECD-Eurostat (2007). Compare two month-end counts 36 months apart.
 * Turnover needs two full 12-month totals ending on those same dates. */
export function growth3(s: GameState) {
  const m = s.monthly,
    start = m.at(-37)?.heads,
    end = m.at(-1)?.heads;
  // The ten-employee threshold governs eligibility, not the measured growth rate.
  const jobs = start && start > 0 && end != null ? Math.cbrt(end / start) - 1 : null;
  const base = m.length >= 48 ? m.slice(-48, -36).reduce((a, x) => a + x.rev, 0) : 0;
  const sales = base > 0 ? Math.cbrt(myRevenue(s).ttm / base) - 1 : null;
  return { jobs, sales, best: jobs == null ? sales : sales == null ? jobs : Math.max(jobs, sales) };
}
export const rivalRev = (x: NonNullable<GameState["rivals"]>[number]) =>
  x.users * x.price * (x.model === "ads" ? 1 : x.model === "once" ? 0.08 * 0.15 : x.model === "freemium" ? 0.03 : 0.05) * 12;

/** The league table: giants, large firms, independent market rivals and you, each with a world rank. */
export function ranking(s: GameState): RankRow[] {
  const y = year(s),
    yf = yfOf(s),
    rows: RankRow[] = [];
  for (const m of MEGAS) {
    const rev = megaRev(s, m);
    if (rev < 1e5) continue;
    const g = megaTrend(m, yf) / Math.max(1, megaTrend(m, yf - 1)) - 1;
    const kids = (s.rivals ?? []).filter((x) => x.parent === m.id && x.gone == null);
    rows.push({
      id: m.id,
      rank: 0,
      name: m.name,
      cc: m.cc,
      city: m.city,
      founded: m.founded,
      rev,
      heads: Math.max(5, Math.round(rev / (m.rpe * 1000 * Math.pow(1.02, y - 1998)))),
      products: 8 + Math.round(Math.log10(rev / 1e8) * 6) + kids.length,
      users: Math.round(rev / 25),
      value: valueOf(s, rev, g),
      growth: g,
      mega: m.what,
      offices: officesOf(m.cc, megaTrend(m, yf - 1), y),
    });
  }
  for (const f of s.world?.firms ?? [])
    if (f.gone == null) {
      const g = growthOf(f.hist);
      rows.push({
        id: f.id,
        rank: 0,
        name: f.name,
        cc: f.cc,
        city: f.city,
        founded: f.founded,
        rev: f.rev,
        heads: Math.max(10, Math.round(f.rev / (revPerHead(y) * f.rpe))),
        products: Math.max(1, Math.round((1 + 2 * Math.log10(Math.max(1, f.rev / 1e6))) * f.prod)),
        users: Math.round(f.rev / 40),
        value: valueOf(s, f.rev, g),
        growth: g,
        offices: officesOf(f.cc, f.hist?.[0] ?? f.rev, y),
      });
    }
  for (const x of (s.rivals ?? []).filter((v) => v.gone == null && !v.parent)) {
    const rev = rivalRev(x);
    if (rev < 1e4) continue;
    const g = x.hist && x.hist.length > 12 ? x.hist[x.hist.length - 1][1] / Math.max(1, x.hist[x.hist.length - 13][1]) - 1 : 0;
    rows.push({
      id: x.id,
      rank: 0,
      name: x.name,
      cc: x.founder?.cc ?? "",
      city: "",
      founded: year(s, x.since),
      rev,
      heads: Math.max(2, Math.round(rev / (revPerHead(y) * 0.6))),
      products: 1,
      users: x.users,
      value: valueOf(s, rev, g),
      growth: g,
      rival: CATS[x.cat].l,
      offices: rivalOffices(s, x),
    });
  }
  if (s.company) {
    const { ttm, growth } = myRevenue(s),
      subs = s.subs ?? [];
    rows.push({
      id: "me",
      rank: 0,
      name: s.company.name,
      cc: s.people.find((p) => p.founder)?.cc ?? "ES",
      city: s.hq ? (cityById(s.offices.find((o) => o.id === s.hq)?.city ?? "")?.l ?? "") : "",
      founded: s.company.founded ?? y,
      rev: ttm,
      heads: s.people.length + groupSubHeads(s),
      products: s.products.filter((p) => p.stage !== "dev").length + subs.reduce((a, x) => a + x.products, 0),
      users: Math.round(s.products.reduce((a, p) => a + p.users, 0)),
      value: valueOf(s, ttm, growth),
      growth,
      me: true,
      offices: [...new Set(s.offices.map((o) => cityById(o.city).cc))],
    });
  }
  rows.sort((a, b) => b.rev - a.rev);
  // ranks: the simulated firms are the top; below the smallest of them, the Zipf tail says how many firms are ahead
  const floor = Math.min(...(s.world?.firms ?? []).filter((f) => f.gone == null).map((f) => f.rev), Infinity);
  rows.forEach((x, i) => {
    x.rank = x.rev >= floor ? i + 1 : Math.max(i + 1, Math.round(rankAtRev(s, x.rev)), (rows[i - 1]?.rank ?? 0) + 1);
  });
  return rows;
}
/** Companies of the tail around a rank (not simulated one by one: named and sized from the Zipf curve). */
export function neighbours(s: GameState, rank: number, n: number, taken: Set<number>): RankRow[] {
  const out: RankRow[] = [],
    y = year(s);
  for (let k = Math.max(1, rank - n); k <= rank + n; k++) {
    if (taken.has(k)) continue;
    let h = (k * 2654435761) >>> 0;
    const nx = () => {
      h = (Math.imul(h ^ (h >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
      return h / 4294967296;
    };
    const cc = BIG_CC[Math.floor(nx() * BIG_CC.length)],
      rev = revAtRank(s, k),
      c = C2[Math.floor(nx() * C2.length)];
    out.push({
      id: `z${k}`,
      rank: k,
      name: `${A[Math.floor(nx() * A.length)]}${B[Math.floor(nx() * B.length)]}${c ? " " + c : ""}`,
      cc,
      city: "",
      founded: y - 1 - Math.floor(nx() * 15),
      rev,
      heads: Math.max(1, Math.round(rev / (revPerHead(y) * 0.5))),
      products: 1 + Math.floor(nx() * 3),
      users: Math.round(rev / 30),
      value: valueOf(s, rev, 0.1),
      growth: nx() * 0.4 - 0.1,
      synth: true,
    });
  }
  return out;
}

/** Monthly: the giants' noise, the large firms' Gibrat growth, risers and fallers, giants entering markets, your rank. */
export function worldMonth(s: GameState) {
  if (s.world?.v !== 2) seedWorld(s);
  const w = s.world!,
    r = wrng(s),
    y = year(s),
    yf = yfOf(s);
  const meRev = myRevenue(s).ttm;
  w.mega ??= {};
  for (const m of MEGAS) {
    const st = (w.mega[m.id] ??= { f: r.gauss(0, 0.05) });
    st.f = 0.97 * st.f + r.gauss(0, 0.012) + (st.fight != null && s.day < st.fight ? 0.008 : 0);
    if (meRev > megaRev(s, m) * 0.85 && meRev < megaRev(s, m) && st.fight == null && megaTrend(m, yf) > 0) {
      st.fight = s.day + 365;
      feed(
        s,
        "bad",
        feedMsg("{{name}} is fighting back", { name: m.name }),
        feedMsg("You're closing in on them ({{v0}} vs {{v1}} a year). Expect price cuts, bundling and aggressive hiring.", {
          v0: fmtRev(meRev),
          v1: fmtRev(megaRev(s, m)),
        }),
      );
    }
  }
  const live = w.firms.filter((f) => f.gone == null).sort((a, b) => a.lk - b.lk);
  live.forEach((f, i) => {
    f.drift = 0.9 * f.drift + r.gauss(0, 0.006);
    const size = Math.exp(-ALPHA * f.lk),
      sigma = 0.045 * Math.pow(size / Math.exp(-ALPHA * Math.log(3)), -0.08); // Stanley: smaller firms swing more
    const young = y - f.founded < 8 ? 0.004 : 0,
      fight = f.fight != null && s.day < f.fight ? 0.01 : 0;
    if (meRev > f.rev * 0.85 && meRev < f.rev && f.fight == null && r.chance(0.1)) {
      f.fight = s.day + 365;
      feed(
        s,
        "bad",
        feedMsg("{{name}} is fighting back", { name: f.name }),
        feedMsg("You're closing in on them ({{v0}} vs {{v1}} a year). They're cutting prices and spending on marketing to stay ahead.", {
          v0: fmtRev(meRev),
          v1: fmtRev(f.rev),
        }),
      );
    }
    f.lk += -(f.drift + young + fight) + r.gauss(0, sigma / ALPHA) + 0.01 * (Math.log(3 + i * 1.5) - f.lk); // Gibrat + momentum + pull to the curve
    f.rev = revAtRank(s, Math.exp(f.lk));
    (f.hist ??= []).push(Math.round(f.rev / 1000) * 1000);
    if (f.hist.length > 13) f.hist.shift();
    if (f.lk > OUT) {
      f.gone = s.day;
      f.fate = r.chance(0.3) ? `bought by ${r.pick(MEGAS.filter((m) => megaTrend(m, yf) > 1e9)).name}` : "fell out of the top 400";
    }
  });
  const taken = new Set([...MEGAS.map((m) => m.name), ...w.firms.map((f) => f.name)]);
  while (w.firms.filter((f) => f.gone == null).length < BIG)
    w.firms.push(newFirm(s, r, r.range(180, 380), y - Math.round(r.range(1, 10)), taken));
  w.firms = w.firms.filter((f) => f.gone == null || s.day - f.gone < 120);
  megaEntries(s);
  // your rank, everyone's movement, milestones and stage
  const rows = ranking(s),
    me = rows.find((x) => x.me),
    rank = me?.rank ?? 0,
    prev = w.rankHist.length ? w.rankHist[w.rankHist.length - 1][1] : 0;
  const now: Record<string, number> = {};
  rows.forEach((x) => {
    if (x.rank <= 300 || x.me || x.rival) now[x.id] = x.rank;
  });
  w.lm = now;
  if (!w.ly || dateOf(s).getMonth() === 0) w.ly = now;
  (w.top ??= []).push([s.day, Math.round(me?.rev ?? 0), Math.round(rows[0]?.rev ?? 0), rows[0]?.id ?? ""]);
  if (w.top.length > 480) w.top.shift();
  if (!me) return;
  w.rankHist.push([s.day, rank]);
  if (w.rankHist.length > 480) w.rankHist.shift();
  if (!w.best || rank < w.best) w.best = rank;
  if (rank === 1) {
    w.at1 += 30;
    w.m1 = (w.m1 ?? 0) + 1;
    w.at1Best = Math.max(w.at1Best, w.at1);
    for (const [yrs, l] of [
      [1, "a year"],
      [3, "three years"],
      [5, "five years"],
      [10, "ten years"],
    ] as const)
      if (w.at1 === yrs * 360 && !w.seen.includes(-yrs)) {
        w.seen.push(-yrs);
        feed(s, "good", `#1 for ${l}`, feedMsg("The world's biggest software company for {{l}} running.", { l }));
      }
  } else w.at1 = 0;
  if (prev && rank < prev) {
    const tier = TIERS.find((t) => rank <= t && prev > t);
    const passed = rows.filter((x) => !x.me && x.rank < prev && x.rank >= rank && !x.synth).map((x) => x.name);
    if (tier && !w.seen.includes(tier)) {
      w.seen.push(tier);
      feed(
        s,
        "good",
        tier === 1
          ? feedMsg("You are the world's #1 software company")
          : tier === 3
            ? feedMsg("On the world's podium: top 3")
            : feedMsg("Top {{v0}} in the world", { v0: tier.toLocaleString(numLoc()) }),
        tier === 1
          ? feedMsg("Ahead of {{v0}}. Now keep it: the others are coming.", { v0: passed[0] ?? "everyone" })
          : feedMsg("{{v0}} {{y}}: {{v2}} by revenue{{v3}}. See Ranking.", {
              v0: MONTHS[dateOf(s).getMonth()],
              y,
              v2: fmtRank(rank),
              v3: passed.length ? feedMsg(", past {{v0}}", { v0: passed.slice(0, 3).join(", ") }) : "",
            }),
      );
    } else if (passed.length && rank <= 300)
      feed(
        s,
        "good",
        feedMsg("You overtook {{v0}}{{v1}}", {
          v0: passed[0],
          v1: passed.length > 1 ? feedMsg(" and {{v0}} more", { v0: passed.length - 1 }) : "",
        }),
        feedMsg("Now {{v0}} in the world by revenue.", { v0: fmtRank(rank) }),
      );
  } else if (prev === 1 && rank > 1)
    feed(
      s,
      "bad",
      feedMsg("{{name}} took the #1 spot", { name: rows[0].name }),
      feedMsg("You're {{v0}} now. Win it back.", { v0: fmtRank(rank) }),
    );
  stageCheck(s, rows);
}
const TIERS = [1, 3, 10, 50, 100, 500, 1000, 10000];

/** Giants enter the game's markets at historical moments: as strong rivals, with their parent's name and brand. */
const NOUN: Record<string, string> = {
  website: "Portal",
  saas: "Business",
  desktop: "Office",
  shop: "Commerce",
  community: "Social",
  mobile: "Apps",
  api: "Cloud",
  game: "Games",
  ai: "Assistant",
};
export function megaEntries(s: GameState) {
  const w = s.world!,
    yf = yfOf(s);
  w.entered ??= [];
  const mine = new Set(s.products.filter((p) => p.stage !== "dev").map((p) => p.cat));
  for (const m of MEGAS)
    for (const [cat, at] of m.enters) {
      const key = `${m.id}:${cat}`;
      if (w.entered.includes(key) || yf < at || !CATS[cat as CategoryId] || CATS[cat as CategoryId].from > yf) continue;
      if (!(s.rivals ?? []).some((x) => x.cat === cat)) continue; // markets nobody simulates yet get them when you enter (seedRivals runs first)
      if ((s.rivals ?? []).filter((x) => x.cat === cat && x.parent && x.gone == null).length >= 2) {
        w.entered.push(key);
        continue;
      } // two giants per market at most
      w.entered.push(key);
      const x = newRival(s, cat as CategoryId, s.day, true);
      x.name = `${m.name.split(" ")[0]} ${NOUN[cat] ?? "Apps"}`;
      x.parent = m.id;
      x.brand = Math.round(clamp(1.4 + Math.log10(Math.max(1, megaTrend(m, yf) / 1e9)) * 0.6, 1.2, 3) * 100) / 100;
      x.rating = Math.round(clamp(x.rating + 0.2, 3.4, 4.6) * 10) / 10;
      x.users = Math.round(x.users * (yf - at < 1 ? 0.25 : 1)); // a fresh entry starts small and grows on its brand
      s.rivals!.push(x);
      if (mine.has(cat as CategoryId))
        feed(
          s,
          "bad",
          `${m.name} enters ${CATS[cat as CategoryId].l.toLowerCase()}`,
          feedMsg("{{name}} launches with {{v1}}'s brand and money behind it ({{v2}} a year). Expect pressure on price and users.", {
            name: x.name,
            v1: m.name,
            v2: fmtRev(megaRev(s, m)),
          }),
        );
    }
}

/** The company just above you, the gap, and months to pass it at both growth rates. */
export function chase(s: GameState, rows = ranking(s)) {
  const i = rows.findIndex((x) => x.me);
  if (i < 0) return null;
  const me = rows[i];
  if (me.rank === 1) return { rank: 1, me, next: rows[1], lead: me.rev - (rows[1]?.rev ?? 0) };
  const up = rows[i - 1] && rows[i - 1].rank === me.rank - 1 ? rows[i - 1] : neighbours(s, me.rank - 1, 0, new Set())[0];
  const gap = up.rev - me.rev,
    gm = Math.log(1 + Math.max(-0.9, me.growth)) / 12,
    gu = Math.log(1 + Math.max(-0.9, up.synth ? 0.08 : up.growth)) / 12;
  const months = gm > gu && me.rev > 0 ? Math.log(up.rev / Math.max(1, me.rev)) / (gm - gu) : Infinity;
  return { rank: me.rank, me, up, gap, months, top: rows[0] };
}

/** Milestones: [key in world.seen, label]. Ranks are positive, years held at #1 negative. */
export const MILESTONES: [number, string][] = [
  [10000, "Top 10,000"],
  [1000, "Top 1,000"],
  [100, "Top 100"],
  [10, "Top 10"],
  [3, "Podium"],
  [1, "World #1"],
  [-1, "#1 for a year"],
  [-5, "#1 for 5 years"],
  [-10, "#1 for 10 years"],
];

// ── Company stages ──────────────────────────────────────────────────────────────────────────────────────────────
type Requirement = [label: string, value: number, target: number, format: (v: number) => string, strict?: boolean];
export const meetsTarget = (value: number, target: number, strict = false) => (strict ? value > target : value >= target);
export interface Stage {
  k: number;
  id: string;
  l: string;
  d: string;
  need: (m: StageM) => Requirement[];
  staffOrBoth?: boolean;
}
export interface StageM {
  heads: number;
  rev: number;
  g3: number | null;
  startHeads?: number;
  months: number;
  assets: number;
  year: number;
  value: number;
  countries: number;
  rank: number;
  public: boolean;
  company: boolean;
}
const n0 = (v: number) => Math.round(v).toLocaleString(numLoc()),
  pc = (v: number) => `${Math.round(v * 100)}%`;
/** An enterprise leaves the smaller band at its staff limit or when BOTH financial ceilings are exceeded.
 * Ranking uses current headcount and assets and trailing turnover, not a legal SME determination. */
function sizeNeeds(m: StageM, staff: 50 | 250): Requirement[] {
  const [sales, assets] = staff === 50 ? (m.year < 2005 ? [7, 5] : [10, 10]) : m.year < 2005 ? [40, 27] : [50, 43];
  return [
    [tr("Staff"), m.heads, staff, n0],
    [tr("Annual revenue"), m.rev, sales * 1e6, fmtRev, true],
    [tr("Total assets"), m.assets, assets * 1e6, fmtRev, true],
  ];
}
export const STAGES: Stage[] = [
  { k: 0, id: "freelancer", l: "Freelancer", d: "Working for clients on your own name.", need: () => [] },
  {
    k: 1,
    id: "startup",
    l: "Startup",
    get d() {
      return tr("A registered company finding its market.");
    },
    need: (m) => [["Register a business", m.company ? 1 : 0, 1, (v) => (v ? "done" : "not yet")]],
  },
  {
    k: 2,
    id: "scaleup",
    l: "Scale-up",
    get d() {
      return tr("Revenue or employment grew more than 20% a year over three years, starting with at least 10 employees.");
    },
    need: (m) => [
      [tr("Months of growth history"), Math.max(0, m.months - 1), 36, n0],
      [tr("Employees three years ago"), m.startHeads ?? 0, 10, m.startHeads == null ? (v) => (v === 0 ? "—" : n0(v)) : n0],
      [tr("Annualized growth over three years"), m.g3 ?? 0, 0.2, pc, true],
    ],
  },
  {
    k: 3,
    id: "sme",
    l: "Mid-size company",
    get d() {
      return tr("At least 50 staff or both financial limits for small companies exceeded.");
    },
    staffOrBoth: true,
    need: (m) => sizeNeeds(m, 50),
  },
  {
    k: 4,
    id: "corp",
    l: "Corporation",
    get d() {
      return tr("At least 250 staff or both financial limits for medium-sized companies exceeded.");
    },
    staffOrBoth: true,
    need: (m) => sizeNeeds(m, 250),
  },
  {
    k: 5,
    id: "multi",
    l: "Multinational",
    d: "A corporation working across borders: 1,000+ staff or €500M revenue, in 3+ countries.",
    need: (m) => [
      ["1,000 staff or €500M revenue", Math.max(m.heads / 1000, m.rev / 5e8), 1, pc],
      ["Offices in 3 countries", m.countries, 3, n0],
    ],
  },
  {
    k: 6,
    id: "mega",
    l: "Megacorp",
    d: "One of the giants: €10B+ revenue or 10,000+ staff, in the world's top 25.",
    need: (m) => [
      ["€10B revenue or 10,000 staff", Math.max(m.rev / 1e10, m.heads / 1e4), 1, pc],
      ["World top 25", m.rank ? 25 / m.rank : 0, 1, () => (m.rank ? fmtRank(m.rank) : "–")],
    ],
  },
  {
    k: 7,
    id: "number1",
    l: "World #1",
    d: "The biggest software company in the world. Then: stay there.",
    need: (m) => [["World #1", m.rank === 1 ? 1 : 0, 1, () => (m.rank ? fmtRank(m.rank) : "–")]],
  },
];
export const BADGES = (m: StageM) =>
  [
    ["Unicorn", m.value >= 1e9, "Valued at €1B or more"],
    ["Public company", m.public, "Listed on a stock exchange"],
    ["Decacorn", m.value >= 1e10, "Valued at €10B or more"],
  ] as [string, boolean, string][];
export const badgeLabels = () => [
  tr("Unicorn"),
  tr("Public company"),
  tr("Decacorn"),
  tr("Valued at €1B or more"),
  tr("Listed on a stock exchange"),
  tr("Valued at €10B or more"),
];
export function stageMetrics(s: GameState, rows = ranking(s)): StageM {
  const me = rows.find((x) => x.me);
  return {
    heads: me?.heads ?? s.people.length,
    rev: me?.rev ?? 0,
    g3: growth3(s).best,
    startHeads: s.monthly.at(-37)?.heads,
    months: s.monthly.length,
    year: year(s),
    assets: businessAssets(s).total,
    value: me?.value ?? 0,
    countries: new Set(s.offices.map((o) => cityById(o.city)?.cc)).size,
    rank: me?.rank ?? 0,
    public: (s.cap ?? []).some((c) => c.n === "Public shareholders"),
    company: !!s.company,
  };
}
const passes = (st: Stage, m: StageM) => {
  const met = st.need(m).map(([, v, g, , strict]) => meetsTarget(v, g, strict));
  return st.staffOrBoth ? met[0] || (met[1] && met[2]) : met.every(Boolean);
};
/** The highest stage whose own test passes now (a big company with flat sales is a corporation, not a scale-up). */
export function stageOf(s: GameState, m = stageMetrics(s)): Stage {
  if (!m.company) return STAGES[0];
  let cur = STAGES[1];
  for (const st of STAGES.slice(2)) if (passes(st, m)) cur = st;
  return cur;
}
function stageCheck(s: GameState, rows: RankRow[]) {
  const w = s.world!,
    st = stageOf(s, stageMetrics(s, rows));
  if (st.k > (w.stage ?? 0)) {
    const from = w.stage ?? 0,
      m = stageMetrics(s, rows);
    w.stage = st.k;
    s.stageHistory = [
      ...(s.stageHistory ?? []),
      {
        day: s.day,
        from,
        to: st.k,
        heads: m.heads,
        rev: m.rev,
        users: s.products.reduce((a, p) => a + p.users, 0),
        mrr: s.products.reduce((a, p) => a + p.mrr, 0),
        countries: m.countries,
        value: m.value,
        rank: m.rank,
      },
    ].slice(-40);
    if (st.k >= 2)
      feed(
        s,
        "good",
        feedMsg("{{v0}}: now a {{v1}}", { v0: s.company?.name ?? feedMsg("You"), v1: st.l.toLowerCase() }),
        feedMsg("{{d}} Next: {{v1}}. See Ranking → Your path.", { d: st.d, v1: STAGES[st.k + 1]?.l ?? feedMsg("stay on top") }),
      );
  }
}
