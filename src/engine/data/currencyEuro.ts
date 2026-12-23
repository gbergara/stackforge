// [#78] The euro area: each country's old currency, its irrevocably fixed rate per euro, and the year euro notes and
// coins replaced it (cash changeover). Until then amounts show the old currency in brackets; afterwards, euros only.
// Sources: Council Regulations (EC) 2866/98 (first eleven, 1999; cash 2002), 1478/2000 (Greece), 1086/2006 (Slovenia),
// 1135/2007 (Cyprus, Malta), 694/2008 (Slovakia), 1290/2010 (Estonia), 870/2013 (Latvia), (EU) 2015/119 (Lithuania),
// 2022/1208 (Croatia). Montenegro and Kosovo adopted the euro unilaterally in 2002 (the Deutsche Mark before).
import type { Cur } from "./currency";

/** cc: [old code, symbol, units per euro, year euros became the cash] */
export const EURO_IN: Record<string, [string, string, number, number]> = {
  AT: ["ATS", "S", 13.7603, 2002],
  BE: ["BEF", "BEF", 40.3399, 2002],
  DE: ["DEM", "DM", 1.95583, 2002],
  ES: ["ESP", "pta", 166.386, 2002],
  FI: ["FIM", "mk", 5.94573, 2002],
  FR: ["FRF", "F", 6.55957, 2002],
  IE: ["IEP", "IR£", 0.787564, 2002],
  IT: ["ITL", "L.", 1936.27, 2002],
  LU: ["LUF", "LUF", 40.3399, 2002],
  NL: ["NLG", "ƒ", 2.20371, 2002],
  PT: ["PTE", "esc.", 200.482, 2002],
  GR: ["GRD", "₯", 340.75, 2002],
  SI: ["SIT", "SIT", 239.64, 2007],
  CY: ["CYP", "C£", 0.585274, 2008],
  MT: ["MTL", "Lm", 0.4293, 2008],
  SK: ["SKK", "Sk", 30.126, 2009],
  EE: ["EEK", "kr", 15.6466, 2011],
  LV: ["LVL", "Ls", 0.702804, 2014],
  LT: ["LTL", "Lt", 3.4528, 2015],
  HR: ["HRK", "kn", 7.5345, 2023],
  ME: ["DEM", "DM", 1.95583, 2002],
  XK: ["DEM", "DM", 1.95583, 2002],
};
/** micro-states that use the euro (their own lira, franc or peseta before) */
const EURO_TOO: Record<string, [string, string, number]> = {
  MC: ["FRF", "F", 6.55957],
  AD: ["ESP", "pta", 166.386],
  SM: ["ITL", "L.", 1936.27],
};

export function flatEurozone(): Record<string, Cur> {
  const out: Record<string, Cur> = {};
  for (const [cc, [code, sym, rate, cash]] of Object.entries(EURO_IN))
    out[cc] = { code, sym, after: true, rate: [[1990, rate]], euroFrom: cash };
  for (const [cc, [code, sym, rate]] of Object.entries(EURO_TOO))
    out[cc] = { code, sym, after: true, rate: [[1990, rate]], euroFrom: 2002 };
  return out;
}
