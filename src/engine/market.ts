import { kept } from "../i18n/core";
// [M134] Stock markets: the exchanges with their indices' real year-end closes (approximate, from their published
// histories), your listed shares and your index funds. Dzygar plays them (dzygar/game/src/stocks.rs).
import { ask } from "./ask";
import type { GameState } from "./types";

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

export interface StocksPage {
  /** the indices, as they stand even if nobody has looked before */
  markets: MarketState;
  /** where the company lists if you don't choose */
  home: ExId;
  /** what your own index funds are worth */
  funds: number;
  /** days you can't sell after the IPO */
  lockup: number;
  /** what all the shares are worth, your part, what one should be worth, and the most new ones could raise now */
  listed: { cap: number; mine: number; fair: number; room: number } | null;
}
export const stocks = (s: GameState) => ask<StocksPage>(s, { q: "stocks" });
/** Change over the last n trading weeks, from the weekly history. */
export function change(h: [number, number][], weeks: number) {
  const a = h[Math.max(0, h.length - 1 - weeks)]?.[1],
    b = h.at(-1)?.[1];
  return a && b ? b / a - 1 : 0;
}
