import { ownPct, daysBetween } from "./core";
import { feedMsg } from "../i18n/messages";
import { numLoc } from "./core";
import { tr, kept } from "../i18n/core";
// [M134] Stock markets: four exchanges and their indices, your listed shares after the IPO, quarterly results,
// and investing your own savings in index funds.
//  - Index paths: each index passes through its real year-end close (approximate, from the exchanges' published
//    histories). Between two closes the daily path is a Brownian bridge sampled step by step (Glasserman,
//    Monte Carlo Methods in Financial Engineering, 2004, §3.1), with that era's volatility. After the last known
//    year it drifts at the long-run equity return, ≈7% a year (Dimson, Marsh & Staunton, Triumph of the Optimists, 2002).
//    The noise is hashed from the game seed, exchange and day, so it never disturbs the game's random stream.
//  - Your share price: log price mean-reverts to fundamental value (an Ornstein–Uhlenbeck process; Uhlenbeck &
//    Ornstein 1930) with a half-life of about four months, moves with its exchange (market model / CAPM beta,
//    Sharpe 1964) and has its own daily noise. Fundamental value = ARR × that year's software revenue multiple.
//  - Quarterly results ≈25 days after each quarter: analysts expect last quarter's revenue grown at its recent
//    rate; the surprise moves the price by an earnings response coefficient of 1.5 (Ball & Brown 1968; Kothari 2001
//    puts ERCs at 1–3), at most ±25% in a day.
//  - Selling your own shares waits for the 180-day lock-up (standard in IPO underwriting agreements) and pays tax
//    on the gain; buybacks and new share issues change everyone's stake in proportion.
import type { GameState } from "./types";
import { dateOf, feed, fmt$, year } from "./core";
import { financing, mrr, preTax } from "./ledger";
import { multiple } from "./funding";
import { boardAtListing } from "./board";
import { clamp } from "./models";
import { personal } from "./life";

export type ExId = "nasdaq" | "ibex" | "dax" | "ftse" | "cac";
export interface Exchange {
  id: ExId;
  name: string;
  index: string;
  city: string;
  cc: string;
  ccy: string;
  from: number;
  note: string;
  close: Record<number, number>;
}
export const EXCHANGES: Exchange[] = [
  {
    id: "nasdaq",
    name: "NASDAQ",
    index: "NASDAQ Composite",
    city: "New York",
    cc: "US",
    ccy: "$",
    from: 1971,
    note: kept("Where tech companies list: Microsoft, Apple, Amazon, Google…"),
    close: {
      1995: 1052,
      1996: 1291,
      1997: 1570,
      1998: 2193,
      1999: 4069,
      2000: 2471,
      2001: 1950,
      2002: 1336,
      2003: 2003,
      2004: 2175,
      2005: 2205,
      2006: 2415,
      2007: 2652,
      2008: 1577,
      2009: 2269,
      2010: 2653,
      2011: 2605,
      2012: 3020,
      2013: 4177,
      2014: 4736,
      2015: 5007,
      2016: 5383,
      2017: 6903,
      2018: 6635,
      2019: 8973,
      2020: 12888,
      2021: 15645,
      2022: 10466,
      2023: 15011,
      2024: 19311,
    },
  },
  {
    id: "ibex",
    name: "Bolsa de Madrid",
    index: "IBEX 35",
    city: "Madrid",
    cc: "ES",
    ccy: "€",
    from: 1992,
    note: kept("Spain's main market. Tech firms listed on its Nuevo Mercado in 2000–2007."),
    close: {
      1995: 3631,
      1996: 4558,
      1997: 7255,
      1998: 9837,
      1999: 11641,
      2000: 9110,
      2001: 8398,
      2002: 6037,
      2003: 7737,
      2004: 9081,
      2005: 10734,
      2006: 14147,
      2007: 15182,
      2008: 9196,
      2009: 11940,
      2010: 9859,
      2011: 8566,
      2012: 8168,
      2013: 9917,
      2014: 10280,
      2015: 9544,
      2016: 9352,
      2017: 10044,
      2018: 8540,
      2019: 9549,
      2020: 8074,
      2021: 8714,
      2022: 8229,
      2023: 10102,
      2024: 11595,
    },
  },
  {
    id: "dax",
    name: "Frankfurt Stock Exchange",
    index: "DAX",
    city: "Frankfurt",
    cc: "DE",
    ccy: "€",
    from: 1988,
    note: kept("Germany's market; its Neuer Markt was Europe's tech board in 1997–2003."),
    close: {
      1995: 2254,
      1996: 2889,
      1997: 4250,
      1998: 5002,
      1999: 6958,
      2000: 6434,
      2001: 5160,
      2002: 2893,
      2003: 3965,
      2004: 4256,
      2005: 5408,
      2006: 6597,
      2007: 8067,
      2008: 4810,
      2009: 5957,
      2010: 6914,
      2011: 5898,
      2012: 7612,
      2013: 9552,
      2014: 9806,
      2015: 10743,
      2016: 11481,
      2017: 12918,
      2018: 10559,
      2019: 13249,
      2020: 13719,
      2021: 15885,
      2022: 13924,
      2023: 16752,
      2024: 19909,
    },
  },
  {
    id: "ftse",
    name: "London Stock Exchange",
    index: "FTSE 100",
    city: "London",
    cc: "GB",
    ccy: "£",
    from: 1984,
    note: kept("Europe's biggest exchange by value for most of these years."),
    close: {
      1995: 3689,
      1996: 4119,
      1997: 5136,
      1998: 5883,
      1999: 6930,
      2000: 6223,
      2001: 5217,
      2002: 3940,
      2003: 4477,
      2004: 4814,
      2005: 5619,
      2006: 6221,
      2007: 6457,
      2008: 4434,
      2009: 5413,
      2010: 5900,
      2011: 5572,
      2012: 5898,
      2013: 6749,
      2014: 6566,
      2015: 6242,
      2016: 7143,
      2017: 7688,
      2018: 6728,
      2019: 7542,
      2020: 6461,
      2021: 7385,
      2022: 7452,
      2023: 7733,
      2024: 8173,
    },
  },
  {
    id: "cac",
    name: "Euronext Paris",
    index: "CAC 40",
    city: "Paris",
    cc: "FR",
    ccy: "€",
    from: 1987,
    note: kept(
      "The Paris Bourse until 2000, when it merged with Amsterdam and Brussels into Euronext; Lisbon, Dublin, Oslo and Milan joined later.",
    ),
    close: {
      1995: 1872,
      1996: 2316,
      1997: 2999,
      1998: 3943,
      1999: 5958,
      2000: 5926,
      2001: 4625,
      2002: 3064,
      2003: 3558,
      2004: 3821,
      2005: 4715,
      2006: 5542,
      2007: 5614,
      2008: 3218,
      2009: 3936,
      2010: 3805,
      2011: 3160,
      2012: 3641,
      2013: 4296,
      2014: 4273,
      2015: 4637,
      2016: 4862,
      2017: 5313,
      2018: 4731,
      2019: 5978,
      2020: 5551,
      2021: 7153,
      2022: 6474,
      2023: 7543,
      2024: 7381,
    },
  },
];
export const exById = (id: string) => EXCHANGES.find((e) => e.id === id) ?? EXCHANGES[0];
const LAST_KNOWN = 2024,
  LONG_RUN = 0.07;
/** Yearly volatility by era (VIX / VSTOXX averages): calm ≈18%, the dot-com bust and 2008 ≈40%. */
const VOL: Record<number, number> = {
  1998: 0.25,
  1999: 0.3,
  2000: 0.45,
  2001: 0.4,
  2002: 0.4,
  2008: 0.45,
  2009: 0.35,
  2011: 0.28,
  2020: 0.35,
  2022: 0.3,
};
const vol = (y: number, id: ExId) => (VOL[y] ?? 0.18) * (id === "nasdaq" ? 1.25 : 1);
/** Where the index is aimed for the end of year y: the real close, or the long-run drift after the last known year. */
export function closeAt(e: Exchange, y: number): number {
  if (e.close[y]) return e.close[y];
  if (y < 1995) return e.close[1995];
  return e.close[LAST_KNOWN] * Math.exp(LONG_RUN * (y - LAST_KNOWN));
}
/** Deterministic standard normal from (seed, key, day): FNV-1a hash → two uniforms → Box–Muller. */
function hnorm(seed: number, key: string, day: number) {
  let h = 2166136261 ^ seed;
  for (const c of key + ":" + day) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  const u1 = (((h >>> 0) % 1e6) + 0.5) / 1e6;
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  const u2 = (((h >>> 0) % 1e6) + 0.5) / 1e6;
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}
const yearEndDay = (s: GameState, y: number) => daysBetween(new Date(s.start), new Date(y, 11, 31));

export interface StockState {
  ex: ExId;
  ticker: string;
  shares: number;
  price: number;
  ipoDay: number;
  ipoPrice: number;
  lockUntil: number;
  /** weekly closing prices */ hist: [number, number][];
  div: number;
  nextEarn: number;
  lastQ?: { day: number; rev: number; cons: number; move: number; profit: number };
  prevQRev?: number;
  /** [#152] new shares issued: [day, count], for the 12-month limit */ issued?: [number, number][];
}
export interface MarketState {
  lvl: Record<ExId, number>;
  hist: Record<ExId, [number, number][]>;
  day: number;
}

/** Set up the market on a new game or an old save. */
export function ensureMarket(s: GameState): MarketState {
  const y = year(s),
    d = dateOf(s),
    t = (d.getMonth() * 30.4 + d.getDate()) / 365;
  const lvl = s.mkt?.lvl ?? ({} as Record<ExId, number>),
    hist = s.mkt?.hist ?? ({} as Record<ExId, [number, number][]>);
  // [#91] an older save lacks the newer indices: start each at its level for today's date
  if (s.mkt && EXCHANGES.every((e) => lvl[e.id])) return s.mkt;
  for (const e of EXCHANGES) {
    if (lvl[e.id]) continue;
    const a = closeAt(e, y - 1),
      b = closeAt(e, y);
    lvl[e.id] = Math.exp(Math.log(a) + t * (Math.log(b) - Math.log(a)));
    hist[e.id] = [[s.day, Math.round(lvl[e.id])]];
  }
  return (s.mkt ??= { lvl, hist, day: s.day });
}
/** One trading day: every index takes a bridge step toward its year-end close; your shares follow. */
export function marketDay(s: GameState) {
  const m = ensureMarket(s);
  if (m.day >= s.day) return;
  m.day = s.day;
  const d = dateOf(s),
    wk = d.getDay();
  if (wk === 0 || wk === 6) return; // markets are shut at weekends
  const y = year(s),
    T = Math.max(1, yearEndDay(s, y) - s.day);
  const ret: Partial<Record<ExId, number>> = {};
  for (const e of EXCHANGES) {
    const x = Math.log(m.lvl[e.id]),
      target = Math.log(closeAt(e, y)),
      dt = 1 / 252,
      sig = vol(y, e.id),
      n = Math.max(1, T * (252 / 365));
    // Brownian bridge step over n trading days left: drift (target − x)/n, variance σ²·dt·(n − 1)/n
    const nx = n <= 1 ? target : x + (target - x) / n + sig * Math.sqrt((dt * (n - 1)) / n) * hnorm(s.seed, e.id, s.day);
    ret[e.id] = nx - x;
    m.lvl[e.id] = Math.exp(nx);
    if (wk === 5) {
      m.hist[e.id].push([s.day, Math.round(m.lvl[e.id])]);
      if (m.hist[e.id].length > 1600) m.hist[e.id].shift();
    }
  }
  stockDay(s, ret[s.stock?.ex ?? "nasdaq"] ?? 0);
}
/** [#152] What it costs to keep losing money: the last 12 months' loss, assumed to go on through a five-year explicit
 * forecast period, discounted at 10% a year (an annuity: L × (1 − 1.1⁻⁵) ÷ 0.1 ≈ 3.79 L). Nothing when profitable. */
export const LOSS_YEARS = 5,
  LOSS_RATE = 0.1;
export function lossDrag(s: GameState) {
  const yr = s.monthly.slice(-12).reduce((a, x) => a + preTax(x), 0);
  return yr < 0 ? (-yr * (1 - (1 + LOSS_RATE) ** -LOSS_YEARS)) / LOSS_RATE : 0;
}
/** What the market should pay per share: enterprise value (ARR × the year's software revenue multiple, minus the
 * present value of the losses still to come) plus net cash (cash − loans), the standard bridge from enterprise value to
 * equity value (Damodaran, Investment Valuation, ch. 2 and 12: discounted cash flow over an explicit forecast period). */
export const fundamental = (s: GameState) =>
  s.stock
    ? Math.max(0.01, (mrr(s) * 12 * multiple(s) - lossDrag(s) + s.cash - s.loans.reduce((a, l) => a + l.bal, 0)) / s.stock.shares)
    : 0;
const BETA = 1.3,
  KAPPA = 2,
  IDIO = 0.35,
  ERC = 1.5;
function stockDay(s: GameState, mret: number) {
  const k = s.stock;
  if (!k) return;
  const dt = 1 / 252,
    x = Math.log(k.price),
    f = Math.log(fundamental(s));
  let nx = x + KAPPA * (f - x) * dt + BETA * mret + IDIO * Math.sqrt(dt) * hnorm(s.seed, "own", s.day);
  if (s.day >= k.nextEarn) nx += earnings(s);
  k.price = Math.max(0.01, Math.exp(nx));
  if (dateOf(s).getDay() === 5) {
    k.hist.push([s.day, +k.price.toFixed(2)]);
    if (k.hist.length > 1600) k.hist.shift();
  }
}
/** Revenue of the last full quarter (three closed months). */
const qRev = (s: GameState) => s.monthly.slice(-3).reduce((a, x) => a + (x.rev ?? 0), 0);
const qProfit = (s: GameState) => s.monthly.slice(-3).reduce((a, x) => a + preTax(x), 0);
/** Results day: revenue against what analysts expected, and the dividend if you pay one. Returns the price jump (log). */
function earnings(s: GameState): number {
  const k = s.stock!;
  k.nextEarn = nextEarnDay(s, s.day + 30);
  const rev = qRev(s),
    prev = k.prevQRev ?? rev,
    prev2 = k.lastQ ? k.lastQ.rev : prev;
  const g = prev2 > 0 ? clamp(prev / prev2 - 1, -0.3, 0.5) : 0;
  const cons = Math.max(1, prev * (1 + g)),
    surprise = (rev - cons) / Math.max(cons, 1000); // under €1k a quarter nobody is surprised
  const jump = clamp(ERC * surprise, -0.29, 0.22); // ln(0.75) … ln(1.25)
  const profit = qProfit(s);
  k.lastQ = { day: s.day, rev, cons, move: Math.exp(jump) - 1, profit };
  k.prevQRev = rev;
  feed(
    s,
    jump >= 0 ? "good" : "bad",
    feedMsg("Results: revenue {{v0}} expectations", { v0: surprise >= 0 ? "beat" : "missed" }),
    feedMsg("{{v0}} for the quarter against {{v1}} expected ({{v2}}{{v3}}%). The shares {{v4}} {{v5}}% on the day.", {
      v0: fmt$(rev),
      v1: fmt$(Math.round(cons)),
      v2: surprise >= 0 ? "+" : "",
      v3: Math.round(surprise * 100),
      v4: jump >= 0 ? "rose" : "fell",
      v5: Math.abs(Math.round((Math.exp(jump) - 1) * 100)),
    }),
  );
  if (k.div > 0 && profit > 0) {
    const pay = Math.round(profit * k.div);
    if (pay > 0 && s.cash > pay) {
      financing(s, "Financing|Dividends", -pay, `Dividend: ${Math.round(k.div * 100)}% of the quarter's profit`);
      const mine = (pay * (s.cap?.[0]?.pct ?? 0)) / 100,
        net = Math.round(mine * (1 - DIV_TAX));
      if (net > 0) personal(s, net, `Dividend from ${s.company?.name ?? "your company"} (after ${Math.round(DIV_TAX * 100)}% tax)`);
    }
  }
  return jump;
}
/** Results come out on about the 25th of the month after a quarter ends (Jan, Apr, Jul, Oct). */
export function nextEarnDay(s: GameState, from: number) {
  const t0 = +new Date(s.start),
    d = new Date(t0 + from * 864e5);
  for (let m = d.getMonth(), y = d.getFullYear(), i = 0; i < 6; i++, m++) {
    const q = new Date(y, m, 25);
    if (q.getMonth() % 3 === 0) {
      const day = daysBetween(new Date(t0), q);
      if (day > from) return day;
    }
  }
  return from + 91;
}
/** Tax on what you take out: Spain's savings income rate, ≈21% (IRPF base del ahorro, 19–23% over these years). */
export const DIV_TAX = 0.21,
  GAIN_TAX = 0.21;
export const LOCKUP = 180;
/** [#91] Euronext's members, and the year each joined: Paris, Amsterdam and Brussels merged in September 2000; Lisbon
 * 2002, Dublin 2018, Oslo 2019, Milan 2021 (Euronext, "History"). */
const EURONEXT: Record<string, number> = { FR: 0, NL: 2000, BE: 2000, PT: 2002, IE: 2018, NO: 2019, IT: 2021 };
/** Where a company lists by default: its home market (Euronext for its members, from the year they joined), or NASDAQ. */
export const homeExchange = (cc: string, y = 9999): ExId =>
  cc === "ES" ? "ibex" : cc === "DE" ? "dax" : cc === "GB" ? "ftse" : (EURONEXT[cc] ?? 9999) <= y ? "cac" : "nasdaq";
export const tickerOf = (name: string) =>
  name
    .replace(/[^A-Za-z]/g, "")
    .toUpperCase()
    .slice(0, 4)
    .padEnd(3, "X");
/** The IPO: shares start at the round's post-money value ÷ 100M shares. */
export function listCompany(s: GameState, post: number, cc: string) {
  ensureMarket(s);
  const ex = s.ipoEx ?? homeExchange(cc, year(s)),
    shares = 100_000_000,
    price = +(post / shares).toFixed(2);
  s.stock = {
    ex,
    ticker: tickerOf(s.company?.name ?? "SFG"),
    shares,
    price,
    ipoDay: s.day,
    ipoPrice: price,
    lockUntil: s.day + LOCKUP,
    hist: [[s.day, price]],
    div: 0,
    nextEarn: nextEarnDay(s, s.day + 30),
    prevQRev: qRev(s),
  };
  boardAtListing(s); // [#155]
  const e = exById(ex);
  feed(
    s,
    "good",
    feedMsg("{{ticker}} starts trading on the {{name}}", { ticker: s.stock.ticker, name: e.name }),
    feedMsg(
      "{{v0}} a share, a market value of {{v1}}. You can't sell your own shares for {{LOCKUP}} days (the lock-up). Finance → Markets.",
      { v0: fmt$(price), v1: fmt$(post), LOCKUP },
    ),
  );
}
export const marketCap = (s: GameState) => (s.stock ? s.stock.price * s.stock.shares : 0);
export const myStakeValue = (s: GameState) => (marketCap(s) * (s.cap?.[0]?.pct ?? 0)) / 100;
/** Change every holder's stake when the number of shares changes; `who` gains or loses the difference. */
function reshare(s: GameState, newShares: number, who: "you" | "public") {
  const k = s.stock!,
    cap = s.cap!,
    old = k.shares;
  const held = cap.map((x) => (x.pct / 100) * old);
  const i =
    who === "you"
      ? 0
      : Math.max(
          1,
          cap.findIndex((x) => x.n === "Public shareholders"),
        );
  held[i] += newShares - old;
  k.shares = newShares;
  s.cap = cap.map((x, j) => ({ ...x, pct: +((100 * Math.max(0, held[j])) / newShares).toFixed(3) }));
}
/** Sell part of your own stake on the market (after the lock-up): a block sells at 3% under the price. */
export function sellMyShares(s: GameState, pct: number): string {
  const k = s.stock;
  if (!k) return tr("Your company isn't listed.");
  if (s.day < k.lockUntil)
    return tr("Your shares are locked up until day {{lockUntil}} ({{v1}} days).", { lockUntil: k.lockUntil, v1: k.lockUntil - s.day });
  const mine = (s.cap![0].pct / 100) * k.shares,
    n = Math.floor(mine * clamp(pct, 0, 1));
  if (n < 1) return tr("Nothing to sell.");
  const gross = n * k.price * 0.97,
    tax = gross * GAIN_TAX,
    net = Math.round(gross - tax);
  const cap = s.cap!,
    pub = cap.findIndex((x) => x.n === "Public shareholders");
  const pi = pub >= 0 ? pub : cap.push({ n: "Public shareholders", pct: 0, color: "#5ad49a" }) - 1;
  cap[0] = { ...cap[0], pct: +((100 * (mine - n)) / k.shares).toFixed(3) };
  cap[pi] = { ...cap[pi], pct: +(cap[pi].pct + (100 * n) / k.shares).toFixed(3) };
  k.price *= 1 - 0.02 * clamp((n / k.shares) * 20, 0, 1); // a big sale weighs on the price
  personal(s, net, `Sold ${n.toLocaleString(numLoc())} ${k.ticker} shares (after ${Math.round(GAIN_TAX * 100)}% tax)`);
  feed(
    s,
    "good",
    feedMsg("You sold {{v0}} of your shares", { v0: n.toLocaleString(numLoc()) }),
    feedMsg("{{v0}} after tax into your personal account. You now own {{v1}}%.", { v0: fmt$(net), v1: ownPct(s.cap![0].pct) }),
  );
  return tr("Sold for {{v0}} after tax.", { v0: fmt$(net) });
}
/** The company buys back its own shares with cash: fewer shares, so everyone else's stake grows. */
export function buyback(s: GameState, amt: number): string {
  const k = s.stock;
  if (!k) return tr("Your company isn't listed.");
  if (amt <= 0 || amt > s.cash) return tr("The company has {{v0}}.", { v0: fmt$(s.cash) });
  const n = Math.floor(amt / (k.price * 1.01));
  if (n < 1) return tr("Too little to buy a share.");
  financing(s, "Financing|Buyback", -n * k.price * 1.01, `Bought back ${n.toLocaleString(numLoc())} shares`);
  reshare(s, k.shares - n, "public");
  k.price *= 1.01;
  return tr("Bought back {{v0}} shares. You now own {{v1}}%.", { v0: n.toLocaleString(numLoc()), v1: ownPct(s.cap![0].pct) });
}
/** [#152] New shares a listed company can still issue this year without a full prospectus: under 20% of the shares
 * already listed over 12 months (Prospectus Regulation (EU) 2017/1129, art. 1(5)(a)). */
export function offerRoom(s: GameState) {
  const k = s.stock;
  if (!k) return { shares: 0, cash: 0 };
  const used = (k.issued ?? []).filter(([d]) => d > s.day - 365).reduce((a, [, n]) => a + n, 0),
    shares = Math.max(0, Math.floor(0.2 * (k.shares - used) - used));
  return { shares, cash: Math.round(Math.min(shares * k.price * 0.95, marketCap(s) * 0.25)) };
}
/** A secondary offering: new shares sold at a 5% discount, cash in, everyone diluted. Then the price falls with the
 * size of the issue: seasoned offerings fall about 3% on announcement, more the larger they are (Asquith & Mullins 1986,
 * for issues averaging about a tenth of the company), here 0.3 × the new shares as a share of those before. */
export const ISSUE_DROP = 0.3;
export function offering(s: GameState, amt: number): string {
  const k = s.stock;
  if (!k) return tr("Your company isn't listed.");
  const room = offerRoom(s);
  if (room.cash < 1) return tr("You've issued 20% more shares in the last 12 months: more would need a full prospectus. Wait a while.");
  if (amt <= 0 || amt > room.cash) return tr("You can raise up to {{v0}} now.", { v0: fmt$(room.cash) });
  const px = k.price * 0.95,
    n = Math.floor(amt / px);
  k.issued = [...(k.issued ?? []).filter(([d]) => d > s.day - 365), [s.day, n]];
  financing(s, "Financing|Share offering", n * px, `Sold ${n.toLocaleString(numLoc())} new shares at ${fmt$(px)}`);
  const frac = n / k.shares;
  reshare(s, k.shares + n, "public");
  k.price = Math.max(0.01, px * (1 - ISSUE_DROP * frac));
  return tr("Raised {{v0}}. You now own {{v1}}%.", { v0: fmt$(Math.round(n * px)), v1: ownPct(s.cap![0].pct) });
}
export function setDividend(s: GameState, share: number): string {
  if (!s.stock) return tr("Your company isn't listed.");
  s.stock.div = clamp(share, 0, 0.8);
  return s.stock.div
    ? tr("From the next results, {{v0}}% of each profitable quarter goes to shareholders.", { v0: Math.round(s.stock.div * 100) })
    : tr("No more dividends.");
}
/** [M134] Your own money in index funds: units bought and sold at the day's index level (a 0.5% fee each way). */
export function investIndex(s: GameState, ex: ExId, amt: number): string {
  const m = ensureMarket(s),
    e = exById(ex);
  if (year(s) < e.from) return tr("{{index}} doesn't exist yet.", { index: e.index });
  if (Math.abs(amt) < 1) return tr("Enter an amount.");
  s.port ??= {};
  const p = (s.port[ex] ??= { units: 0, cost: 0 });
  if (amt > 0) {
    if (amt > s.savings) return tr("Your account has {{v0}}.", { v0: fmt$(s.savings) });
    const units = (amt * 0.995) / m.lvl[ex];
    p.units += units;
    p.cost += amt;
    personal(s, -amt, `Bought an ${e.index} index fund`);
    return tr("Invested {{v0}} in the {{index}}.", { v0: fmt$(amt), index: e.index });
  }
  const want = -amt,
    value = p.units * m.lvl[ex];
  if (value <= 0) return tr("You have nothing in that fund.");
  const sell = Math.min(want, value),
    part = sell / value,
    cost = p.cost * part,
    gain = Math.max(0, sell - cost);
  const net = Math.round(sell * 0.995 - gain * GAIN_TAX);
  p.units -= p.units * part;
  p.cost -= cost;
  if (p.units < 1e-9) delete s.port[ex];
  personal(s, net, `Sold ${e.index} fund units${gain > 0 ? ` (after tax on ${fmt$(Math.round(gain))} gain)` : ""}`);
  return tr("Sold {{v0}} of the {{index}} fund: {{v2}} after fees and tax.", { v0: fmt$(Math.round(sell)), index: e.index, v2: fmt$(net) });
}
export const portValue = (s: GameState) =>
  Object.entries(s.port ?? {}).reduce((a, [ex, p]) => a + p.units * (s.mkt?.lvl[ex as ExId] ?? 0), 0);
/** Change over the last n trading weeks, from the weekly history. */
export function change(h: [number, number][], weeks: number) {
  const a = h[Math.max(0, h.length - 1 - weeks)]?.[1],
    b = h.at(-1)?.[1];
  return a && b ? b / a - 1 : 0;
}
