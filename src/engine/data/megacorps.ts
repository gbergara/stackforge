// [M112] The world's software giants: fictional companies whose revenue follows the arcs of real industry archetypes
// (an office-software platform, an IT-services conglomerate, enterprise databases and ERP, a 1998 search start-up,
// an online retailer turned cloud, a 2004 social network, Indian IT outsourcing, a Japanese games house, a CRM SaaS
// pioneer, a Chinese internet platform, an AI lab). Revenue in € billions a year by year, interpolated; growth shapes
// follow the public annual reports of each archetype, names and details are invented.
import type { CategoryId } from "./categories";

export interface Mega {
  id: string; name: string; cc: string; city: string; founded: number; what: string;
  /** [year, revenue € B] */ arc: [number, number][];
  /** revenue per employee, € thousands */ rpe: number;
  /** game markets it enters, and when */ enters: [CategoryId, number][];
}

export const MEGAS: Mega[] = [
  { id: "m-vantor", name: "Vantor Systems", cc: "US", city: "Seattle", founded: 1975, what: "Operating systems, office suites, later cloud and AI",
    arc: [[1998, 14], [2000, 21], [2003, 30], [2006, 40], [2009, 52], [2012, 66], [2015, 85], [2018, 100], [2020, 130], [2022, 180], [2024, 225], [2026, 260]], rpe: 520,
    enters: [["desktop", 1998], ["game", 2001], ["api", 2010], ["mobile", 2010], ["saas", 2011], ["ai", 2023]] },
  { id: "m-halcyon", name: "Halcyon Business Machines", cc: "US", city: "New York", founded: 1911, what: "IT services, mainframes and enterprise software",
    arc: [[1998, 75], [2001, 80], [2005, 82], [2008, 95], [2011, 98], [2014, 85], [2017, 72], [2020, 66], [2024, 58], [2026, 57]], rpe: 260,
    enters: [["saas", 2010], ["ai", 2016]] },
  { id: "m-oriel", name: "Oriel Data", cc: "US", city: "San Francisco", founded: 1977, what: "Databases and enterprise applications",
    arc: [[1998, 8], [2001, 10], [2005, 12], [2008, 22], [2011, 33], [2015, 35], [2019, 37], [2022, 40], [2024, 50], [2026, 56]], rpe: 300,
    enters: [["saas", 2006], ["api", 2016]] },
  { id: "m-kessler", name: "Kessler AG", cc: "DE", city: "Frankfurt", founded: 1972, what: "Enterprise resource planning",
    arc: [[1998, 5], [2001, 7], [2005, 8.5], [2008, 11.5], [2011, 14], [2015, 20], [2019, 27], [2022, 30], [2024, 34], [2026, 36]], rpe: 290,
    enters: [["saas", 2008]] },
  { id: "m-quarry", name: "Quarry", cc: "US", city: "San Francisco", founded: 1998, what: "Web search and advertising, then mobile and AI",
    arc: [[1998, 0.0003], [1999, 0.002], [2000, 0.02], [2001, 0.08], [2002, 0.4], [2003, 1.4], [2004, 3], [2006, 9], [2008, 18], [2010, 25], [2012, 42], [2015, 68], [2018, 125], [2020, 160], [2022, 250], [2024, 300], [2026, 340]], rpe: 1250,
    enters: [["website", 2000], ["saas", 2007], ["mobile", 2009], ["api", 2008], ["ai", 2023]] },
  { id: "m-amber", name: "Amberline", cc: "US", city: "Seattle", founded: 1994, what: "Online retail turned cloud computing",
    arc: [[1998, 0.6], [2000, 2.5], [2002, 3.5], [2005, 7.5], [2008, 17], [2011, 42], [2014, 80], [2017, 160], [2020, 330], [2022, 480], [2024, 590], [2026, 650]], rpe: 400,
    enters: [["shop", 1999], ["api", 2006], ["ai", 2024]] },
  { id: "m-friendly", name: "Hivemind", cc: "US", city: "San Francisco", founded: 2004, what: "Social network, messaging, ads",
    arc: [[2004, 0.0004], [2006, 0.05], [2008, 0.27], [2010, 1.6], [2012, 4.5], [2014, 11], [2016, 25], [2018, 50], [2020, 77], [2022, 110], [2024, 150], [2026, 170]], rpe: 1500,
    enters: [["community", 2005], ["mobile", 2012], ["ai", 2023]] },
  { id: "m-tatva", name: "Tatva Consulting", cc: "IN", city: "Bangalore", founded: 1968, what: "IT services and outsourcing",
    arc: [[1998, 0.6], [2001, 1], [2005, 2.2], [2008, 5], [2011, 8], [2015, 15], [2019, 20], [2022, 25], [2024, 28], [2026, 30]], rpe: 45,
    enters: [] },
  { id: "m-ryoko", name: "Ryoko Interactive", cc: "JP", city: "Tokyo", founded: 1983, what: "Video games and consoles",
    arc: [[1998, 4], [2002, 4.5], [2006, 6], [2009, 13], [2012, 5], [2015, 5], [2018, 10], [2021, 13], [2024, 11], [2026, 12]], rpe: 1600,
    enters: [["game", 1998], ["mobile", 2016]] },
  { id: "m-cumulus", name: "Cumulus", cc: "US", city: "San Francisco", founded: 1999, what: "Customer-management software as a service",
    arc: [[1999, 0.0005], [2001, 0.02], [2003, 0.1], [2005, 0.3], [2008, 1], [2011, 2.2], [2014, 5.4], [2017, 10], [2020, 17], [2022, 26], [2024, 33], [2026, 38]], rpe: 450,
    enters: [["saas", 2001], ["api", 2012]] },
  { id: "m-panlong", name: "Panlong Holdings", cc: "CN", city: "Shenzhen", founded: 1998, what: "Messaging, games and payments",
    arc: [[1998, 0.0001], [2001, 0.006], [2004, 0.12], [2007, 0.4], [2010, 2], [2013, 9], [2016, 22], [2019, 50], [2021, 72], [2024, 85], [2026, 95]], rpe: 800,
    enters: [["community", 2003], ["game", 2009], ["mobile", 2011]] },
  { id: "m-lyre", name: "Lyrebird Labs", cc: "US", city: "San Francisco", founded: 2015, what: "Artificial intelligence research and assistants",
    arc: [[2015, 0.00001], [2019, 0.003], [2021, 0.03], [2022, 0.04], [2023, 1], [2024, 3.5], [2025, 10], [2026, 18]], rpe: 2500,
    enters: [["ai", 2023], ["api", 2023]] },
];

/** A giant's trend revenue (€) this year: log-linear between arc points; 0 before it exists. */
export function megaTrend(m: Mega, yf: number): number {
  if (yf < m.founded) return 0;
  const a = m.arc;
  if (yf <= a[0][0]) return a[0][1] * 1e9 * Math.min(1, Math.max(0.05, yf - m.founded + 1) / Math.max(1, a[0][0] - m.founded + 1));
  for (let i = 1; i < a.length; i++) if (yf < a[i][0]) { const [x0, v0] = a[i - 1], [x1, v1] = a[i], t = (yf - x0) / (x1 - x0); return Math.exp(Math.log(v0) + (Math.log(v1) - Math.log(v0)) * t) * 1e9; }
  const [xl, vl] = a[a.length - 1], [xp, vp] = a[a.length - 2];
  return vl * 1e9 * Math.pow(vl / vp, Math.min(4, (yf - xl) / (xl - xp)) * 0.5); // beyond the arc: half the last growth rate
}
