// [#160] Internships: default length and the legal caps on extracurricular internships where a country sets one.
// Spain: RD 592/2014 (prácticas extracurriculares) up to six months; France: Code de l'éducation L124-5 (stage) up to six months.
export const INTERN_DEFAULT_DAYS = 120; // four months, a typical curricular/summer internship
const CAPS: Record<string, { days: number; law: string }> = {
  ES: { days: 182, law: "RD 592/2014: prácticas extracurriculares up to 6 months" },
  FR: { days: 182, law: "Code de l'éducation L124-5: stage up to 6 months" },
};
/** Longest internship allowed where it is worked: the default, or the country's legal cap when that is shorter. */
export const internDays = (cc: string) => Math.min(INTERN_DEFAULT_DAYS, CAPS[cc]?.days ?? INTERN_DEFAULT_DAYS);
/** The legal maximum in days for that country, or undefined when there is no cap in the game's data. */
export const internMaxDays = (cc: string) => CAPS[cc]?.days;
export const internLaw = (cc: string) => CAPS[cc]?.law;
/** The internship's length in months, as shown when you hire. */
export const internMonths = (cc: string) => Math.max(1, Math.round(internDays(cc) / 30));
