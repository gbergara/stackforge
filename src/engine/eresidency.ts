// [M148] Estonia's e-Residency (fixes #17): a digital ID for non-residents, from 1 December 2014, that lets you found
// and run an Estonian company (OÜ) online. Fees: the state fee (€50 at launch, €100 from 2017, €120 from 2021, €150
// from 2024), about 30 days to process, then the card is collected at an Estonian embassy. An e-resident company needs
// a contact person and legal address in Estonia (a service, ≈€200 a year). What it doesn't do: make you tax-resident
// in Estonia. A company is taxed where it's effectively managed (OECD Model Tax Convention art. 4(3); Spain: Ley
// 27/2014 del Impuesto sobre Sociedades art. 8), so an OÜ run from your flat in Spain pays Spanish corporate tax.
import type { GameState } from "./types";
import { dateOf, year } from "./core";
import { hqCountry } from "./ledger";

const LAUNCH = new Date(Date.UTC(2014, 11, 1));
const FEE: [number, number][] = [
  [2014, 50],
  [2017, 100],
  [2021, 120],
  [2024, 150],
];
export const eresFee = (s: GameState) => FEE.reduce((v, [y, f]) => (year(s) >= y ? f : v), FEE[0][1]);
/** contact person + legal address service, € a year (typical service-provider packages) */
export const ADDRESS_FEE = 200;
export const eresOpen = (s: GameState) => +dateOf(s) >= +LAUNCH;
export const eresReady = (s: GameState) => !!s.eres && s.day >= s.eres.ready;
/** Is the company registered somewhere other than where it's run (and so taxed)? */
export const taxHome = (s: GameState) => hqCountry(s);
export const runAbroad = (s: GameState) => !!s.company?.cc && s.company.cc !== hqCountry(s);
