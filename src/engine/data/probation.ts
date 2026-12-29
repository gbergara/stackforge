// Usual probation, in months (labour codes; ILO EPLex). A data module of its own so people.ts can use it without an import cycle.
export const PROBATION: Record<string, number> = {
  ES: 6,
  FR: 4,
  DE: 6,
  IT: 6,
  PT: 6,
  GB: 6,
  US: 3,
  NL: 2,
  PL: 3,
  UA: 3,
  IN: 6,
  BR: 3,
  MX: 1,
  AR: 6,
};
export const probation = (cc: string) => PROBATION[cc] ?? 3;
