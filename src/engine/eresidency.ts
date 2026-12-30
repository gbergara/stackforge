import { feedMsg } from "../i18n/messages";
// [M148] Estonia's e-Residency (fixes #17): a digital ID for non-residents, from 1 December 2014, that lets you found
// and run an Estonian company (OÜ) online. Fees: the state fee (€50 at launch, €100 from 2017, €120 from 2021, €150
// from 2024), about 30 days to process, then the card is collected at an Estonian embassy. An e-resident company needs
// a contact person and legal address in Estonia (a service, ≈€200 a year). What it doesn't do: make you tax-resident
// in Estonia. A company is taxed where it's effectively managed (OECD Model Tax Convention art. 4(3); Spain: Ley
// 27/2014 del Impuesto sobre Sociedades art. 8), so an OÜ run from your flat in Spain pays Spanish corporate tax.
import type { GameState } from "./types";
import { dateOf, feed, fmt$, year } from "./core";
import { tr } from "../i18n/core";
import { spend, hqCountry } from "./ledger";
import { personal } from "./life";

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

export function applyEres(s: GameState): string {
  if (!eresOpen(s)) return tr("Estonia's e-Residency opens on 1 December 2014.");
  if (s.eres) return eresReady(s) ? tr("You're already an e-resident.") : tr("Your application is being processed.");
  if (hqCountry(s) === "EE") return tr("You live in Estonia: you can register a company there directly.");
  const fee = eresFee(s);
  if (s.savings < fee) return tr("The state fee is {{v}}.", { v: fmt$(fee) });
  personal(s, -fee, "e-Residency state fee");
  s.eres = { applied: s.day, ready: s.day + 30 + 7 }; // ≈30 days processing, about a week to collect at the embassy
  return tr("Applied for e-Residency. The digital ID card should be ready to collect in about five weeks.");
}
/** daily: the card arrives; the yearly legal-address fee for an e-resident company */
export function eresTick(s: GameState) {
  if (s.eres && !s.eres.told && s.day >= s.eres.ready) {
    s.eres.told = true;
    feed(
      s,
      "good",
      feedMsg("Your e-Residency card is ready"),
      feedMsg(
        "You collected the digital ID card at the Estonian embassy. You can now register an Estonian company (OÜ) online, sign documents and bank remotely.",
      ),
      undefined,
      "e-Residency (Republic of Estonia)",
    );
  }
  const c = s.company;
  if (c?.cc === "EE" && hqCountry(s) !== "EE" && c.regDay != null && s.day > c.regDay && (s.day - c.regDay) % 365 === 0)
    spend(
      s,
      "Legal & admin|Legal address",
      Math.round(ADDRESS_FEE * Math.pow(1.025, year(s) - 2015)),
      "Contact person and legal address in Estonia",
    );
}
