// [M141] The company record: where and how your business was registered, as the country's own registry would
// record it. Pure data from the state: the legal form under its local name, the registry, the founding document,
// minimum share capital for that year (in the currency of the time), the activity code and a company ID made with
// the country's real check-digit rule. Sources are listed in docs.ts ("registry").
import type { GameState } from "./types";
import { fnv } from "./rng";
import { year } from "./core";
import { tr } from "../i18n/core";
import { hqCountry } from "./ledger";
import { cityById, homeCityOf } from "./data/offices";

export type Form = "sole" | "llc" | "corp";
/** a value that changes on given years: [[fromYear, value], …] */
type By<T> = [number, T][];
const at = <T>(t: By<T>, y: number): T => t.reduce((v, [yr, x]) => (y >= yr ? x : v), t[0][1]);
/** share capital: amount, currency, and euros at the fixed conversion rate (for old currencies) */
export interface Capital {
  amt: number;
  cur: string;
  eur?: number;
}
interface Reg {
  /** local names of the three forms */
  forms: Record<Form, string>;
  /** the registry, and where; {city} is the registered office's city */
  registry: string;
  soleRegistry: string;
  /** the founding document's own name */
  deed: string;
  /** founding needs a notary (by year) */
  notary: By<boolean>;
  /** minimum share capital by year (null: no minimum) */
  cap: Record<"llc" | "corp", By<Capital | null>>;
  /** company ID */
  id: (h: number, f: Form) => string;
  /** activity classification by year */
  act: By<string>;
}
const d = (h: number, n: number) => String(h % 10 ** n).padStart(n, "0");
// Spain: CIF (letter by form + 7 digits + control digit, Orden 3 Jul 1998 / RD 1065/2007); DNI letter = number mod 23
const cif = (letter: string, h: number) => {
  const n = d(h, 7);
  let even = 0,
    odd = 0;
  for (let i = 0; i < 7; i++) {
    const x = +n[i];
    if (i % 2) even += x;
    else {
      const y = x * 2;
      odd += Math.floor(y / 10) + (y % 10);
    }
  }
  return `${letter}${n}${(10 - ((even + odd) % 10)) % 10}`;
};
const dni = (h: number) => {
  const n = 10000000 + (h % 89999999);
  return `${n}${"TRWAGMYFPDXBNJZSQVHLCKE"[n % 23]}`;
};
// France: SIREN = 8 digits + a Luhn check digit (INSEE)
const luhn = (s: string) => {
  let t = 0;
  [...s].reverse().forEach((c, i) => {
    let x = +c;
    if (i % 2 === 0) {
      x *= 2;
      if (x > 9) x -= 9;
    }
    t += x;
  });
  return String((10 - (t % 10)) % 10);
};
// Portugal: NIPC = 5 + 7 digits + a mod-11 check digit
const nipc = (h: number) => {
  const b = "5" + d(h, 7);
  const r = [...b].reduce((t, c, i) => t + +c * (9 - i), 0) % 11;
  return b + (r < 2 ? 0 : 11 - r);
};
const NACE: By<string> = [
  [1990, "NACE Rev.1 72.2 · Software consultancy and supply"],
  [2008, "NACE Rev.2 62.01 · Computer programming activities"],
];
const pts = (n: number): Capital => ({ amt: n, cur: "ESP", eur: Math.round((n / 166.386) * 100) / 100 });
export const REG: Record<string, Reg> = {
  ES: {
    forms: {
      sole: "Empresario individual (autónomo)",
      llc: "Sociedad de Responsabilidad Limitada (S.L.)",
      corp: "Sociedad Anónima (S.A.)",
    },
    registry: "Registro Mercantil de {city}",
    soleRegistry: "Censo de Empresarios (modelo 036) · Agencia Tributaria",
    deed: "Escritura de constitución",
    notary: [[1990, true]],
    // Ley 2/1995 (SRL): 500.000 pesetas; Ley de Sociedades de Capital 2010: €3,000; Ley 18/2022 «Crea y Crece»: €1. SA: 10 million pesetas; 2010: €60,000
    cap: {
      llc: [
        [1990, pts(500000)],
        [2002, { amt: 3005.06, cur: "EUR" }],
        [2010, { amt: 3000, cur: "EUR" }],
        [2022, { amt: 1, cur: "EUR" }],
      ],
      corp: [
        [1990, pts(10000000)],
        [2002, { amt: 60101.21, cur: "EUR" }],
        [2010, { amt: 60000, cur: "EUR" }],
      ],
    },
    id: (h, f) => (f === "sole" ? dni(h) : cif(f === "corp" ? "A" : "B", h)),
    act: [
      [1993, "CNAE-93 72.2 · Consulta y suministro de programas de informática"],
      [2009, "CNAE-2009 62.01 · Actividades de programación informática"],
    ],
  },
  EE: {
    forms: { sole: "FIE (füüsilisest isikust ettevõtja)", llc: "Osaühing (OÜ)", corp: "Aktsiaselts (AS)" },
    registry: "Äriregister (Commercial Register), {city}",
    soleRegistry: "Äriregister (Commercial Register)",
    deed: "Asutamisotsus",
    notary: [
      [1990, true],
      [2007, false],
    ],
    // Commercial Code 1995: OÜ 40,000 kroons, AS 400,000; euro from 2011: €2,500 and €25,000; OÜ €0.01 from 1 Feb 2023
    cap: {
      llc: [
        [1995, { amt: 40000, cur: "EEK", eur: 2556.46 }],
        [2011, { amt: 2500, cur: "EUR" }],
        [2023, { amt: 0.01, cur: "EUR" }],
      ],
      corp: [
        [1995, { amt: 400000, cur: "EEK", eur: 25564.59 }],
        [2011, { amt: 25000, cur: "EUR" }],
      ],
    },
    id: (h) => "1" + d(h, 7),
    act: [
      [1990, "EMTAK 72.2 · Software consultancy and supply"],
      [2008, "EMTAK 62011 · Computer programming"],
    ],
  },
  GB: {
    forms: { sole: "Sole trader", llc: "Private limited company (Ltd)", corp: "Public limited company (PLC)" },
    registry: "Companies House (England and Wales)",
    soleRegistry: "HM Revenue & Customs (self-assessment)",
    deed: "Certificate of Incorporation",
    notary: [[1990, false]],
    cap: { llc: [[1990, null]], corp: [[1990, { amt: 50000, cur: "GBP" }]] },
    id: (h) => "0" + d(h, 7),
    act: [
      [1992, "UK SIC 1992 72.20 · Software consultancy and supply"],
      [2008, "UK SIC 2007 62012 · Business and domestic software development"],
    ],
  },
  DE: {
    forms: { sole: "Einzelunternehmen", llc: "Gesellschaft mit beschränkter Haftung (GmbH)", corp: "Aktiengesellschaft (AG)" },
    registry: "Handelsregister, Amtsgericht {city}",
    soleRegistry: "Gewerbeamt (Gewerbeanmeldung)",
    deed: "Gesellschaftsvertrag",
    notary: [[1990, true]],
    // GmbHG: DM 50,000, from 2002 €25,000; AktG: DM 100,000, from 2002 €50,000
    cap: {
      llc: [
        [1990, { amt: 50000, cur: "DEM", eur: 25564.59 }],
        [2002, { amt: 25000, cur: "EUR" }],
      ],
      corp: [
        [1990, { amt: 100000, cur: "DEM", eur: 51129.19 }],
        [2002, { amt: 50000, cur: "EUR" }],
      ],
    },
    id: (h) => "HRB " + (10000 + (h % 89999)),
    act: [
      [1993, "WZ 93 72.2 · Softwarehäuser"],
      [2008, "WZ 2008 62.01 · Programmierungstätigkeiten"],
    ],
  },
  FR: {
    forms: { sole: "Entreprise individuelle", llc: "Société à responsabilité limitée (SARL)", corp: "Société anonyme (SA)" },
    registry: "Registre du commerce et des sociétés (RCS {city})",
    soleRegistry: "Centre de formalités des entreprises (URSSAF)",
    deed: "Statuts",
    notary: [[1990, false]],
    // SARL: 50,000 francs until the Loi Dutreil (2003): €1. SA: 250,000 francs, €37,000 from 2002
    cap: {
      llc: [
        [1990, { amt: 50000, cur: "FRF", eur: 7622.45 }],
        [2002, { amt: 7500, cur: "EUR" }],
        [2003, { amt: 1, cur: "EUR" }],
      ],
      corp: [
        [1990, { amt: 250000, cur: "FRF", eur: 38112.25 }],
        [2002, { amt: 37000, cur: "EUR" }],
      ],
    },
    id: (h) => {
      const b = d(h, 8);
      const s = b + luhn(b);
      return `${s.slice(0, 3)} ${s.slice(3, 6)} ${s.slice(6, 9)}`;
    },
    act: [
      [1993, "NAF 72.2Z · Édition de logiciels"],
      [2008, "NAF 62.01Z · Programmation informatique"],
    ],
  },
  IT: {
    forms: { sole: "Ditta individuale", llc: "Società a responsabilità limitata (S.r.l.)", corp: "Società per azioni (S.p.A.)" },
    registry: "Registro delle imprese, Camera di Commercio di {city}",
    soleRegistry: "Registro delle imprese (Camera di Commercio)",
    deed: "Atto costitutivo",
    notary: [[1990, true]],
    // Srl: 20 million lire, €10,000 (2004 reform), €1 (2013); SpA: 200 million lire, €120,000 (2004), €50,000 (2014)
    cap: {
      llc: [
        [1990, { amt: 20000000, cur: "ITL", eur: 10329.14 }],
        [2004, { amt: 10000, cur: "EUR" }],
        [2013, { amt: 1, cur: "EUR" }],
      ],
      corp: [
        [1990, { amt: 200000000, cur: "ITL", eur: 103291.38 }],
        [2004, { amt: 120000, cur: "EUR" }],
        [2014, { amt: 50000, cur: "EUR" }],
      ],
    },
    id: (h) => d(h, 11),
    act: [
      [1991, "ATECO 72.2 · Fornitura di software e consulenza"],
      [2008, "ATECO 62.01 · Produzione di software"],
    ],
  },
  PT: {
    forms: { sole: "Empresário em nome individual", llc: "Sociedade por quotas (Lda.)", corp: "Sociedade anónima (S.A.)" },
    registry: "Conservatória do Registo Comercial de {city}",
    soleRegistry: "Autoridade Tributária (início de atividade)",
    deed: "Pacto social",
    notary: [
      [1990, true],
      [2005, false],
    ],
    // Lda: 400,000 escudos, €5,000 from 2002, free (€1 per partner) from 2011; SA: €50,000
    cap: {
      llc: [
        [1990, { amt: 400000, cur: "PTE", eur: 1995.19 }],
        [2002, { amt: 5000, cur: "EUR" }],
        [2011, { amt: 1, cur: "EUR" }],
      ],
      corp: [
        [1990, { amt: 10000000, cur: "PTE", eur: 49879.79 }],
        [2002, { amt: 50000, cur: "EUR" }],
      ],
    },
    id: (h) => nipc(h),
    act: [
      [1993, "CAE Rev.2 72.2 · Consultoria e programação informática"],
      [2008, "CAE Rev.3 62010 · Programação informática"],
    ],
  },
  NL: {
    forms: { sole: "Eenmanszaak", llc: "Besloten vennootschap (B.V.)", corp: "Naamloze vennootschap (N.V.)" },
    registry: "Handelsregister, Kamer van Koophandel ({city})",
    soleRegistry: "Handelsregister, Kamer van Koophandel",
    deed: "Akte van oprichting",
    notary: [[1990, true]],
    // BV: 40,000 guilders, €18,000 from 2002, €0.01 with the Flex-BV law (Oct 2012); NV: 100,000 guilders, €45,000
    cap: {
      llc: [
        [1990, { amt: 40000, cur: "NLG", eur: 18151.21 }],
        [2002, { amt: 18000, cur: "EUR" }],
        [2012, { amt: 0.01, cur: "EUR" }],
      ],
      corp: [
        [1990, { amt: 100000, cur: "NLG", eur: 45378.02 }],
        [2002, { amt: 45000, cur: "EUR" }],
      ],
    },
    id: (h) => d(h, 8),
    act: [
      [1993, "SBI 72.2 · Softwareadvisering en -ontwikkeling"],
      [2008, "SBI 62.01 · Ontwikkelen van software"],
    ],
  },
  IE: {
    forms: { sole: "Sole trader", llc: "Private company limited by shares (Ltd)", corp: "Public limited company (PLC)" },
    registry: "Companies Registration Office (CRO), Dublin",
    soleRegistry: "Revenue Commissioners",
    deed: "Certificate of Incorporation",
    notary: [[1990, false]],
    cap: {
      llc: [[1990, null]],
      corp: [
        [1990, { amt: 30000, cur: "IEP", eur: 38092.14 }],
        [2002, { amt: 38092.14, cur: "EUR" }],
        [2015, { amt: 25000, cur: "EUR" }],
      ],
    },
    id: (h) => String(200000 + (h % 799999)),
    act: NACE,
  },
  US: {
    forms: { sole: "Sole proprietorship", llc: "Limited liability company (LLC)", corp: "Corporation (Inc.)" },
    registry: "Secretary of State, Division of Corporations",
    soleRegistry: "County clerk (doing-business-as filing)",
    deed: "Certificate of Incorporation",
    notary: [[1990, false]],
    cap: { llc: [[1990, null]], corp: [[1990, null]] },
    id: (h) => `${d(h, 2)}-${d(Math.floor(h / 100), 7)}`,
    act: [
      [1987, "SIC 7371 · Computer programming services"],
      [1997, "NAICS 541511 · Custom computer programming services"],
    ],
  },
};
export const GENERIC: Reg = {
  forms: { sole: "Sole trader", llc: "Limited company", corp: "Public limited company" },
  registry: "National companies register, {city}",
  soleRegistry: "Tax office",
  deed: "Articles of association",
  notary: [[1990, true]],
  cap: { llc: [[1990, null]], corp: [[1990, null]] },
  id: (h) => d(h, 8),
  act: [
    [1990, "ISIC Rev.3 7220 · Software consultancy and supply"],
    [2008, "ISIC Rev.4 6201 · Computer programming activities"],
  ],
};
export const hasRegistry = (cc: string) => cc in REG;

export interface CompanyRecord {
  name: string;
  cc: string;
  city: string;
  form: Form;
  formName: string;
  registry: string;
  deed: string;
  notary: boolean;
  id: string;
  day: number;
  yr: number;
  capital: Capital | null;
  activity: string;
  known: boolean;
  /** form changes: sole trader → limited company → corporation */
  hist: { day: number; form: Form; formName: string }[];
}
/** [M141] Where and how your business is registered. Null before you register. */
export function companyRecord(s: GameState): CompanyRecord | null {
  const c = s.company;
  if (!c) return null;
  const cc = c.cc ?? s.entities?.find((e) => e.kind === "hq")?.cc ?? hqCountry(s);
  const city = c.city ?? homeCityOf(s);
  const day = c.regDay ?? s.regDay ?? 0,
    yr = year(s, day),
    r = REG[cc] ?? GENERIC,
    form = c.form as Form;
  const hist = (c.hist?.length ? c.hist : [{ day, form }]).map((h) => ({ ...h, formName: r.forms[h.form] }));
  const formDay = hist[hist.length - 1].day,
    fy = year(s, formDay);
  const cityL = cityById(city)?.l ?? city;
  return {
    name: c.name,
    cc,
    city,
    form,
    formName: r.forms[form],
    known: cc in REG,
    registry: (form === "sole" ? r.soleRegistry : r.registry).replace("{city}", cityL),
    deed: form === "sole" ? tr("Registration as self-employed") : r.deed,
    notary: form !== "sole" && at(r.notary, fy),
    id: r.id(fnv(s.gameId + "|" + cc + "|" + c.name), form),
    day,
    yr,
    capital: form === "sole" ? null : at(r.cap[form], fy),
    activity: at(r.act, fy),
    hist,
  };
}
/** [M141] Remember where and when you registered, and each change of legal form (called by the register action). */
export function recordRegistration(s: GameState) {
  const c = s.company!;
  c.cc ??= hqCountry(s);
  c.city ??= homeCityOf(s);
  c.regDay ??= s.day;
  c.hist ??= [];
  if (c.hist[c.hist.length - 1]?.form !== c.form) c.hist.push({ day: s.day, form: c.form as Form });
}

/** [M145] what the incorporation steps need to know about a country's registry in a year */
export function regInfo(cc: string, form: Form, y: number, city: string) {
  const r = REG[cc] ?? GENERIC,
    cityL = cityById(city)?.l ?? city;
  return {
    known: cc in REG,
    registry: (form === "sole" ? r.soleRegistry : r.registry).replace("{city}", cityL),
    deed: r.deed,
    notary: form !== "sole" && at(r.notary, y),
    capital: form === "sole" ? null : at(r.cap[form], y),
    formName: r.forms[form],
  };
}
