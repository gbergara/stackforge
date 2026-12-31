// [#23] Personal income tax and net pay, by country and year (data/pit.ts). Amounts are 2024 euros, moved to other years
// with the country's nominal pay index (Spanish developer pay × the country's pay relative to Spain), so thresholds
// follow wages, inflation and devaluations. Countries without their own table use Spain's structure with brackets
// scaled to local pay: an approximation, labelled as such.
import { tr } from "../i18n/core";
import { PIT, PIT_YEAR, type Brackets, type Pit } from "./data/pit";
import { SELF } from "./data/selfemp";
import { countryPath } from "./data/wagePaths";
import { marketPay } from "./data/people";

/** a regular developer's monthly pay in that country and year, in euros: Spain's pay by year × the country's pay path */
export const idx = (cc: string, y: number) => marketPay(1, y) * countryPath(cc, y);
export const hasOwnPit = (cc: string) => !!PIT[cc];
/** The schedule in force in that country and year, and how much its 2024 amounts are scaled. */
export function pitOf(cc: string, y: number): { pit: Pit; k: number; own: boolean } {
  const own = hasOwnPit(cc),
    list = PIT[cc] ?? PIT.ES;
  const pit = [...list].reverse().find((x) => x.from <= y) ?? list[0];
  // own table: the country's 2024 amounts moved with its pay; otherwise Spain's moved to local pay
  const k = idx(cc, y) / idx(own ? cc : "ES", PIT_YEAR);
  return { pit, k, own };
}
const onBrackets = (base: number, br: Brackets, k: number) => {
  let tax = 0,
    lo = 0;
  for (const [hi0, r] of br) {
    const hi = hi0 * k;
    const part = Math.min(base, hi) - lo;
    if (part <= 0) break;
    tax += part * r;
    lo = hi;
  }
  return tax;
};
export interface TaxBreak {
  gross: number;
  ss: number;
  tax: number;
  levy: number;
  net: number;
  rate: number;
  own: boolean;
}
/** A year's taxes on an employee's gross pay (€/yr), as a single person, in that country and year. */
export function personalTax(cc: string, y: number, gross: number): TaxBreak {
  const { pit, k, own } = pitOf(cc, y);
  const ss = pit.ss.reduce((a, b) => a + Math.max(0, Math.min(gross, b.to * k) - b.from * k) * b.rate, 0);
  const base = Math.max(0, gross - (pit.ssDeduct ? ss : 0) - pit.allow * k);
  let tax = pit.formula ? pit.formula(base / k) * k : onBrackets(base, pit.br ?? [], k);
  if (pit.credit) tax = Math.max(0, tax - pit.credit(gross / k) * k);
  if (pit.onTax) tax *= 1 + pit.onTax;
  const levy = pit.levy ? onBrackets(gross, pit.levy, k) : 0;
  const net = gross - ss - tax - levy;
  return { gross, ss, tax, levy, net, rate: gross > 0 ? 1 - net / gross : 0, own };
}
/** Monthly take-home from a monthly gross salary. */
export const netMonthly = (cc: string, y: number, gross: number) => Math.round(personalTax(cc, y, gross * 12).net / 12);
export const pitNote = (cc: string) => (hasOwnPit(cc) ? "" : tr("Approximate: Spain's tax structure, scaled to local pay."));

/** [#23] Self-employed contributions: the scheme where you live that year, on the pay you take (€/month). */
export function selfScheme(cc: string, y: number) {
  const list = SELF[cc];
  if (!list) return null;
  return { sch: [...list].reverse().find((x) => x.from <= y) ?? list[0], k: idx(cc, y) / idx(cc, PIT_YEAR) };
}
export function selfMonthly(cc: string, y: number, monthlyPay: number, monthsIn = Infinity): number | null {
  const x = selfScheme(cc, y);
  if (!x) return null;
  const { sch, k } = x;
  if (sch.start && monthsIn < sch.start.months) return Math.round(sch.start.fee * k);
  const yr = Math.max(0, monthlyPay) * 12,
    v = sch.bands.reduce((a, b) => a + Math.max(0, Math.min(yr, b.to * k) - b.from * k) * b.rate, 0) / 12;
  return Math.round(Math.max(sch.min * k, v));
}
