// [#23] Self-employed social contributions by country and year, as a sole trader, on the pay you take (€/yr, 2024 euros,
// moved to other years like income tax, see dzygar/game/src/living.rs). Spain's RETA is in unregistered.rs (minimum base, flat rate).
// Sources: Portugal Código Contributivo arts. 162–168 (21.4% on 70% of income from 2019, 29.6% before); France
// micro-entrepreneur regime (LME 2008, from 2009; URSSAF rates) and the TNS regime before; Germany SGB V §5 (health
// insurance mandatory for all from 2009), GKV minimum assessment; Italy INPS Gestione Separata (L. 335/1995) rates;
// UK HMRC Class 2 and Class 4 NIC (Class 4 6% from April 2024); Ireland PRSI Class S; Netherlands Zvw income-related
// contribution; Poland ZUS, preferential contributions (2005) and "ulga na start" (2018), health contribution
// reform (Polski Ład 2022); Estonia Social Tax Act (FIE: 33% with a minimum-wage floor); US IRC §1401 SE tax;
// Ukraine Tax Code ch. 1 sec. XIV (simplified "single tax"), ESV law 2464-VI, military levy for FOP from 2025.
import type { SsBand } from "./pit";

export interface SelfEmp {
  from: number;
  name: string;
  /** contribution bands on the yearly pay you take */ bands: SsBand[];
  /** floor, €/month */ min: number;
  /** cheaper start for new registrants: months at a fixed fee (€/month) */ start?: { months: number; fee: number };
}
const B = (rate: number, to = Infinity, from = 0): SsBand => ({ from, to, rate });
export const SELF: Record<string, SelfEmp[]> = {
  PT: [
    { from: 1996, name: "Segurança Social (independentes)", bands: [B(0.296 * 0.7)], min: 20, start: { months: 12, fee: 0 } },
    { from: 2019, name: "Segurança Social (independentes)", bands: [B(0.214 * 0.7)], min: 20, start: { months: 12, fee: 0 } },
  ],
  FR: [
    { from: 1996, name: "TNS contributions (RSI)", bands: [B(0.45)], min: 90 },
    { from: 2009, name: "Micro-entrepreneur contributions", bands: [B(0.22)], min: 0 },
  ],
  DE: [{ from: 1996, name: "Statutory health and care insurance", bands: [B(0.197, 62100)], min: 230 }],
  IT: [
    { from: 1996, name: "INPS Gestione Separata", bands: [B(0.12)], min: 0 },
    { from: 2007, name: "INPS Gestione Separata", bands: [B(0.23)], min: 0 },
    { from: 2012, name: "INPS Gestione Separata", bands: [B(0.27)], min: 0 },
    { from: 2018, name: "INPS Gestione Separata", bands: [B(0.2572)], min: 0 },
    { from: 2022, name: "INPS Gestione Separata", bands: [B(0.2607)], min: 0 },
  ],
  GB: [
    { from: 1996, name: "Class 2 and Class 4 National Insurance", bands: [B(0.06, 58800, 14700)], min: 15 },
    { from: 2003, name: "Class 2 and Class 4 National Insurance", bands: [B(0.08, 58800, 14700), B(0.01, Infinity, 58800)], min: 15 },
    { from: 2011, name: "Class 2 and Class 4 National Insurance", bands: [B(0.09, 58800, 14700), B(0.02, Infinity, 58800)], min: 15 },
    { from: 2024, name: "Class 4 National Insurance", bands: [B(0.06, 58800, 14700), B(0.02, Infinity, 58800)], min: 0 },
  ],
  IE: [{ from: 1996, name: "PRSI Class S", bands: [B(0.04)], min: 42 }],
  NL: [{ from: 2006, name: "Zvw income-related contribution", bands: [B(0.0532, 71628)], min: 0 }],
  PL: [
    { from: 1996, name: "ZUS", bands: [], min: 370 },
    { from: 2005, name: "ZUS", bands: [], min: 370, start: { months: 24, fee: 90 } },
    { from: 2018, name: "ZUS", bands: [], min: 370, start: { months: 30, fee: 72 } }, // 6 months free, then 24 preferential
    { from: 2022, name: "ZUS and health contribution", bands: [B(0.09)], min: 370, start: { months: 30, fee: 72 } },
  ],
  EE: [{ from: 1996, name: "FIE social tax", bands: [B(0.33)], min: 270 }],
  US: [{ from: 1996, name: "Self-employment tax", bands: [B(0.153 * 0.9235, 155800), B(0.029 * 0.9235)], min: 0 }],
  UA: [
    { from: 1996, name: "Social contributions", bands: [B(0.3)], min: 20 },
    { from: 1999, name: "Single tax and ESV (FOP)", bands: [B(0.05)], min: 36 },
    { from: 2025, name: "Single tax, ESV and military levy (FOP)", bands: [B(0.06)], min: 36 },
  ],
};
