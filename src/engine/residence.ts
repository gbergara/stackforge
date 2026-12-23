// [#90] Founder relocation: where you may live, the permits you can apply for, and what each lets you do.
// EU/EEA citizens move freely inside it (Directive 2004/38/EC); elsewhere you apply for a residence permit, pay the
// state's fees from your own account, show proof of means, and wait for a decision (uniform processing time in the
// route's range, refused with the route's odds: the same Bernoulli model as staff work permits, data/permits.ts).
// Your personal income tax follows the country you live in (life.ts incomeTax uses the home country).
import { logPermit, permitOffice, permitReceived } from "./permitMail";
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import type { GameState } from "./types";
import { feed, fmt$, rng, uid, year } from "./core";
import { CNAME } from "./data/people";
import { cityById, homeCc, homeCityOf } from "./data/offices";
import { GENERIC_SELF, RES_ROUTES, type ResRoute, type Stay } from "./data/residence";
import { freeToWork, inEea, ymd } from "./permits";
import { idx } from "./pit";
import { covers, providersNow } from "./employment";
import { personal } from "./life";

/** the founder's citizenship: the country they started in */
export const citizenship = (s: GameState) => s.people.find((p) => p.founder)?.cc ?? "ES";
/** free to live and set up a business there: your own country, the EU/EEA among its members, the Nordic union, the
 * UK–Ireland Common Travel Area, and Switzerland's agreement with the EU from 2002 */
export function freeToSettle(s: GameState, dest: string, cc = citizenship(s)): boolean {
  if (cc === dest) return true;
  if (dest !== "CH" && cc !== "CH" && inEea(s, cc) && inEea(s, dest)) return true;
  return freeToWork(s, cc, dest);
}
/** may the founder live there now: free movement, or a permit you hold */
export const mayLive = (s: GameState, dest: string) => freeToSettle(s, dest) || !!s.residence?.[dest];

/** the permits open to you there today */
export function resRoutes(s: GameState, dest: string): ResRoute[] {
  const d = ymd(s),
    cc = citizenship(s);
  const list = (RES_ROUTES[dest] ?? []).filter((r) => (!r.from || d >= r.from) && (!r.to || d < r.to) && (!r.only || r.only.includes(cc)));
  // a country without a modelled self-employment or investor route still has one: a year of a developer's pay as means
  if (!list.some((r) => r.kind !== "nomad")) list.unshift(GENERIC_SELF(Math.max(3000, Math.round((idx(dest, year(s)) * 12) / 100) * 100)));
  return list;
}
/** what you can show as means: your savings, and for a company route your company's cash too */
export const meansFor = (s: GameState, k: Stay) => Math.max(0, s.savings) + (k !== "nomad" && s.company ? Math.max(0, s.cash) : 0);
export const resPending = (s: GameState, dest?: string) => (s.permits ?? []).find((x) => x.kind === "stay" && (!dest || x.dest === dest));

export interface ResidenceInfo {
  citizen: string;
  here: boolean;
  free: boolean;
  eea: boolean;
  held?: { name: string; kind: Stay; since: number };
  pending?: { name: string; ready: number };
  routes: (ResRoute & { means: number; why: string })[];
}
/** everything the Countries screen shows about moving there */
export function residenceInfo(s: GameState, dest: string): ResidenceInfo {
  const citizen = citizenship(s),
    free = freeToSettle(s, dest),
    pend = resPending(s, dest);
  return {
    citizen,
    here: homeCc(s) === dest,
    free,
    eea: free && citizen !== dest && inEea(s, citizen) && inEea(s, dest),
    held: s.residence?.[dest],
    pending: pend ? { name: pend.routeName, ready: pend.ready } : undefined,
    routes: free ? [] : resRoutes(s, dest).map((r) => ({ ...r, means: meansFor(s, r.kind), why: whyNot(s, dest, r) })),
  };
}
function whyNot(s: GameState, dest: string, r: ResRoute): string {
  if (s.residence?.[dest]) return tr("You already hold a permit there.");
  if (resPending(s)) return tr("You have an application waiting.");
  if (meansFor(s, r.kind) < r.funds) return tr("You need {{v}} to show as means.", { v: fmt$(r.funds) });
  if (s.savings < r.fee) return tr("The fees are {{v}}; your account has {{h}}.", { v: fmt$(r.fee), h: fmt$(s.savings) });
  return "";
}
/** apply: pay the fees from your own account; the decision comes after the processing time */
export function applyResidence(s: GameState, dest: string, id: string): string {
  if (freeToSettle(s, dest)) return tr("You don't need a permit to live there.");
  const r = resRoutes(s, dest).find((x) => x.id === id);
  if (!r) return tr("That permit isn't available.");
  const why = whyNot(s, dest, r);
  if (why) return why;
  const days = Math.round(rng(s).range(r.days[0], r.days[1])),
    country = CNAME[dest] ?? dest;
  if (r.fee) personal(s, -r.fee, `${r.name} (${country})`);
  (s.permits ??= []).push({
    id: uid(s, "rp"),
    kind: "stay",
    name: s.people.find((p) => p.founder)?.name ?? "You",
    pid: "me",
    cc: citizenship(s),
    dest,
    route: r.id,
    routeName: r.name,
    stay: r.kind,
    start: s.day,
    ready: s.day + days,
    refuse: r.refuse,
    fee: r.fee,
  });
  permitReceived(s, s.permits[s.permits.length - 1]); // [#104]
  return tr("Applied for the {{route}}: a decision in about {{d}} days.", { route: tr(r.name), d: days });
}
/** a decision is due: grant it (you may move there) or refuse it */
export function decideResidence(s: GameState, pm: NonNullable<GameState["permits"]>[number], ok: boolean) {
  const country = CNAME[pm.dest] ?? pm.dest,
    route = { key: pm.routeName };
  logPermit(s, pm, ok); // [#104]
  if (!ok) {
    feed(
      s,
      "bad",
      feedMsg("Your residence permit for {{country}} was refused", { country }),
      feedMsg("The {{route}} was turned down. The fees aren't refunded; you can apply again from Countries.", { route }),
      undefined,
      permitOffice(pm),
    );
    return;
  }
  (s.residence ??= {})[pm.dest] = { name: pm.routeName, kind: pm.stay ?? "self", since: s.day };
  feed(
    s,
    "good",
    feedMsg("Your residence permit for {{country}} came through", { country }),
    pm.stay === "nomad"
      ? feedMsg("{{route}}: you can move there now and work for employers and clients abroad, but not run a company there.", { route })
      : feedMsg("{{route}}: you can move there now, freelance and register a company there.", { route }),
    undefined,
    permitOffice(pm),
  );
}
/** a move abroad: blocked without the right to live there */
export function moveBlock(s: GameState, dest: string): string {
  if (dest === homeCc(s)) return "";
  // an office job doesn't cross borders: resign first (a remote job moves with you)
  const e = s.employment;
  if (e && !e.remote && cityById(e.city ?? homeCityOf(s)).cc !== dest)
    return tr(
      "You work on site at {{company}}: quit the job first (Work → Quit the job), or find a remote one, before moving to {{country}}.",
      {
        company: e.client,
        country: tr(CNAME[dest] ?? dest),
      },
    );
  // a remote job abroad: your employer keeps you on through an employer of record, if one covers that country yet
  if (e?.remote && cityById(e.city ?? homeCityOf(s)).cc !== dest && !providersNow(s).some((pv) => covers(s, pv, dest)))
    return tr(
      "{{company}} can't employ you in {{country}}: no employer-of-record service covers it yet. Quit the job first (Work → Quit the job).",
      {
        company: e.client,
        country: tr(CNAME[dest] ?? dest),
      },
    );
  if (mayLive(s, dest)) return "";
  const country = tr(CNAME[dest] ?? dest);
  return resPending(s, dest)
    ? tr("Your residence permit for {{country}} hasn't come through yet.", { country })
    : tr("You need a residence permit to live in {{country}}: apply in Countries → {{country}} → Moving there.", { country });
}
/** names of every route, for the language files */
export const residenceLabels = () => [
  tr("Business person visa"),
  tr("Tier 1 (Entrepreneur) visa"),
  tr("Start-up visa"),
  tr("Innovator visa"),
  tr("Innovator Founder visa"),
  tr("E-2 treaty investor visa"),
  tr("Business permission"),
  tr("Start-up Entrepreneur Programme (STEP)"),
  tr("Residence permit for self-employment (points test)"),
  tr("Start-up visa (with a facilitator)"),
  tr("Dutch-American Friendship Treaty"),
  tr("Residence permit for self-employment (Ausländergesetz)"),
  tr("Residence permit for self-employment (§21 AufenthG)"),
  tr("Freelance residence permit (§21(5) AufenthG)"),
  tr("Residence card for a business activity"),
  tr("Talent passport: company founder"),
  tr("French Tech Visa"),
  tr("Self-employment residence and work authorisation"),
  tr("Entrepreneur visa (Ley 14/2013)"),
  tr("Digital nomad visa (Ley 28/2022)"),
  tr("Residence visa for self-employment"),
  tr("Entrepreneur visa (D2)"),
  tr("StartUP Visa"),
  tr("Digital nomad visa (D8)"),
  tr("Residence permit for enterprise"),
  tr("Digital nomad visa"),
  tr("Entrepreneur and self-employed immigration"),
  tr("Start-up Visa"),
  tr("Long-stay visa for business"),
  tr("Temporary stay for digital nomads"),
  tr("Self-employment visa (lavoro autonomo)"),
  tr("Italia Startup Visa"),
  tr("Nomad Residence Permit"),
  tr("Free-zone company investor visa"),
  tr("Remote work visa"),
  tr("Remotely from Georgia"),
  tr("Investor visa"),
  tr("Temporary resident visa (economic solvency)"),
  tr("Digital nomad stay (Ley 10008)"),
  tr("Business manager visa"),
  tr("Start-up visa (D-8-4)"),
  tr("Workation visa (F-1-D)"),
  tr("Long-Term Resident visa (work from Thailand)"),
  tr("Destination Thailand Visa"),
  tr("EntrePass"),
  tr("Business Innovation and Investment visa (188)"),
  tr("Residence permit for self-employment"),
];
