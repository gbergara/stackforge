// [#99] A product's hosting bill a month: servers × the hosting's base price + traffic × its price per GB + licences
// (+ AI inference, + serverless requests). Prices by kind of hosting and year: data/hosting.ts.
import type { Product } from "./types";
import { AI_USER, CAP0, HOST_BASE, HOST_GB, LICENCE, LINE_GB, PAGE_MB, PAGES, SERVERLESS_USER, type Series } from "./data/hosting";

/** geometric interpolation between anchor years, flat outside */
export function at(t: Series, y: number): number {
  if (y <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++)
    if (y <= t[i][0]) {
      const [y0, v0] = t[i - 1],
        [y1, v1] = t[i];
      return v0 * Math.pow(v1 / v0, (y - y0) / (y1 - y0));
    }
  return t[t.length - 1][1];
}
export interface HostBill {
  servers: number;
  base: number;
  traffic: number;
  licence: number;
  extra: number;
  gb: number;
  total: number;
}
/** what a product would pay a month on `host` in year y (fractional years are fine) */
export function hostBill(p: Pick<Product, "stack" | "users" | "cat">, y: number, host: string = p.stack.host ?? "shared"): HostBill {
  const users = Math.max(0, p.users),
    gb = (users * (PAGES[p.cat] ?? 30) * at(PAGE_MB, y)) / 1024;
  const cap = CAP0 * Math.pow(2, (y - 1995) / 3);
  let servers = Math.max(1, Math.ceil(users / cap));
  if (host === "closet") servers = Math.max(servers, Math.ceil(gb / at(LINE_GB, y))); // more lines into the office
  const base = host === "serverless" ? at(HOST_BASE.serverless, y) : servers * at(HOST_BASE[host] ?? HOST_BASE.shared, y),
    traffic = gb * at(HOST_GB[host] ?? HOST_GB.shared, y);
  const licence = (["backend", "db"] as const).reduce((a, g) => {
    const t = LICENCE[p.stack[g] ?? ""];
    return a + (t ? at(t, y) * servers : 0);
  }, 0);
  const extra = (p.cat === "ai" && y >= 2023 ? users * at(AI_USER, y) : 0) + (host === "serverless" ? users * SERVERLESS_USER : 0);
  return { servers, base, traffic, licence, extra, gb, total: Math.round(base + traffic + licence + extra) };
}
/** what one more active user adds to the bill (traffic, licences, AI), €/month: averaged over the next 1,000 users */
export const perUserCost = (p: Pick<Product, "stack" | "users" | "cat">, y: number) =>
  (hostBill({ ...p, users: p.users + 1000 }, y).total - hostBill(p, y).total) / 1000;
