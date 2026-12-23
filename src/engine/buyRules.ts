// [#96] Buying a home abroad: the rules that apply to you there (data/propertyRules.ts), a permit to buy where one is
// needed (fees, waiting time, refusal: the same Bernoulli model as residence and work permits), and a surcharge where
// the country taxes foreign buyers. Checked when you buy to live in it and when you buy to let.
import { logPermit, permitOffice, permitReceived } from "./permitMail";
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import type { GameState } from "./types";
import { feed, fmt$, rng, uid } from "./core";
import { CNAME } from "./data/people";
import { CITIES, cityById, homeCc } from "./data/offices";
import { BUY_RULES, type BuyRule } from "./data/propertyRules";
import { inEea, ymd } from "./permits";
import { citizenship, mayLive } from "./residence";
import { personal } from "./life";

export interface BuyCheck {
  /** why you can't buy, if you can't */ ban?: string;
  /** a permit you still need */ permit?: BuyRule;
  /** a permit you hold, or one under way */ held?: boolean;
  pending?: boolean;
  /** surcharges on the price */ tax: number;
  taxes: BuyRule[];
  /** the rules in force there today, for anyone */ rules: BuyRule[];
}
const isHouse = (type: string) => type === "house";
/** do the rules for this country apply to you, buying a home of this type in this city? live: you'd move in */
export function buyCheck(s: GameState, city: string, type: string, live = false): BuyCheck {
  const cc = cityById(city).cc,
    d = ymd(s),
    me = citizenship(s);
  const rules = (BUY_RULES[cc] ?? []).filter((r) => (!r.from || d >= r.from) && (!r.to || d < r.to) && (!r.city || r.city === city));
  const resident = homeCc(s) === cc || (live && mayLive(s, cc));
  const applies = (r: BuyRule) => {
    if (me === cc || r.exempt?.includes(me)) return false;
    if (r.what === "house" && !isHouse(type)) return false;
    if (r.who === "nonres") return !resident;
    if (r.who === "nonEea") return !(inEea(s, me) && inEea(s, cc));
    return true;
  };
  const mine = rules.filter(applies);
  const ban = mine.find((r) => r.effect === "ban"),
    permit = mine.find((r) => r.effect === "permit"),
    taxes = mine.filter((r) => r.effect === "tax");
  const held = (s.buyPermits?.[cc] ?? -1) >= s.day,
    pending = (s.permits ?? []).some((x) => x.kind === "prop" && x.dest === cc);
  return {
    ban: ban ? tr(ban.name) : undefined,
    permit: permit && !held ? permit : undefined,
    held: !!permit && held,
    pending,
    tax: taxes.reduce((a, r) => a + (r.rate ?? 0), 0),
    taxes,
    rules,
  };
}
/** the reason a purchase can't go ahead, or "" */
export function buyBlock(s: GameState, city: string, type: string, live = false): string {
  const c = buyCheck(s, city, type, live),
    country = tr(CNAME[cityById(city).cc] ?? cityById(city).cc);
  if (c.ban) return tr("Foreigners can't buy this in {{country}}: {{why}}.", { country, why: c.ban });
  if (c.permit)
    return c.pending
      ? tr("Your permit to buy in {{country}} hasn't come through yet.", { country })
      : tr("You need a permit to buy in {{country}} ({{permit}}): apply in Countries → {{country}} → Buying property.", {
          country,
          permit: tr(c.permit.permit!.name),
        });
  return "";
}
/** the foreign-buyer surcharge on a price there, € */
export const buyTax = (s: GameState, city: string, type: string, price: number, live = false) =>
  Math.round(price * buyCheck(s, city, type, live).tax);

/** apply for a permit to buy there (the permit for a house, which covers flats too) */
export function applyBuyPermit(s: GameState, cc: string): string {
  const city = CITIES.find((c) => c.cc === cc);
  const pm = city ? buyCheck(s, city.id, "house").permit?.permit : undefined;
  if (!pm) return tr("You don't need a permit to buy there.");
  if ((s.permits ?? []).some((x) => x.kind === "prop" && x.dest === cc)) return tr("You have an application waiting.");
  if (s.savings < pm.fee) return tr("The fees are {{v}}; your account has {{h}}.", { v: fmt$(pm.fee), h: fmt$(s.savings) });
  const days = Math.round(rng(s).range(pm.days[0], pm.days[1]));
  if (pm.fee) personal(s, -pm.fee, `${pm.name} (${CNAME[cc] ?? cc})`);
  (s.permits ??= []).push({
    id: uid(s, "bp"),
    kind: "prop",
    name: s.people.find((p) => p.founder)?.name ?? "You",
    pid: "me",
    cc: citizenship(s),
    dest: cc,
    route: "buy",
    routeName: pm.name,
    start: s.day,
    ready: s.day + days,
    refuse: pm.refuse,
    fee: pm.fee,
  });
  permitReceived(s, s.permits[s.permits.length - 1]); // [#104]
  return tr("Applied for the {{route}}: a decision in about {{d}} days.", { route: tr(pm.name), d: days });
}
export function decideBuyPermit(s: GameState, pm: NonNullable<GameState["permits"]>[number], ok: boolean) {
  const country = CNAME[pm.dest] ?? pm.dest,
    route = { key: pm.routeName };
  logPermit(s, pm, ok); // [#104]
  if (!ok) {
    feed(
      s,
      "bad",
      feedMsg("Your permit to buy in {{country}} was refused", { country }),
      feedMsg("The {{route}} was turned down. The fees aren't refunded; you can apply again from Countries.", { route }),
      undefined,
      permitOffice(pm),
    );
    return;
  }
  (s.buyPermits ??= {})[pm.dest] = s.day + 365;
  feed(
    s,
    "good",
    feedMsg("Your permit to buy in {{country}} came through", { country }),
    feedMsg("{{route}}: you can buy a home there in the next 12 months.", { route }),
    undefined,
    permitOffice(pm),
  );
}

/** names of every rule and permit, for the language files */
export const buyRuleLabels = () => [
  tr("Interior Ministry permit to buy property (Act of 24 March 1920)"),
  tr("County government office permit"),
  tr("Ministry of Justice approval (reciprocity)"),
  tr("Permission to buy (Acquisition of Real Property Act)"),
  tr("Ministry of Justice permission to buy"),
  tr("AIP permit (Cap. 246)"),
  tr("Acquisition of Immovable Property (AIP) permit"),
  tr("Lex Koller: no homes for people living abroad"),
  tr("Permit for foreigners (land and houses)"),
  tr("Permit for non-EU citizens (land and houses)"),
  tr("Permit for second homes (EU transition)"),
  tr("Permit for foreigners"),
  tr("Permit for non-EU citizens"),
  tr("No land for foreigners (Constitution art. 44)"),
  tr("Land only with a reciprocity treaty"),
  tr("EU citizens' land after seven years, unless resident (Law 312/2005)"),
  tr("No land for foreigners (Constitution art. 22)"),
  tr("Land only with a treaty"),
  tr("EU citizens' land after five years, unless resident"),
  tr("Approval for foreigners (reciprocity)"),
  tr("Approval for non-EU citizens (reciprocity)"),
  tr("Land transaction approval for non-EU citizens"),
  tr("Land transaction approval (Grundverkehrsgesetz)"),
  tr("Prohibition on the Purchase of Residential Property by Non-Canadians Act"),
  tr("BC additional property transfer tax for foreign buyers"),
  tr("Ontario Non-Resident Speculation Tax"),
  tr("Overseas Investment Amendment Act 2018: no homes for overseas buyers"),
  tr("FIRB approval for foreign buyers"),
  tr("FIRB approval (Foreign Acquisitions and Takeovers Act)"),
  tr("Ban on foreign purchases of established homes"),
  tr("No landed homes for foreigners (Residential Property Act)"),
  tr("Additional Buyer's Stamp Duty for foreigners"),
  tr("Buyer's Stamp Duty"),
  tr("Stamp Duty Land Tax non-resident surcharge"),
  tr("No land for foreigners (Land Code); condos within the foreign quota"),
  tr("No land for foreigners (Constitution art. XII); condos allowed"),
  tr("No land ownership for foreigners (Basic Agrarian Law)"),
  tr("No homes for foreigners"),
  tr("Flats only for foreigners (Housing Law 2014)"),
  tr("No homes for foreigners living abroad (FEMA)"),
  tr("Foreigners must live and work there (Circular 171)"),
  tr("No freehold for foreigners before the 2002 freehold zones"),
];
