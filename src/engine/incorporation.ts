import { feedMsg } from "../i18n/messages";
// [M145] Registering a company is a process (fixes #14): the real steps of the country you register in, each with
// its fee and its wait, run one after the other. The total time follows the World Bank's Doing Business "days to
// start a business" for that country and year (data/countries setup), split over the steps; fees add up to the
// form's cost. A sole trader registers the same day (Spain: modelo 036/037 and RETA). Sources in docs.ts ("incorp").
import type { GameState } from "./types";
import { feed, year, dateStr, fmt$ } from "./core";
import { tr } from "../i18n/core";
import { spend, hqCountry } from "./ledger";
import { personal } from "./life";
import { FORMS, REG_FEES } from "./data/finance";
import { idx } from "./pit";
import { countryOf, at } from "./data/countries";
import { worldOf } from "./data/world";
import { homeCityOf } from "./data/offices";
import { regInfo, recordRegistration, type Form } from "./registry";
import { onRegister } from "./tax";
import { freeToSettle } from "./residence";
import { CNAME } from "./data/people";
import { eresReady } from "./eresidency";
import { gestFee, gestRegFactor, myGestor } from "./gestoria";

export interface IncStep {
  id: string;
  l: string;
  days: number;
  fee: number;
  start?: number;
  done?: number;
}
export interface Incorp {
  name: string;
  form: Form;
  cc: string;
  city: string;
  start: number;
  steps: IncStep[];
  conv?: boolean;
}

/** days a new company takes in a country and year (Doing Business); corporations ×1.3, conversions ×0.6 */
export const setupDays = (cc: string, y: number) => at((worldOf(cc) ?? countryOf(cc)).setup, y);
/** [M145] The steps to register (or convert) a company, in order, with days and fees. */
export function incSteps(s: GameState, form: Form, cc = hqCountry(s), city = homeCityOf(s), conv = !!s.company): IncStep[] {
  const y = year(s),
    cost = regFee(cc, form, y),
    inf = regInfo(cc, form, y, city);
  if (form === "sole")
    return [
      {
        id: "tax",
        l:
          cc === "ES"
            ? tr("Register as self-employed: modelo 036 at the Agencia Tributaria and RETA at Social Security")
            : tr("Register as self-employed with the tax office"),
        days: 0,
        fee: cost,
      },
    ];
  const total = Math.max(1, Math.round(setupDays(cc, y) * (form === "corp" ? 1.3 : 1) * (conv ? 0.6 : 1) * gestRegFactor(s)));
  const es = cc === "ES",
    cap = inf.capital,
    eurCap = cap ? (cap.eur ?? (cap.cur === "EUR" ? cap.amt : 0)) : 0;
  // share of the days, share of the fee
  const raw: [string, string, number, number][] = conv
    ? [
        ["deed", inf.notary ? tr("Sign the change of legal form before a notary") : tr("File the change of legal form"), 0.3, 0.55],
        ["registry", tr("Registration at the {{r}}", { r: inf.registry }), 0.7, 0.45],
      ]
    : [
        ["name", es ? tr("Name certificate from the Registro Mercantil Central") : tr("Check and reserve the name"), 0.1, 0.03],
        ...(eurCap > 0 ? [["bank", tr("Deposit the share capital at a bank"), 0.05, 0] as [string, string, number, number]] : []),
        ["deed", inf.notary ? tr("Sign the {{d}} before a notary", { d: inf.deed }) : tr("Sign the {{d}}", { d: inf.deed }), 0.15, 0.45],
        ["tax", es ? tr("Tax ID (NIF) and modelo 036 at the Agencia Tributaria") : tr("Get the company's tax ID"), 0.1, 0],
        // Spain: 1% capital duty (ITP-AJD, operaciones societarias) until Real Decreto-ley 13/2010 exempted new companies (3 Dec 2010)
        ...(es && y < 2011 && eurCap > 0
          ? [["itp", tr("Pay the 1% capital duty (ITP-AJD)"), 0.05, 0] as [string, string, number, number]]
          : []),
        ["registry", tr("Registration at the {{r}}", { r: inf.registry }), 0.45, 0.4],
        [
          "ss",
          es ? tr("Register as an employer with Social Security (TGSS)") : tr("Register as an employer with social security"),
          0.1,
          0.12,
        ],
      ];
  if (cc === "EE" && cc !== hqCountry(s) && !conv)
    raw.splice(1, 0, ["address", tr("Contract a contact person and legal address in Estonia"), 0.2, 0.2]);
  const dsum = raw.reduce((a, x) => a + x[2], 0),
    fsum = raw.reduce((a, x) => a + x[3], 0);
  let acc = 0,
    prev = 0;
  return raw.map(([id, l, ds, fs]) => {
    acc += ds / dsum;
    const end = Math.round(acc * total),
      days = end - prev;
    prev = end;
    return {
      id,
      l,
      days,
      fee:
        id === "itp"
          ? Math.round(eurCap * 0.01)
          : Math.round((cost * fs) / fsum) + (id === "deed" && myGestor(s) ? gestFee(s, myGestor(s)!, "reg") : 0),
    };
  });
}
/** [#23] Registration fees by country and year (data/finance.ts REG_FEES): 2024 euros moved with local pay; Spain as before. */
export function regFee(cc: string, form: Form, y: number): number {
  const i = form === "sole" ? 0 : form === "llc" ? 1 : 2,
    es = FORMS[i].cost;
  if (cc === "ES") return es;
  const own = REG_FEES[cc];
  return Math.round(own ? (own[i] * idx(cc, y)) / idx(cc, 2024) : (es * idx(cc, y)) / idx("ES", y));
}
/** [#23] "Limited company (GmbH)": the kind of company, and its local name where you register. */
export const formLabel = (s: GameState, form: Form, cc = s.company?.cc ?? hqCountry(s)) =>
  form === "sole"
    ? tr(FORMS[0].l)
    : tr("{{kind}} ({{local}})", {
        kind: tr(FORMS[form === "llc" ? 1 : 2].l),
        local: shortForm(regInfo(cc, form, year(s), homeCityOf(s)).formName),
      });
/** "Gesellschaft mit beschränkter Haftung (GmbH)" → "GmbH" */
const shortForm = (n: string) => n.match(/\(([^()]+)\)$/)?.[1] ?? n;
export const incTotal = (st: IncStep[]) => ({ days: st.reduce((a, x) => a + x.days, 0), fee: st.reduce((a, x) => a + x.fee, 0) });

function pay(s: GameState, fee: number, what: string) {
  if (fee <= 0) return;
  if (s.company) spend(s, "Legal & admin|Registration", fee, what);
  else personal(s, -fee, what);
}
/** Start registering (inside act(): before a company the fees come from your personal account through act's loan). */
/** where you may register: where you live, or Estonia once you're an e-resident (a company, not a sole trader) */
export const regPlaces = (s: GameState, form: Form) => [
  hqCountry(s),
  ...(eresReady(s) && form !== "sole" && hqCountry(s) !== "EE" && !s.company ? ["EE"] : []),
];
// Before registration act temporarily moves savings into cash. Conversions use company cash alone.
export const registrationFunds = (s: GameState) => (s.company ? s.cash : s.cash + s.savings);
export function startIncorp(s: GameState, name: string, form: Form, where?: string): string {
  if (s.incorp) return tr("Your registration is already under way.");
  // [#151] only a public limited company (an SA, a PLC, an AG) can have its shares listed (Directive (EU) 2017/1132,
  // art. 2 and annex I; Spain: Ley de Sociedades de Capital, art. 495), and a sole trader has no shares for investors at all
  if (s.stock && form !== "corp") return tr("A listed company has to stay a corporation: only an SA can have listed shares.");
  if (form === "sole" && (s.cap ?? []).length > 1)
    return tr("A sole trader has no shares, and you have other shareholders: you can't go back to being one.");
  const cc = where && regPlaces(s, form).includes(where) ? where : hqCountry(s);
  if (where && where !== cc) return tr("You can't register there yet.");
  if (!s.company && s.residence?.[cc]?.kind === "nomad" && !freeToSettle(s, cc))
    return tr(
      "Your digital nomad visa doesn't let you run a company in {{country}}: apply for a self-employment or start-up permit there.",
      { country: tr(CNAME[cc] ?? cc) },
    );
  const city = cc === hqCountry(s) ? homeCityOf(s) : cc === "EE" ? "tll" : homeCityOf(s),
    steps = incSteps(s, form, cc, city),
    { fee } = incTotal(steps);
  const available = registrationFunds(s);
  if (available < fee) return tr("You need {{v0}}; you have {{v1}}", { v0: fmt$(fee), v1: fmt$(available) });
  const nm = s.company?.name ?? (name.trim().slice(0, 28) || "Halfbyte Labs");
  if (form === "sole" && !s.company) {
    spend(s, "Legal & admin|Registration", fee, `Registered as ${FORMS[0].l}`);
    complete(
      s,
      nm,
      form,
      steps.map((x) => ({ ...x, start: s.day, done: s.day })),
    );
    return tr("{{name}}: {{l}}", { name: nm, l: tr(FORMS[0].l) });
  }
  s.incorp = { name: nm, form, cc, city, start: s.day, steps, conv: !!s.company };
  const st = steps[0];
  st.start = s.day;
  if (st.fee) spend(s, "Legal & admin|Registration", st.fee, st.l);
  const { days } = incTotal(steps);
  return tr("Registration started. Steps: {{n}}. It should take {{v0}}.", {
    n: steps.length,
    v0: days < 1 ? tr("less than a day") : days === 1 ? tr("about a day") : tr("about {{d}} days", { d: days }),
  });
}
/** Daily: finish the step that's due and start the next; the last one creates (or converts) the company. */
export function incorpTick(s: GameState) {
  const p = s.incorp;
  if (!p) return;
  for (let k = 0; k < p.steps.length; k++) {
    const st = p.steps.find((x) => x.done == null);
    if (!st) break;
    st.start ??= s.day;
    if (s.day < st.start + st.days) return;
    st.done = s.day;
    const nx = p.steps.find((x) => x.done == null);
    if (nx) {
      nx.start = s.day;
      pay(s, nx.fee, nx.l);
    }
  }
  s.incorp = undefined;
  complete(s, p.name, p.form, p.steps, p.cc, p.city);
}
/** Register at once (setup for tests, bots and scenarios): every step done today, fees paid. */
export function registerNow(s: GameState, name: string, form: Form) {
  const steps = incSteps(s, form),
    { fee } = incTotal(steps);
  pay(s, fee, `Registered as ${FORMS.find((f) => f.id === form)!.l}`);
  complete(
    s,
    s.company?.name ?? name,
    form,
    steps.map((x) => ({ ...x, start: s.day, done: s.day })),
  );
}
export function cancelIncorp(s: GameState): string {
  if (!s.incorp) return "";
  s.incorp = undefined;
  return tr("Registration cancelled. The fees already paid are gone.");
}
function complete(s: GameState, name: string, form: Form, steps: IncStep[], cc?: string, city?: string) {
  const f = FORMS.find((x) => x.id === form)!;
  if (!s.company) {
    s.company = { name, form, founded: year(s) };
    s.entities ??= [{ cc: hqCountry(s), kind: "hq", opened: s.day, ready: s.day }]; // [M123] your company is a legal entity at home
    onRegister(s);
    if (s.teams[0]?.name === "Just me") s.teams[0].name = "Founding team";
  } else s.company.form = form;
  if (cc && !s.company.cc) {
    s.company.cc = cc;
    s.company.city = city;
  }
  recordRegistration(s); // [M141] the company record
  s.company.steps = steps.map((x) => ({ l: x.l, day: x.done ?? s.day, fee: x.fee }));
  const inf = regInfo(s.company.cc ?? hqCountry(s), form, year(s), s.company.city ?? homeCityOf(s));
  feed(
    s,
    "good",
    feedMsg("{{name}} is now a {{l}}", { name: s.company.name, l: feedMsg(f.l) }),
    form === "sole"
      ? feedMsg("Paperwork filed. You can invoice as a business.")
      : feedMsg("Registered on {{d}}. You can hire people now, once you have a bank account.", { d: dateStr(s) }),
    undefined,
    form === "sole" ? undefined : inf.registry,
  );
}
