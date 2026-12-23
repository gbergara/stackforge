// [#19] Post-employment non-compete law by country: the longest term courts accept, the share of pay the employer must
// pay during it (0 = none required), and how reliably courts enforce it (0–1, a game assumption from the case law).
// Spain: Estatuto de los Trabajadores art. 21.2 (2 years for technical staff, 6 months for others; "adequate
// compensation", courts accept about 30–50%). Germany: HGB §§74–75 (≤ 2 years, ≥ 50% of last pay or it's void).
// France: Cour de cassation, soc., 10 July 2002 (must be paid; 25–50% by collective agreement). Italy: Codice civile
// art. 2125 (≤ 3 years, 5 for executives; paid). Portugal: Código do Trabalho art. 136 (≤ 2 years, 3 for trust roles; paid).
// Netherlands: BW 7:653 (in writing; no pay required). Belgium: Loi relative aux contrats de travail art. 65 (≤ 12 months,
// ≥ 50%). Denmark: Ansættelsesklausulloven 2016 (≤ 12 months, ≥ 40%, 60% if unemployed). UK and Ireland: restraint of
// trade, enforceable only if reasonable (Herbert Morris v Saxelby, 1916). US: state law (California voids them, B&P §16600;
// most states enforce reasonable ones); the FTC's 2024 ban was set aside in Aug 2024. Canada: Shafron v KRG (2009 SCC 6);
// Ontario banned them on 25 Oct 2021.
export interface NcLaw {
  max: number;
  pay: number;
  enforce: number;
}
export const NC_LAW: Record<string, NcLaw> = {
  ES: { max: 24, pay: 0.4, enforce: 0.8 },
  DE: { max: 24, pay: 0.5, enforce: 0.9 },
  FR: { max: 24, pay: 0.3, enforce: 0.8 },
  IT: { max: 36, pay: 0.3, enforce: 0.75 },
  PT: { max: 24, pay: 0.4, enforce: 0.7 },
  NL: { max: 12, pay: 0, enforce: 0.6 },
  BE: { max: 12, pay: 0.5, enforce: 0.7 },
  DK: { max: 12, pay: 0.4, enforce: 0.7 },
  AT: { max: 12, pay: 0, enforce: 0.6 },
  GB: { max: 12, pay: 0, enforce: 0.5 },
  IE: { max: 12, pay: 0, enforce: 0.4 },
  US: { max: 12, pay: 0, enforce: 0.55 },
  CA: { max: 12, pay: 0, enforce: 0.3 },
};
export const NC_DEFAULT: NcLaw = { max: 12, pay: 0.5, enforce: 0.5 };
export const ncLaw = (cc: string): NcLaw => NC_LAW[cc] ?? NC_DEFAULT;
