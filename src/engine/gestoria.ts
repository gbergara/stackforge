import { feedMsg } from "../i18n/messages";
// [M147] Tax paperwork for a registered business (fixes #16), by the country you're registered in: its periodic
// returns and yearly return on its own calendar. Who files: your Finance staff, else your accountant for a fee per
// job, else you, losing working days (World Bank "time to comply" hours: 60% periodic, 40% yearly; a sole trader ≈35%).
// Mistakes cost a fixed fine. Sources in docs.ts ("gestoria").
import type { GameState } from "./types";
import { dateOf, feed, fmt$, rng, year } from "./core";
import { kept, tr } from "../i18n/core";
import { spend, hqCountry } from "./ledger";
import { financeRuns } from "./banks";
import { payLevel } from "./wages";
import { worldOf } from "./data/world";
import { NAMES } from "./data/people";
import { fnv } from "./rng";
import { firmLang } from "./data/localFirms";
/** invented online-accountant brands, one per language (no real company: the game charges fees and makes mistakes in its name) */
export const ONLINE: Record<string, string> = {
  es: "Cuentafácil",
  pt: "ContaFácil",
  fr: "ComptaClair",
  de: "SteuerKlar",
  it: "ContoChiaro",
  nl: "BoekhoudGemak",
  pl: "KsięgaProsta",
  ro: "ContaRapid",
  et: "RaamatLihtne",
  uk: "ПодаткиПросто",
  ru: "НалогиПросто",
  sv: "BokföringEnkel",
  cs: "ÚčetnictvíSnadno",
  hu: "KönyvelésEgyszerű",
  tr: "MuhasebeKolay",
  en: "TaxDesk",
  us: "TaxDesk",
};
import { FINE, FIRM_KINDS, GEST_FEE, filingOf, type FirmKind } from "./data/gestorias";

const cpi = (s: GameState) => Math.pow(1.025, year(s) - 1998);
const cc = (s: GameState) => s.company?.cc ?? hqCountry(s);
const isSole = (s: GameState) => s.company?.form === "sole";
export interface Firm extends FirmKind {
  key: string;
  n: string;
}
/** the accountants on offer where you're registered: local names from the country's surnames */
export function firmsNow(s: GameState): Firm[] {
  const c = cc(s),
    sur = NAMES[c]?.[1]?.length
      ? NAMES[c][1]
      : worldOf(c)?.names?.[2]?.length
        ? worldOf(c)!.names[2]
        : ["Smith", "Garcia", "Novak", "Silva", "Meyer", "Rossi"],
    f = filingOf(c);
  const i0 = fnv(c),
    pick = (k: number) => sur[(i0 + k) % sur.length].split(" ")[0]; // distinct surnames in a row
  const names: Record<string, string> = {
    small: `${pick(1)} · ${f.adviser}`,
    firm: `${pick(2)} & ${pick(3)}`,
    premium: `${pick(4)} ${pick(5)} Partners`,
    online: ONLINE[firmLang(c)] ?? "TaxDesk", // [#91] an online accountant named in the country's language (invented)
  };
  return FIRM_KINDS.filter((k) => year(s) >= k.from).map((k) => ({ ...k, key: k.id, n: names[k.id] }));
}
export const myGestor = (s: GameState) => (s.gestor ? firmsNow(s).find((f) => f.key === s.gestor) : undefined);
/** fee per job: Spanish 1998 rates × price index × the country's pay level */
export const gestFee = (s: GameState, g: FirmKind, kind: "p" | "y" | "reg") =>
  Math.round(
    (kind === "reg" ? GEST_FEE.reg : GEST_FEE[kind][isSole(s) ? "sole" : "co"]) * g.k * cpi(s) * Math.max(0.15, payLevel(s, { cc: cc(s) })),
  );
/** working days a filing takes you yourself */
export const diyDays = (s: GameState, kind: "p" | "y") => {
  const f = filingOf(cc(s)),
    h = f.hours * (isSole(s) ? 0.35 : 1) * (kind === "y" ? 0.4 : 0.6 / f.per.length);
  return Math.max(1, Math.round(h / 8));
};
function dueToday(s: GameState): ["p" | "y", string] | null {
  const d = dateOf(s),
    m = d.getMonth() + 1,
    day = d.getDate(),
    f = filingOf(cc(s));
  if (f.per.some(([pm, pd]) => pm === m && pd === day)) return ["p", f.ret];
  const [ym, yd] = isSole(s) ? f.ySole : f.yCo;
  if (m === ym && day === yd) return ["y", isSole(s) ? kept("yearly income-tax return") : kept("corporate tax return and annual accounts")];
  return null;
}
export function pickGestor(s: GameState, id: string): string {
  if (id === "") {
    s.gestor = undefined;
    return tr("You'll do the paperwork yourself.");
  }
  const g = firmsNow(s).find((f) => f.key === id);
  if (!g) return tr("Unknown accountant.");
  s.gestor = g.key;
  return tr("{{n}} will file your returns from now on.", { n: g.n });
}
/** the chance you get a return wrong yourself: 25% × (1 − your finance skill) */
export const diyErr = (s: GameState) => 0.25 * (1 - (s.people.find((p) => p.founder)?.sk[3] ?? 30) / 100);
/** daily */
export function gestoriaTick(s: GameState) {
  if (!s.company || s.employment) return;
  const due = dueToday(s);
  if (!due) return;
  const [kind, what] = due,
    r = rng(s),
    f = filingOf(cc(s));
  let err: number, by: string;
  if (financeRuns(s)) {
    const best = Math.max(50, ...s.people.filter((p) => !p.founder && p.role === "accountant").map((p) => p.sk[3]));
    err = 0.1 * (1 - best / 100);
    by = kept("your Finance team");
  } else if (myGestor(s)) {
    const g = myGestor(s)!;
    spend(s, "Legal & admin|Accountant", gestFee(s, g, kind), `${g.n}: ${what}`);
    err = g.err;
    by = g.n;
  } else {
    const days = diyDays(s, kind);
    s.paperUntil = Math.max(s.paperUntil ?? 0, s.day + 1) + days;
    err = diyErr(s);
    by = kept("you");
    feed(
      s,
      "",
      feedMsg("You spent {{d}} days on paperwork", { d: days }),
      feedMsg("Your {{what}}, filed yourself. An accountant ({{adviser}}) would do it for a fee.", { what, adviser: f.adviser }),
    );
  }
  if (r.chance(err)) {
    const fine = Math.round(FINE * cpi(s));
    spend(s, "Taxes|Penalties", fine, `${what}: mistake`);
    feed(
      s,
      "bad",
      feedMsg("A mistake in a tax return"),
      feedMsg("Your {{what}}, filed by {{by}}, had a mistake. The fine for a wrong or late return: {{v}}.", { what, by, v: fmt$(fine) }),
      undefined,
      f.office,
    );
  }
}
/** registering through an accountant is faster (incorporation uses this) */
export const gestRegFactor = (s: GameState) => myGestor(s)?.reg ?? 1;
