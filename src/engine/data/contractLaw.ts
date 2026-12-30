// [#166] Local name of an employment contract and the statute behind it, by country and year.
// Names follow each country's own labour law, as an employment contract would carry them:
// ES Estatuto de los Trabajadores (RDL 1/1995) arts. 11 and 15 · DE BGB §§611 ff. and TzBfG (2001) · FR Code du travail
// (CDI/CDD, stage) · IT Codice civile and D.Lgs 81/2015 · PT Código do Trabalho · GB Employment Rights Act 1996 ·
// US at-will employment (state law) · and the local codes in the other game countries.
import { tr } from "../../i18n/core";

export interface ContractType {
  /** the contract's own name in its country (a local legal term; shown with its language) */
  name: string;
  /** the statute that governs it */
  law: string;
  /** language of the local names, for lang="" */
  lang?: string;
}
interface Local {
  name: string;
  intern: string;
  law: (y: number) => string;
  lang: string;
}
const C: Record<string, Local> = {
  ES: { name: "Contrato indefinido", intern: "Contrato de prácticas", law: () => "Estatuto de los Trabajadores", lang: "es" },
  PT: {
    name: "Contrato sem termo",
    intern: "Contrato de estágio",
    law: (y) => (y >= 2004 ? "Código do Trabalho" : "Regime do contrato individual de trabalho"),
    lang: "pt",
  },
  DE: {
    name: "Unbefristeter Arbeitsvertrag",
    intern: "Praktikumsvertrag",
    law: (y) => (y >= 2001 ? "BGB · TzBfG" : "BGB"),
    lang: "de",
  },
  FR: {
    name: "Contrat à durée indéterminée (CDI)",
    intern: "Convention de stage",
    law: () => "Code du travail",
    lang: "fr",
  },
  IT: {
    name: "Contratto a tempo indeterminato",
    intern: "Tirocinio",
    law: (y) => (y >= 2015 ? "Codice civile · D.Lgs 81/2015" : "Codice civile"),
    lang: "it",
  },
  GB: {
    name: "Permanent employment contract",
    intern: "Internship agreement",
    law: () => "Employment Rights Act 1996",
    lang: "en",
  },
  US: { name: "At-will employment", intern: "Internship agreement", law: () => "State employment law", lang: "en" },
  PL: {
    name: "Umowa o pracę na czas nieokreślony",
    intern: "Umowa o praktykę",
    law: () => "Kodeks pracy",
    lang: "pl",
  },
  EE: { name: "Tähtajatu tööleping", intern: "Praktikaleping", law: () => "Töölepingu seadus", lang: "et" },
  UA: {
    name: "Безстроковий трудовий договір",
    intern: "Угода про стажування",
    law: () => "Кодекс законів про працю",
    lang: "uk",
  },
  RO: {
    name: "Contract individual de muncă pe durată nedeterminată",
    intern: "Convenție de practică",
    law: () => "Codul muncii",
    lang: "ro",
  },
  IN: {
    name: "Permanent employment contract",
    intern: "Internship agreement",
    law: () => "Industrial Disputes Act 1947",
    lang: "en",
  },
  MX: {
    name: "Contrato por tiempo indeterminado",
    intern: "Convenio de prácticas",
    law: () => "Ley Federal del Trabajo",
    lang: "es",
  },
  AR: {
    name: "Contrato por tiempo indeterminado",
    intern: "Acuerdo de pasantía",
    law: () => "Ley de Contrato de Trabajo",
    lang: "es",
  },
  BR: { name: "Contrato por prazo indeterminado", intern: "Termo de estágio", law: () => "CLT", lang: "pt" },
  NG: { name: "Employment contract", intern: "Internship agreement", law: () => "Labour Act", lang: "en" },
  NL: {
    name: "Arbeidsovereenkomst voor onbepaalde tijd",
    intern: "Stageovereenkomst",
    law: () => "Burgerlijk Wetboek 7",
    lang: "nl",
  },
  BE: {
    name: "Contrat de travail à durée indéterminée",
    intern: "Convention de stage",
    law: () => "Loi du 3 juillet 1978",
    lang: "fr",
  },
  AT: { name: "Unbefristeter Arbeitsvertrag", intern: "Praktikumsvertrag", law: () => "Angestelltengesetz", lang: "de" },
  SE: { name: "Tillsvidareanställning", intern: "Praktikantavtal", law: () => "Lagen om anställningsskydd", lang: "sv" },
  DK: { name: "Fastansættelse", intern: "Praktikantaftale", law: () => "Funktionærloven", lang: "da" },
  FI: {
    name: "Toistaiseksi voimassa oleva työsopimus",
    intern: "Harjoittelusopimus",
    law: () => "Työsopimuslaki",
    lang: "fi",
  },
  CZ: { name: "Pracovní smlouva na dobu neurčitou", intern: "Dohoda o praxi", law: () => "Zákoník práce", lang: "cs" },
  HU: {
    name: "Határozatlan idejű munkaszerződés",
    intern: "Gyakornoki szerződés",
    law: () => "Munka Törvénykönyve",
    lang: "hu",
  },
};

/** The local contract name and governing statute for a job in `cc` in year `y` (permanent or internship). */
export function contractType(cc: string, y: number, intern: boolean): ContractType {
  const c = C[cc];
  if (!c)
    return {
      name: intern ? tr("Internship contract") : tr("Open-ended contract"),
      law: tr("Local employment law"),
    };
  return { name: intern ? c.intern : c.name, law: c.law(y), lang: c.lang };
}
