import { feedMsg, type FeedMessage } from "../i18n/messages";
// The economy around you: Spain's real GDP growth by year drives demand for client work, jobs and credit,
// and dated headlines mark the eras (dot-com, euro coins, iPhone, Lehman, COVID, ChatGPT).
import type { GameState } from "./types";
import { dateOf, feed, year } from "./core";

/** Real GDP growth, Spain, % (INE / World Bank). */
export const GDP: Record<number, number> = {
  1996: 2.7,
  1997: 3.7,
  1998: 4.5,
  1999: 4.7,
  2000: 5.1,
  2001: 4.0,
  2002: 2.9,
  2003: 3.2,
  2004: 3.2,
  2005: 3.7,
  2006: 4.1,
  2007: 3.6,
  2008: 0.9,
  2009: -3.8,
  2010: 0.2,
  2011: -0.8,
  2012: -3.0,
  2013: -1.4,
  2014: 1.4,
  2015: 3.8,
  2016: 3.0,
  2017: 3.0,
  2018: 2.3,
  2019: 2.0,
  2020: -11.2,
  2021: 6.4,
  2022: 6.2,
  2023: 2.7,
  2024: 3.2,
  2025: 2.8,
};
/** Tech-sector sentiment on top of GDP: the dot-com bust hit software harder than the economy. */
export const TECH: Record<number, number> = {
  1999: 0.15,
  2000: 0.2,
  2001: -0.3,
  2002: -0.25,
  2003: -0.1,
  2020: 0.25,
  2021: 0.2,
  2022: -0.1,
  2023: -0.1,
};
export const gdpAt = (y: number) => GDP[Math.max(1996, Math.min(2025, y))];
/** [M52] demand index = e^(0.06·(g − 2.5)) × (1 + tech sentiment). An elasticity of business spending to growth (Okun 1962). */
export const demand = (s: GameState) => {
  const y = year(s);
  return Math.exp(0.06 * (gdpAt(y) - 2.5)) * (1 + (TECH[y] ?? 0));
};

export const NEWS: [string, FeedMessage, FeedMessage][] = [
  ["1999-01-01", feedMsg("The euro is born"), feedMsg("Prices are still in pesetas, but banks now count in euros. Coins arrive in 2002.")],
  ["2000-03-10", feedMsg("The Nasdaq peaks above 5,000"), feedMsg("Investors throw money at anything ending in .com. It won't last.")],
  ["2001-04-01", feedMsg("The dot-com bubble has burst"), feedMsg("Clients cut budgets: fewer gigs for a couple of years.")],
  ["2002-01-01", feedMsg("Euro coins and notes arrive"), feedMsg("Goodbye, peseta.")],
  ["2004-02-04", feedMsg("A social network launches at Harvard"), feedMsg("Community sites are about to get very popular.")],
  [
    "2004-05-01",
    feedMsg("Ten countries join the EU"),
    feedMsg(
      "Poland, the Czech Republic, Hungary, Slovakia, Slovenia, Estonia, Latvia, Lithuania, Cyprus and Malta. Most members keep work permits for the eight Central European ones for a few years: the UK, Ireland and Sweden open straight away, Spain in 2006, Germany and Austria in 2011.",
    ),
  ],
  [
    "2007-01-01",
    feedMsg("Bulgaria and Romania join the EU"),
    feedMsg(
      "Their citizens still need work permits in much of the EU for now: Spain lifts the requirement in 2009, Germany, France and the UK in 2014.",
    ),
  ],
  ["2007-06-29", feedMsg("Apple releases the iPhone"), feedMsg("The web just moved into everyone's pocket.")],
  ["2008-07-10", feedMsg("The App Store opens"), feedMsg("Mobile apps are now a market.")],
  ["2008-09-15", feedMsg("Lehman Brothers collapses"), feedMsg("Credit freezes. Banks lend less, clients spend less.")],
  [
    "2013-07-01",
    feedMsg("Croatia joins the EU"),
    feedMsg("Most members let Croatians work without a permit at once; Spain, Germany and France from 2015, Austria from 2020."),
  ],
  ["2012-07-26", feedMsg('"Whatever it takes"'), feedMsg("The ECB steps in. Spain's recession is near its bottom.")],
  [
    "2020-03-14",
    feedMsg("Spain goes into lockdown"),
    feedMsg("Everyone works from home. Consumer apps boom; many clients freeze spending."),
  ],
  [
    "2020-01-31",
    feedMsg("The UK leaves the EU"),
    feedMsg(
      "Free movement goes on until the end of the year. From 1 January 2021 EU citizens need a Skilled Worker visa to work in the UK, and Britons need permits in the EU (Ireland stays open both ways).",
    ),
  ],
  ["2022-11-30", feedMsg("ChatGPT is released"), feedMsg("AI products are suddenly what everyone wants.")],
];
export function macroTick(s: GameState) {
  const d = dateOf(s),
    k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  for (const [day, t, x] of NEWS) if (day === k) feed(s, "", t, x);
  if (d.getMonth() === 0 && d.getDate() === 2) {
    const g = gdpAt(d.getFullYear());
    feed(
      s,
      g < 0 ? "bad" : "",
      feedMsg("The economy in {{v0}}: {{v1}}{{v2}}%", { v0: d.getFullYear(), v1: g > 0 ? "+" : "", v2: g.toFixed(1) }),
      g < 0
        ? feedMsg("Recession. Expect fewer gigs and tougher banks.")
        : g > 4
          ? feedMsg("Booming. Clients are spending.")
          : feedMsg("Steady growth."),
    );
  }
}
