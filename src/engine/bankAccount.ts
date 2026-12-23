// [#98] Your account number as your bank prints it. IBAN (ISO 13616) with real check digits: move the country code and
// "00" to the end, letters become numbers (A = 10 … Z = 35), and the check digits are 98 − (that number mod 97)
// (ISO 7064 MOD 97-10). Banks printed IBANs on statements from 2003 (EU Regulation 2560/2001); before that, and in
// countries without IBAN, the national account number. The digits are made up, from your game's seed.
import type { GameState } from "./types";
import { fnv } from "./rng";
import { year } from "./core";

/** national account (BBAN) layout per country: L = letter, 9 = digit (lengths from the SWIFT IBAN registry) */
const BBAN: Record<string, string> = {
  ES: "99999999999999999999",
  DE: "999999999999999999",
  FR: "99999999999999999999999",
  IT: "L9999999999999999999999",
  PT: "999999999999999999999",
  NL: "LLLL9999999999",
  BE: "999999999999",
  AT: "9999999999999999",
  IE: "LLLL99999999999999",
  GB: "LLLL99999999999999",
  PL: "999999999999999999999999",
  RO: "LLLL9999999999999999",
  EE: "9999999999999999",
  CH: "99999999999999999",
  SE: "99999999999999999999",
  DK: "99999999999999",
  FI: "99999999999999",
  NO: "99999999999",
  CZ: "99999999999999999999",
  HU: "999999999999999999999999",
  GR: "999999999999999999999999999",
  LU: "9999999999999999",
  TR: "99999999999999999999999",
  UA: "999999999999999999999999999",
  BG: "LLLL99999999999999",
  HR: "9999999999999999999",
};
const mod97 = (num: string) => {
  let r = 0;
  for (const ch of num) r = (r * 10 + Number(ch)) % 97;
  return r;
};
const toDigits = (x: string) => [...x.toUpperCase()].map((c) => (/[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c)).join("");
/** ISO 13616 check digits */
export function ibanCheck(cc: string, bban: string) {
  return String(98 - mod97(toDigits(bban + cc + "00"))).padStart(2, "0");
}
export const isValidIban = (iban: string) => mod97(toDigits(iban.slice(4) + iban.slice(0, 4))) === 1;
const group = (x: string) => x.replace(/(.{4})/g, "$1 ").trim();

/** your personal account's number: "IBAN ES12 2100 …" or a national number */
export function accountNumber(s: GameState, cc: string, bank: { id: string; n: string }): { label: string; value: string } {
  let h = fnv(`${s.seed}:${bank.id}`);
  const next = () => (h = (Math.imul(h, 1103515245) + 12345) >>> 0);
  const letters = (bank.n.replace(/[^A-Za-z]/g, "").toUpperCase() + "BANK").slice(0, 4);
  const layout = BBAN[cc];
  if (!layout) {
    const n = Array.from({ length: 10 }, () => String(next() % 10)).join("");
    return { label: "Account", value: n.replace(/(\d{3})(\d{3})(\d{4})/, "$1-$2-$3") };
  }
  let li = 0;
  const bban = [...layout].map((c) => (c === "L" ? letters[li++ % 4] : String(next() % 10))).join("");
  if (year(s) < 2003) return { label: "Account", value: group(bban) };
  const iban = cc + ibanCheck(cc, bban) + bban;
  return { label: "IBAN", value: group(iban) };
}
