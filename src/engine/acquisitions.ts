import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
// [M114] Buying companies. A rolling market of companies for sale near your size (and, once you're big, ranked firms
// open to offers). Price = revenue × the era's software EV/Sales × a growth factor × a control premium of ≈30%
// (Mergerstat / Damodaran: median control premiums 25–35%). The seller knows the margin, you see a range until you pay
// for due diligence (≈1% of the price, at least €5k): asymmetric information, Akerlof (1970), "The market for lemons".
// After the deal: revenue and costs are yours every month; the first year carries integration costs (−6 points of margin)
// and a slight revenue drag, because most acquisitions underdeliver (Christensen et al. 2011, HBR "The New M&A Playbook":
// 70–90% fail to meet expectations). Growth then follows Gibrat (proportionate random growth with momentum).
// Goodwill is amortised over 10 years (Spain's PGC since 2016).
import type { GameState, JobPost, Office, Person, RoleId, Team } from "./types";
import { severance } from "./labour";
import { rentM2 } from "./offices";
import { baseEntities } from "./ledger";
import { createProduct, refPrice, COLORS } from "./products";
import { genApp, makePerson } from "./hiring";
import { equipNewHire } from "./gear";
import { CATS, type CategoryId, type Model } from "./data/categories";
import { rng, uid } from "./core";
import { dateOf, feed, fmt$, year } from "./core";
import { earn, spend } from "./ledger";
import { Rng } from "./rng";
import { CITIES } from "./data/offices";
import { psMultiple, myRevenue, fmtRev } from "./ranking";
import { clamp } from "./models";
import { footprintAfterAcquisition } from "./footprintReview";
import { recordMaEvent } from "./maHistory";

export interface Deal {
  id: string;
  name: string;
  cc: string;
  city: string;
  what: string;
  rev: number;
  margin: number;
  lo: number;
  hi: number;
  g: number;
  heads: number;
  products: number;
  price: number;
  expires: number;
  dd?: boolean;
  firm?: string;
}
export interface Sub {
  id: string;
  name: string;
  cc?: string;
  what?: string;
  rev: number;
  margin: number;
  heads: number;
  products: number;
  since: number;
  paid: number;
  g: number;
  earned?: number;
  /** [#81] where it is based; staff kept as a share of what its revenue would carry (cuts lower it) */
  city?: string;
  lean?: number;
}

const NICHE = [
  "booking software for clinics",
  "accounting for small shops",
  "a school management system",
  "logistics tracking",
  "a hotel channel manager",
  "online forms and surveys",
  "payroll for small firms",
  "a property-listing site",
  "event ticketing",
  "a photo-sharing app",
  "a recipe site with a big audience",
  "a translation agency platform",
  "fleet management",
  "e-learning courses",
  "a CRM for estate agents",
  "point-of-sale software",
  "IT consulting for banks",
  "web agency work for retailers",
  "a job board",
  "a casual games studio",
  "warehouse software",
  "a legal-documents service",
  "a dating app",
  "a fitness tracking app",
  "a newsletter platform",
  "security audits",
  "a parking app",
  "a farm-management tool",
];
const A = [
  "Bri",
  "Cal",
  "Dun",
  "Ela",
  "Fro",
  "Gri",
  "Hol",
  "Ith",
  "Jas",
  "Kel",
  "Lor",
  "Mon",
  "Nim",
  "Oak",
  "Pim",
  "Quo",
  "Ros",
  "Sta",
  "Tur",
  "Uni",
  "Vol",
  "Wyn",
  "Yar",
  "Zan",
];
const B = ["ware", "tek", "ly", "io", "byte", "soft", "stack", "loop", "dock", "grid", "path", "base"];
const CC = ["ES", "ES", "ES", "PT", "FR", "DE", "IT", "GB", "NL", "PL", "SE", "IE", "US", "US", "EE", "CZ", "RO", "AR", "MX", "BR"];
const drng = (s: GameState) => {
  const w = s.world!;
  w.drng ??= new Rng(((s.rng?.[1] ?? 7) ^ 0x51ed27) >>> 0).s as [number, number, number, number];
  return new Rng(w.drng);
};

/** Enterprise value: revenue × EV/Sales of the era × growth factor; profitable firms are worth more. */
export function worth(s: GameState, rev: number, g: number, margin: number) {
  const d = dateOf(s),
    m = psMultiple(d.getFullYear() + d.getMonth() / 12);
  return rev * m * clamp(1 + 2.5 * g, 0.5, 3) * clamp(0.6 + 2 * margin, 0.3, 1.4);
}
export const PREMIUM = 0.3;
export const ddCost = (d: Deal) => Math.max(5000, Math.round((d.price * 0.01) / 100) * 100);

/** Monthly: deals expire, new ones arrive (3–6 open), scaled to your size; big ranked firms once you're large. */
export function dealsMonth(s: GameState) {
  if (!s.company || !s.world) return;
  const w = s.world,
    r = drng(s);
  w.deals = (w.deals ?? []).filter((d) => d.expires > s.day);
  const me = Math.max(80_000, myRevenue(s).ttm);
  while (w.deals.length < 4 + (r.chance(0.5) ? 1 : 0)) {
    const rev = Math.round((me * Math.exp(r.gauss(Math.log(0.4), 0.9))) / 1000) * 1000,
      cc = r.pick(CC),
      cs = CITIES.filter((c) => c.cc === cc);
    const margin = clamp(r.gauss(0.08, 0.14), -0.35, 0.4),
      g = clamp(r.gauss(0.1, 0.18), -0.3, 0.8),
      spread = 0.08 + r.next() * 0.1;
    const lo = margin - spread * (0.3 + r.next()),
      hi = margin + spread * (0.3 + r.next()); // the true margin is somewhere in the range, not always the middle
    const shown = (lo + hi) / 2; // sellers price on what they show
    w.deals.push({
      id: `d${s.day}-${w.deals.length}-${Math.floor(r.next() * 1e6)}`,
      name: `${r.pick(A)}${r.pick(B)}`,
      cc,
      city: cs.length ? r.pick(cs).l : "",
      what: r.pick(NICHE),
      rev,
      margin,
      lo,
      hi,
      g,
      heads: Math.max(2, Math.round(rev / (60000 * Math.pow(1.025, year(s) - 1998)))),
      products: 1 + Math.floor(r.next() * 3),
      price: Math.round((worth(s, rev, g, shown) * (1 + PREMIUM)) / 1000) * 1000,
      expires: s.day + 45 + Math.floor(r.next() * 60),
    });
  }
  // a large ranked firm open to offers, when you could almost afford one
  const firms = w.firms.filter((f) => f.gone == null).sort((a, b) => a.rev - b.rev);
  const small = firms[0];
  if (small && s.cash > worth(s, small.rev, 0.1, 0.1) * 0.5 && !w.deals.some((d) => d.firm) && r.chance(0.3)) {
    const g = 0.1,
      margin = clamp(r.gauss(0.12, 0.08), -0.1, 0.3);
    w.deals.push({
      id: `d${s.day}-f${small.id}`,
      name: small.name,
      cc: small.cc,
      city: small.city,
      what: tr("a large software firm (ranked)"),
      rev: small.rev,
      margin,
      lo: margin - 0.05,
      hi: margin + 0.05,
      g,
      heads: Math.round(small.rev / 150000),
      products: 4 + Math.floor(r.next() * 6),
      price: Math.round((worth(s, small.rev, g, margin) * (1 + PREMIUM)) / 1e5) * 1e5,
      expires: s.day + 60,
      firm: small.id,
    });
  }
}
export function dueDiligence(s: GameState, id: string): string {
  const d = s.world?.deals?.find((x) => x.id === id);
  if (!d) return tr("That deal is gone.");
  if (d.dd) return "";
  const c = ddCost(d);
  if (s.cash < c) return tr("Due diligence costs {{v0}}. You have {{v1}}.", { v0: fmt$(c), v1: fmt$(s.cash) });
  spend(s, "Professional services|Due diligence", c, d.name);
  d.dd = true;
  d.lo = d.hi = d.margin;
  return "";
}
export function buyCompany(s: GameState, id: string, merge = false): string {
  const w = s.world,
    d = w?.deals?.find((x) => x.id === id);
  if (!w || !d) return tr("That deal is gone.");
  if (!s.company) return tr("Register a business first.");
  if (s.cash < d.price) return tr("It costs {{v0}}. Your business has {{v1}}.", { v0: fmt$(d.price), v1: fmt$(s.cash) });
  spend(s, "Acquisitions|" + d.name, d.price, d.what, true);
  const a = s.assets[s.assets.length - 1];
  if (a) a.life = 3650; // goodwill: 10 years
  (s.subs ??= []).push({
    id: `sub${s.day}${d.id.slice(-4)}`,
    name: d.name,
    cc: d.cc,
    what: d.what,
    rev: d.rev,
    margin: d.margin,
    heads: d.heads,
    products: d.products,
    since: s.day,
    paid: d.price,
    g: d.g,
    earned: 0,
    city: d.city,
  });
  w.deals = w.deals!.filter((x) => x !== d);
  if (d.firm) {
    const f = w.firms.find((x) => x.id === d.firm);
    if (f) {
      f.gone = s.day;
      f.fate = `bought by ${s.company.name}`;
    }
  }
  if (merge && d.heads <= MERGE_MAX) {
    const sub = s.subs!.at(-1)!;
    feed(s, "good", feedMsg("You bought {{name}}", { name: d.name }), feedMsg("{{v0}} for {{what}}.", { v0: fmt$(d.price), what: d.what }));
    return mergeSub(s, sub.id);
  }
  feed(
    s,
    "good",
    feedMsg("You bought {{name}}", { name: d.name }),
    feedMsg(
      "{{v0}} for {{what}}: {{v2}} a year in revenue. Products: {{products}}. People: {{heads}}. {{v6}} The first year carries integration costs.",
      {
        v0: fmt$(d.price),
        what: d.what,
        v2: fmtRev(d.rev),
        heads: d.heads,
        products: d.products,
        v6: d.dd
          ? feedMsg("Margin {{v0}}% (checked).", { v0: Math.round(d.margin * 100) })
          : feedMsg("You'll find out the real margin in the first months."),
      },
    ),
  );
  const sub = s.subs!.at(-1)!;
  recordMaEvent(s, {
    kind: "bought",
    targetId: sub.id,
    targetName: d.name,
    targetCc: d.cc,
    targetCity: d.city,
    what: d.what,
    price: d.price,
    rev: d.rev,
    heads: d.heads,
    products: d.products,
    subId: sub.id,
    status: "subsidiary",
  });
  return "";
}
export function sellSub(s: GameState, id: string): string {
  const x = (s.subs ?? []).find((v) => v.id === id);
  if (!x) return "";
  const v = Math.round((worth(s, x.rev, x.g, x.margin) * 0.9) / 1000) * 1000; // a buyer's discount, no control premium for you
  earn(s, "Asset sales|" + x.name, v, "sold a subsidiary");
  s.subs = s.subs!.filter((y) => y !== x);
  feed(s, "", feedMsg("You sold {{name}}", { name: x.name }), feedMsg("{{v0}} (you paid {{v1}}).", { v0: fmt$(v), v1: fmt$(x.paid) }));
  return "";
}
export const subValue = (s: GameState, x: Sub) => worth(s, x.rev, x.g, x.margin);
/** Monthly: each subsidiary's revenue and costs land in your books; it grows by Gibrat with momentum. */
export function subsMonth(s: GameState) {
  if (!s.subs?.length || !s.world) return;
  const r = drng(s);
  for (const x of s.subs) {
    const young = s.day - x.since < 365,
      m = x.margin - (young ? 0.06 : 0);
    const rev = x.rev / 12,
      cost = rev * (1 - m);
    earn(s, "Subsidiaries|" + x.name, Math.round(rev), x.what ?? "");
    spend(s, "Subsidiary costs|" + x.name, Math.round(cost), young ? "includes integration" : "");
    x.earned = (x.earned ?? 0) + rev - cost;
    x.g = clamp(0.92 * x.g + 0.08 * 0.08 + r.gauss(0, 0.03), -0.5, 1);
    x.rev = Math.max(1000, x.rev * Math.exp((x.g - (young ? 0.03 : 0)) / 12 + r.gauss(0, 0.03)));
    x.heads = Math.max(1, Math.round((x.rev / (60000 * Math.pow(1.025, year(s) - 1998))) * (x.lean ?? 1)));
    x.margin = clamp(x.margin + r.gauss(0, 0.005), -0.5, 0.5);
  }
}

// ── [#81] Cutting a subsidiary's staff ────────────────────────────────────────────────────────────────────────────
// Staff are about 70% of a software firm's costs (personnel share of opex in SaaS benchmarks, e.g. KeyBanc Capital
// Markets SaaS Survey). Output follows a Cobb-Douglas production function with a labour elasticity of 0.75 (Cobb &
// Douglas 1928, "A Theory of Production"): revenue × (kept share)^0.75. Costs: the staff part falls with the people,
// the rest with revenue. Severance is the law where they work, for someone at the firm's average pay with its average
// tenure (taken as 3 years); a transfer of undertaking keeps their tenure (EU Directive 2001/23/EC; Spain ET art. 44).
export const STAFF_SHARE = 0.7;
export const LABOUR_ELASTICITY = 0.75;
const avgPay = (x: Sub) => (x.rev * (1 - x.margin) * STAFF_SHARE) / Math.max(1, x.heads) / 12;
/** what letting n of a subsidiary's people go costs and does */
export function trimPlan(s: GameState, x: Sub, n: number) {
  n = Math.max(0, Math.min(x.heads - 1, Math.round(n)));
  const k = (x.heads - n) / x.heads,
    one = severance(
      s,
      { salary: avgPay(x), hired: s.day - 3 * 365, cc: x.cc ?? "ES", eng: "eor", founder: false, mode: "remote" } as unknown as Person,
      false,
    ).amt,
    rev = x.rev * Math.pow(k, LABOUR_ELASTICITY),
    cost = x.rev * (1 - x.margin) * (STAFF_SHARE * k + (1 - STAFF_SHARE) * (rev / Math.max(1, x.rev)));
  return { n, cost: Math.round(one * n), rev, margin: clamp(1 - cost / Math.max(1, rev), -0.5, 0.6), k };
}
export function trimSub(s: GameState, id: string, n: number): string {
  const x = (s.subs ?? []).find((v) => v.id === id);
  if (!x) return "";
  const p = trimPlan(s, x, n);
  if (!p.n) return tr("Keep at least one person.");
  if (s.cash < p.cost) return tr("Severance would cost {{v0}}. Your business has {{v1}}.", { v0: fmt$(p.cost), v1: fmt$(s.cash) });
  spend(s, "Salaries|Severance", p.cost, `Severance at ${x.name}`);
  x.heads -= p.n;
  x.rev = p.rev;
  x.margin = p.margin;
  x.lean = (x.lean ?? 1) * p.k;
  feed(
    s,
    "bad",
    feedMsg("{{name}} cut its staff by {{n}}", { name: x.name, n: p.n }),
    feedMsg("Severance {{v0}}. Revenue now {{v1}} a year, margin {{v2}}%.", {
      v0: fmt$(p.cost),
      v1: fmtRev(p.rev),
      v2: Math.round(p.margin * 100),
    }),
  );
  return "";
}

// ── [M118] Merging an acquired company in: its products become yours, its people join you ─────────────────────────
// Post-acquisition reality: acquired staff leave at roughly twice the normal rate in the first years (Ranft & Lord 2000;
// Kapoor & Lim 2007, AMJ: acquired inventors' turnover and productivity) and the first months are rough (uncertainty,
// new processes), so merged people start at lower morale. Large firms are run as subsidiaries: merging hundreds of
// people at once is beyond a small company.
export const MERGE_MAX = 60;
const CAT_OF: [RegExp, CategoryId][] = [
  [/game/, "game"],
  [/app\b|parking|fitness|dating|photo/, "mobile"],
  [/site|recipe|newsletter|job board|listing/, "website"],
  [/point-of-sale|shop|ticketing/, "shop"],
  [/API|translation/, "api"],
];
const catOf = (what: string, i: number): CategoryId => {
  if (/large software firm/.test(what)) return (["saas", "desktop", "api", "mobile", "website"] as CategoryId[])[i % 5];
  return CAT_OF.find(([re]) => re.test(what))?.[1] ?? "saas";
};
const modelOf = (c: CategoryId): Model =>
  CATS[c].b2b ? "sub" : c === "website" || c === "community" ? "ads" : c === "game" || c === "desktop" ? "once" : "freemium";
/** Staff mix of a typical software company (≈ half engineering). */
const MIX: [RoleId, number][] = [
  ["backend", 0.2],
  ["frontend", 0.14],
  ["fullstack", 0.12],
  ["mobile", 0.05],
  ["qa", 0.07],
  ["ops", 0.06],
  ["designer", 0.06],
  ["support", 0.12],
  ["sales", 0.08],
  ["marketer", 0.06],
  ["accountant", 0.04],
];
export function mergeSub(s: GameState, id: string): string {
  const x = (s.subs ?? []).find((v) => v.id === id);
  if (!x) return "";
  if (x.heads > MERGE_MAX)
    return tr("{{name}} has {{heads}} people: too many to fold in at once (up to {{MERGE_MAX}}). Keep it as a subsidiary.", {
      name: x.name,
      heads: x.heads,
      MERGE_MAX,
    });
  const n = Math.max(1, x.products),
    stack = s.products[0]?.stack ?? { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };
  const prodRev = (x.rev / 12) * 0.85; // most of a software firm's revenue is its products; the rest was services that end with the deal
  const made: string[] = [];
  for (let i = 0; i < n; i++) {
    const cat = catOf(x.what ?? "", i),
      model = modelOf(cat);
    const p = createProduct(s, {
      name: n === 1 ? x.name : `${x.name} ${["One", "Pro", "Go", "Cloud", "Studio", "Plus"][i % 6]}`,
      cat,
      model,
      stack: {
        ...stack,
        client: cat === "mobile" ? (s.products.find((q) => q.cat === "mobile")?.stack.client ?? stack.client) : stack.client,
      } as never,
      features: CATS[cat].features.slice(0, 3),
    });
    for (const [k, f] of p.features.entries()) f.status = k < Math.ceil(p.features.length * 0.6) ? "done" : "todo";
    p.tasks = null;
    p.stage = "live";
    p.launchDay = s.day - 365 * 2;
    p.ver = [2, 0, 0];
    p.price = refPrice(p);
    const share = prodRev / n;
    const perUser = model === "once" ? (p.price * p.conv) / 24 : p.price * p.conv;
    p.users = Math.max(200, Math.round(share / Math.max(0.01, perUser)));
    p.paying = p.users * p.conv;
    p.mrr = model === "once" ? 0 : Math.round(p.paying * p.price);
    p.rating = 3.4 + (x.margin > 0.1 ? 0.3 : 0);
    p.ratingNow = p.rating;
    p.votes = 200;
    p.rsum = p.rating * 200;
    p.bugs = Math.round(5 + p.users / 2000);
    p.latent = Math.round(p.bugs * 1.5);
    p.debt = 4;
    p.acquired = s.day;
    made.push(p.id);
  }
  // the people: a typical mix, at their market pay, with the uncertainty of being acquired
  const team: Team = {
    id: uid(s, "tm"),
    name: x.name,
    color: COLORS[s.teams.length % COLORS.length],
    members: [],
    alloc: made.map((pid) => ({ target: { kind: "product", id: pid }, share: 1 / made.length })),
  } as Team;
  const people: Person[] = [];
  // [#81] its office becomes yours: leased, with the rest of the lease to run (commercial leases of about 5 years);
  // about 10 m² per desk (British Council for Offices, occupier density study 2018: ≈ 9.6 m² per workstation)
  const rT = rng(s),
    city = (CITIES.some((c) => c.id === x.city) ? x.city : undefined) ?? CITIES.find((c) => c.cc === x.cc)?.id,
    o: Office | undefined = city
      ? {
          id: uid(s, "of"),
          city,
          kind: "office",
          name: x.name, // its own name, as on the door
          m2: x.heads * 10,
          desks: x.heads,
          cond: 60,
          own: false,
          rent: Math.round((rentM2(s, city) * x.heads * 10) / 10) * 10,
          value: 0,
          deposit: 0,
          since: s.day,
          loan: null,
          leaseTo: s.day + Math.round(rT.range(1, 4) * 365),
        }
      : undefined;
  if (o) {
    s.offices.push(o);
    if (!s.hq) s.hq = o.id;
    // the company you bought is a local entity: no set-up to pay
    const cc = CITIES.find((c) => c.id === city)!.cc;
    // [#149] not hasEntity(): it counts the very subsidiary being merged, which is about to go
    if (s.company) {
      s.entities ??= baseEntities(s).map((e) => ({ ...e }));
      if (!s.entities.some((e) => e.cc === cc)) s.entities.push({ cc, kind: "sub", opened: s.day, ready: s.day });
    }
  }
  for (let i = 0; i < x.heads; i++) {
    let u = (i + 0.5) / x.heads,
      role: RoleId = "fullstack";
    for (const [r, w] of MIX) {
      if (u < w) {
        role = r;
        break;
      }
      u -= w;
    }
    const lvl = i === 0 ? 4 : 1 + (i % 4);
    const j = {
      id: "merge",
      role,
      lvl,
      sal: 0,
      remote: "remote",
      lang: "",
      chan: "board",
      team: team.id,
      posted: s.day,
      apps: [],
      from: x.cc,
    } as unknown as JobPost;
    const a = genApp(s, j),
      p = makePerson(s, a, role, a.ask);
    p.mode = o ? "onsite" : "remote";
    p.office = o?.id;
    p.morale = 62;
    p.acquired = s.day;
    // [#81] a transfer of undertaking keeps their tenure (EU Directive 2001/23/EC; ET art. 44): no new probation
    p.hired = s.day - Math.round(rT.range(0.5, 6) * 365);
    p.internUntil = undefined;
    if (i === 0) {
      p.track = "mgr";
      p.level = Math.max(p.level, 4);
    }
    s.people.push(p);
    team.members.push(p.id);
    equipNewHire(s, p);
    people.push(p);
  }
  s.teams.push(team);
  s.subs = s.subs!.filter((v) => v !== x);
  feed(
    s,
    "good",
    feedMsg("{{name}} is now part of {{v1}}", { name: x.name, v1: s.company?.name ?? feedMsg("the company") }),
    feedMsg(
      "Products joining: {{length}}. People joining: {{v2}}, in a new team called {{name}}, with their office. Review who stays on the Acquisitions screen: they keep their years of service, so letting someone go costs severance. Expect a rough first year: acquired staff leave about twice as often, and morale starts low.",
      { length: made.length, v2: people.length, name: x.name },
    ),
  );
  recordMaEvent(s, {
    kind: "merged",
    targetId: x.id,
    targetName: x.name,
    targetCc: x.cc,
    targetCity: x.city,
    what: x.what,
    price: x.paid,
    rev: x.rev,
    heads: x.heads,
    products: x.products,
    subId: x.id,
    officeId: o?.id,
    status: "merged",
  });
  if (o) footprintAfterAcquisition(s, o.id, x.name);
  return "";
}
