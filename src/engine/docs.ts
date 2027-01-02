import { reliability } from "./reliability";
import { activityLabel } from "./activity";
import { tr } from "../i18n/core";
import { ranking, fmtRev, fmtRank, stageOf } from "./ranking";
import { budgetNow, budgetTotal } from "./budget";
import { backOffice } from "./hr";
// The Engine screen: every model the simulation uses, with formula, parameters, source and a live readout.
import type { GameState } from "./types";
import { rng, founder, fmt$ } from "./core";
import { CATS } from "./data/categories";
import { eraReadout, openings, product } from "./products";
import { lending } from "./finance";
import { clientWork } from "./clientWork";
import { personCard, staffRow } from "./people";
import { hiring } from "./jobMarket";
import { advisor } from "./advisor";
import { deskOf } from "./gear";
import { GDP } from "./macro";
import { life } from "./life";
import { chances } from "./career";
import { TOP_MGR } from "./data/people";
import { financeTier, forecast } from "./forecast";

export interface Doc {
  id: string;
  grp: string;
  name: string;
  drives: string;
  f: string;
  p: [string, string][];
  ref: string;
  live?: (s: GameState) => string;
  links?: [string, string][];
}
const first = (s: GameState) => s.products.find((p) => p.stage !== "dev");
const f2 = (x: number) => x.toFixed(2);

export const DOCS: Doc[] = [
  {
    id: "prng",
    grp: "Foundations",
    name: "xoshiro128** random generator",
    drives: "Every random outcome. Its 128-bit state is saved, so a loaded game continues the same stream.",
    f: "state (a,b,c,d) ← SplitMix32(seed)\nout = rotl(b·5, 7)·9;  t = b≪9\nc^=a; d^=b; b^=c; a^=d; c^=t; d = rotl(d,11)\nu = out / 2³²",
    p: [["period", "2¹²⁸ − 1"]],
    ref: "Blackman, D. & Vigna, S. (2021). Scrambled linear pseudorandom number generators. ACM TOMS 47(4). Steele, Lea & Flood (2014), SplitMix, OOPSLA.",
    live: (s) => `seed ${s.seed} · ${rng(s).draws.toLocaleString()} draws`,
  },
  {
    id: "bm",
    grp: "Foundations",
    name: "Box–Muller normal deviates",
    drives: "Applicant skill, daily output noise, feature sizes, tech debt per release",
    f: "z = √(−2 ln u₁)·cos(2π u₂);  x = μ + σz",
    p: [
      ["daily output", "N(1, 0.2)"],
      ["applicant skill", "N(level bar + 5 + channel, 7)"],
    ],
    ref: "Box, G. E. P. & Muller, M. E. (1958). Ann. Math. Statist. 29(2).",
  },
  {
    id: "poisson",
    grp: "Foundations",
    name: "Poisson counts (Knuth)",
    drives: "Offers, applicants, defects found, deals closed",
    f: "L = e^(−λ); k = 0; p = 1\nrepeat k++, p ← p·u until p ≤ L; return k − 1",
    p: [["large λ", "normal approximation above 30"]],
    ref: "Knuth, D. E. TAOCP Vol. 2, §3.4.1.",
  },
  {
    id: "loop",
    grp: "Foundations",
    name: "Fixed-timestep loop",
    drives: "Speed controls never change results: the engine only ever advances whole days.",
    f: "acc += Δt × speed (× 4 outside working hours)\nwhile acc ≥ 1 day: tick()",
    p: [["1×", "one working hour ≈ 0.6 s"]],
    ref: "Fiedler, G. (2004). Fix Your Timestep! gafferongames.com",
  },

  {
    id: "alloc",
    grp: "Work",
    name: "Time allocation by role",
    drives: "Who does what. Engineers build; sales, marketing and support never write code.",
    f: "person time = Σ team allocations (product, contract, new business), normalised\nproduct time → buckets by role: features · bugs · debt · operations · support · sales · marketing\nbucket share = priority / Σ priorities of buckets the role can do",
    p: [
      ["engineers", "features, bugs, refactoring"],
      ["ops", "Ops tasks, running servers"],
      ["sales / marketing / support", "go-to-market effort only"],
      ["founder", "anything, plus 8% ops and 12% support on live products"],
    ],
    ref: "Time-allocation (budget) model; see Becker, G. (1965). A theory of the allocation of time. Economic Journal 75.",
    live: (s) =>
      founder(s)
        .activities.map((a) => `${activityLabel(a)} ${Math.round(a.share * 100)}%`)
        .join(" · ") || "no work today",
  },
  {
    id: "hung",
    grp: "Work",
    name: "Hungarian task assignment",
    drives: "Which person takes which task of a feature or contract, every day",
    f: "fit = Σ wₖ·skillₖ × (1 knows the tech · 0.7 knows its language · 0.45 neither)\nminimise Σ −fit × slot factor over one-to-one assignments\n2nd and 3rd person on a task: ×0.8, ×0.6",
    p: [["complexity", "O(n²m)"]],
    ref: "Kuhn, H. W. (1955). Naval Research Logistics Quarterly 2. Munkres, J. (1957). J. SIAM 5(1).",
  },
  {
    id: "topologies",
    grp: "Work",
    name: "Team cognitive load (Team Topologies)",
    drives: "Team card warning, 'Split into squads'",
    f: "a building team is spread thin when products > max(1, ⌈people/3⌉) (and ≥ 2), or when it has more than 9 people working on 2+ products\nsplit: products sorted by share, each into the lighter half (greedy balance); people move with the half most of their assigned projects are in",
    p: [
      ["team size", "5–9"],
      ["products per team", "≈1 area; at most 1 per 3 people"],
    ],
    ref: "Skelton, M. & Pais, M. (2019). Team Topologies. IT Revolution. Miller, G. A. (1956). The magical number seven. Psychological Review 63(2).",
  },
  {
    id: "rpe",
    grp: "Company",
    name: "Headcount follows the work (revenue per employee)",
    drives: "Head of People goals past 50 people",
    f: "demand = Σ team leads' needs (each with its count) + 6 − staff on each product being built\ngrow the team by demand only; revenue per employee = revenue (12 months, group) ÷ heads\nbenchmark = €60k·1.025^(year−1998)·1.5 (≈ €140k in 2022; mature SaaS €150–250k)\nunder 80% of the benchmark: the goal becomes revenue per employee +15% (steps: close posts the plan doesn't need, start a product in the best opening, Sales priority High on B2B products)",
    p: [
      ["squad per new product", "6"],
      ["benchmark 1998", "€90k"],
    ],
    ref: "KeyBanc Capital Markets SaaS Survey (revenue per employee). Bessemer Venture Partners, State of the Cloud. Hamilton, A. (1792) apportionment by largest remainders.",
  },
  {
    id: "care",
    grp: "People",
    name: "Retention report (Head of People)",
    drives: "Team → People care",
    f: "risk in 12 months = 1 − (1 − h)^12, h = the monthly quit hazard (morale exponential, pay < 90% of market, promotion overdue > 60 days, refused promotion, acquired < 2 years; hybrid/remote ×0.67)\nlisted: risk ≥ 20%, morale < 55 or ready for promotion > 60 days; fixes: raise to market (≤ 50%), promote, offer hybrid, open the card\ncost if they go ≈ risk × 6 months' pay (replacement cost)",
    p: [
      ["listed from", "20% risk"],
      [
        "replacement",
        "6 months' pay\n[#257] monthly People Ops warning: on the 1st of each month, once per calendar month (peopleOpsMonth), HR/People Ops lead (peopleCare.by) else the most senior manager else you, mails a digest of staff with 12-month quit risk >= 30% (same quitHazard/peopleCare model), with main reasons and fixes; the mail links to Team → People care; no mail when nobody is >= 30%",
      ],
    ],
    ref: "Boushey, H. & Glynn, S. J. (2012). There are significant business costs to replacing employees. Center for American Progress. Bloom, N., Han, R. & Liang, J. (2024). Hybrid working from home improves retention without damaging performance. Nature 630.",
  },
  {
    id: "retaindelegate",
    grp: "Leadership",
    name: "Delegated resignations and outside offers",
    drives: "Who stays when someone hands in their notice or gets a rival's offer, if you delegate it (Team → Teams)",
    f: "decider: the person's manager, else the People lead\nworth keeping = 21% of a year's pay × (2 top 20%, 1.2 above median, 0.8 below, 0.3 bottom quarter)\nnotice: promote if eligible and percentile + noise > 0.5; else counter +15% if P(stay)·(worth − 12 × raise) + noise > 0; else accept\noffer: the best of match / meet halfway by P(stay | counter)·(worth − 12 × raise), or let go if not positive\nnoise ~ N(0, (100 − leadership)/250), as for every delegated call",
    p: [
      ["replacement", "21% of a year"],
      ["counter", "+15%"],
    ],
    ref: "Boushey, H. & Glynn, S. J. (2012). There are significant business costs to replacing employees. Center for American Progress. Expected-value choice: von Neumann & Morgenstern (1944).",
    links: [
      ["Boushey & Glynn 2012", "https://www.americanprogress.org/article/there-are-significant-business-costs-to-replacing-employees/"],
    ],
  },
  {
    id: "hiredelegate",
    grp: "Leadership",
    name: "Delegated hiring: team leads hire",
    drives: "Team → Hiring: who picks applicants and what they may pay, when you delegate hiring",
    f: "team: a new job post or direct hire defaults to the team that does its role's duty (accountant → Finance, recruiter → PeopleOps, support → Support…) unless you pick another; a post parked in a team that does not do that duty is moved to one that does, clearing its old brief\nwho: the team's own lead; without one, the director of its organization, the chief of that role, the Head of People, the COO, then a hired CEO; with none of them the posts stay with you (flagged in Hiring)\nbar, in the skill the role is judged on: support = 25 + 12 × level − 3 (Regular 34, Senior 46); others = 90% of the level minimum − 3 (Regular 33, Senior 51)\ninterview rounds twice a week (Mon, Thu); every fitting applicant within the ceiling gets an offer until the openings are filled; a counter-offer inside the ceiling is accepted on the spot\nceiling = min(post × 1.10, max(post, market median × 1.05)), at most 10% above the best-paid colleague in the same role and level, within the team's salary budget\neach round: interview every applicant (read of skill ± 15 × (1 − leadership/100)), offer the strongest over the bar their own number (capped by the ceiling), not the post's figure\nwith headcount delegated too, each lead posts their team's whole ask weekly (net of open posts, market salary, hybrid) while 6 months of runway survive the cost and the team budget has room (or the budget is delegated); teams without a lead stay on the Hiring card for you\nheld (told once) when the office has no free desk for an on-site or hybrid hire, or the team budget is used up",
    p: [
      ["over market", "+5%"],
      ["over peers", "+10%"],
    ],
    ref: "Adams, J. S. (1963). Toward an understanding of inequity. Journal of Abnormal and Social Psychology 67(5). Recruiter briefs as in Team → Hiring.",
    links: [["Equity theory", "https://en.wikipedia.org/wiki/Equity_theory"]],
  },
  {
    id: "budgetrev",
    grp: "Money",
    name: "Delegated budget: monthly re-forecast",
    drives: "Finance → Budget: lines your finance lead changes, and the change log",
    f: "who: the Finance team's lead, else your most senior accountant\nJanuary: drafts and adopts the year\nafter each month closes: team salary line → payroll + open posts × (1 + employer social security); other lines over by > 10% and €300 → last month × 1.05; lines under 60% spent three months running → their highest month × 1.1\nraises only if runway after them ≥ 12 months (or still profitable); otherwise held and you're told\nevery change (yours too) is logged: line, from → to, who, why",
    p: [
      ["runway floor", "12 months"],
      ["over by", "10%"],
      ["release under", "60% × 3 months"],
    ],
    ref: "Hope, J. & Fraser, R. (2003). Beyond Budgeting. Harvard Business School Press: rolling forecasts instead of a fixed annual budget.",
    links: [
      ["Rolling forecast", "https://en.wikipedia.org/wiki/Rolling_forecast"],
      ["Beyond Budgeting", "https://en.wikipedia.org/wiki/Beyond_budgeting"],
    ],
  },
  {
    id: "probdelegate",
    grp: "Leadership",
    name: "Delegated probation reviews",
    drives: "Who passes probation when you delegate it; Team → Leavers keeps the evidence",
    f: "decider: their team lead, else a senior manager of their own department, else the People lead\nend only if: worked < 25% of working days, or recorded no work while peers in the role do; or skill-adjusted output percentile + noise < 0.1 AND rate at least 30% below the skill-adjusted peer mean (each rate ÷ (0.3 + craft skill ÷ 100) so juniors are not compared raw with seniors; peer sd floored at 25% of mean, so small groups never fire on noise alone); or pay > 130% of market with output in the bottom fifth (pay is your call, so overpay alone never ends a probation)\notherwise confirm\nkept for every failed probation: decider, reason, output percentile of N, days worked / expected, work vs an average peer over the same days, skill, pay vs market, morale",
    p: [
      ["bottom", "10%"],
      ["overpaid", "> 130%"],
    ],
    ref: "Probation periods: Estatuto de los Trabajadores art. 14 (up to 6 months for qualified staff, 2 otherwise).",
    links: [["Probation (workplace)", "https://en.wikipedia.org/wiki/Probation_(workplace)"]],
  },
  {
    id: "events",
    grp: "People",
    name: "Company events lift morale, for a while",
    drives: "Company → All hands → Events; the Events line in each person's morale",
    f: "lunch +3 (30 days, €30/head) · offsite +7 (60 days, €300/head, one team) · party +4 (45 days, €90/head) · hackathon +3 (45 days, €60/head) · all-hands +2 held quickly, −4 to +3 on stage (90 days, €10/head)\nlift today = lift × (1 − age / days), halved if the same kind reached them in the 90 days before; total at most +10\nprices × 1.025^(year − 1998); people hired after an event don't get it",
    p: [
      ["cap", "+10"],
      ["repeat", "×0.5"],
    ],
    ref: "Klein, DiazGranados, Salas et al. (2009), Does team building work?, Small Group Research 40(2): moderate positive effect on affective outcomes. Frederick & Loewenstein (1999), hedonic adaptation.",
    links: [
      ["Team building", "https://en.wikipedia.org/wiki/Team_building"],
      ["Hedonic treadmill", "https://en.wikipedia.org/wiki/Hedonic_treadmill"],
    ],
  },
  {
    id: "allhands",
    grp: "People",
    name: "The quarterly all-hands",
    drives: "Company → All hands",
    f: "per quarter: revenue, costs and profit from the monthly books; recurring revenue and users at the start and end (product history); people at the start and end, who joined, was promoted, left and why; launches, betas and shipped features; client work; funding rounds; world ranking; the executive plan's score\ndeltas against the quarter before\ntop performers: top fifth of their department by output per day, up to 3 per organization (else per department), saved at each quarter's close; each medal (🥇🥈🥉 = top 1, 2, 3 in the organization) also goes in the person's career history, worded the same\nrecognition: gold +6, silver +5, bronze +4 morale, fading to 0 over 91 days\non the 1st of each quarter a mail invites you to hold it: +2 morale for everyone held quickly, or what you make of it on stage, fading over the quarter",
    p: [
      [
        "stars",
        "3 / org\n[#248] year-round company pulse: rolling 45-day (UI 30/90-day) hub of hires, promotions, work anniversaries, launches/betas, funding rounds, acquisitions, quarterly medals, on-time client wins and company events; monthly pulse mail on the 1st when there is something to celebrate; existing quarterly all-hands, goals, exec notes and morale rules stay unchanged\n[#264] size-stage milestones: whenever the highest stage rises (STAGES: Freelancer, Startup, Scale-up, Mid-size, Corporation, Multinational, Megacorp, World #1), ranking stores day, from/to stage and snapshot metrics in stageHistory (optional, old saves load); the all-hands of the quarter shows a milestone hero with timeline, leadership note, before/after metrics and credited teams, and the year-round pulse includes the stage moment",
      ],
    ],
    ref: "Men (2014), transparent internal communication and employee engagement, Management Communication Quarterly 28(2); open-book management (Stack 1992); Bradler, Dur, Neckermann & Non (2016), Employee recognition and performance: a field experiment, Management Science 62(11).",
    links: [["Open-book management", "https://en.wikipedia.org/wiki/Open-book_management"]],
  },
  {
    id: "leavershock",
    grp: "People",
    name: "A colleague leaving hurts, most of all their own team",
    drives: "Morale after each departure",
    f: "their team: −3 (quit or hired away), −5 (let go), −1 (failed probation)\neveryone else: the same × 5 / headcount",
    p: [["team", "−3"]],
    ref: "Felps, Mitchell, Hekman, Lee, Holtom & Harman (2009), turnover contagion, Academy of Management Journal 52(3).",
    links: [["Employee turnover", "https://en.wikipedia.org/wiki/Turnover_(employment)"]],
  },
  {
    id: "homeportfolio",
    grp: "Life",
    name: "Your homes: buy, then live in, let or keep",
    drives: "Personal → Homes",
    f: "buy to live in: up to 80% mortgage (the bank's 35% rule) · buy as an investment: up to 70% at +0.3%\neach home you own: let (on the rental market: a tenant every ≈25 days, Poisson) or empty (you still pay community, IBI and upkeep, and the mortgage)\nstop letting: an empty home comes off the market now; a tenant stays to the end of the lease, which isn't renewed\nmove in: a home without a tenant; your own home joins your properties (empty), a rented one's lease ends; movers ≈ €400 × CPI\npay off: balance + 0.25% fee",
    p: [["LTV", "80% / 70%"]],
    ref: "Lease terms: LAU 29/1994 arts. 9–10 (minimum duration, the tenant's right to stay); early repayment fee: Ley 5/2019.",
    links: [["Ley de Arrendamientos Urbanos", "https://www.boe.es/buscar/act.php?id=BOE-A-1994-26003"]],
  },
  {
    id: "markets",
    grp: "Money",
    name: "Stock markets, your shares and index funds",
    drives: "Finance → Markets",
    f: "index: through each real year-end close; day to day a Brownian bridge: x += (target − x)/n + σ·√(dt·(n−1)/n)·ε, n = trading days left\nσ by era (≈18% calm, 40–45% in 2000–02 and 2008; NASDAQ × 1.25); after 2024: +7% a year\nyour shares: ln p += κ·(ln F − ln p)·dt + β·r_market + σ·√dt·ε, κ = 2/yr, β = 1.3, σ = 35%\nF = (ARR × the year's revenue multiple + cash − loans) ÷ shares\nresults day: consensus = last quarter × (1 + its growth); jump = 1.5 × surprise, within −25%…+25%\nlock-up 180 days · selling: −3% block discount, 21% tax on gains · buyback/offering change every stake in proportion · index fund: 0.5% fee each way\n[#152] share offerings: new shares at 5% under the price; then the price falls by 0.3 × (new shares ÷ shares before), about 3% for a typical issue of a tenth of the company; at most 20% more shares over 12 months (beyond that a full prospectus is needed)\nlosses: fundamental value subtracts the last 12 months' loss carried through a 5-year forecast period at 10%: L × (1 − 1.1⁻⁵) ÷ 0.1 ≈ 3.79 L",
    ref: "Glasserman, Monte Carlo Methods in Financial Engineering (2004), §3.1 (Brownian bridge); Uhlenbeck & Ornstein (1930), On the theory of the Brownian motion; Sharpe (1964), Capital asset prices (CAPM); Ball & Brown (1968), An empirical evaluation of accounting income numbers; Kothari (2001), Capital markets research in accounting; Dimson, Marsh & Staunton, Triumph of the Optimists (2002); index closes from NASDAQ, BME, Deutsche Börse, FTSE Russell and Euronext histories; default listing: the home exchange (Euronext for its members from the year each joined), else NASDAQ; Asquith & Mullins (1986), Equity issues and offering dilution, J. Financial Economics 15; Regulation (EU) 2017/1129 (Prospectus Regulation), art. 1(5)(a)",
    p: [
      ["β", "1.3"],
      ["ERC", "1.5"],
      ["lock-up", "180 days"],
    ],
    links: [
      ["Brownian bridge (Glasserman)", "https://doi.org/10.1007/978-0-387-21617-1"],
      ["Ball & Brown 1968", "https://doi.org/10.2307/2490232"],
      ["Sharpe 1964", "https://doi.org/10.1111/j.1540-6261.1964.tb02865.x"],
      ["Kothari 2001", "https://doi.org/10.1016/S0165-4101(01)00030-1"],
    ],
  },
  {
    id: "eres",
    grp: "Money",
    name: "e-Residency and registering in Estonia",
    drives: "Company → Paperwork: Register in; Company record: where it's taxed",
    f: "from 1 Dec 2014: state fee €50 (2014), €100 (2017), €120 (2021), €150 (2024); card ready ≈30 days + a week to collect at an embassy\nthen an OÜ can be registered online in Estonia (Doing Business: 1 day from 2007) plus a contact person and legal address, ≈€200 a year\ncorporate tax follows where the company is run (its headquarters, else where you live): place of effective management, so an OÜ run from Spain pays Spanish corporate tax; Estonia's 0% on kept profits applies only when run from Estonia",
    ref: "Republic of Estonia, e-Residency programme (launched 1 Dec 2014; Identity Documents Act amendments); Estonian Commercial Code (OÜ online founding via the Company Registration Portal); OECD Model Tax Convention art. 4(3) (place of effective management); Spain: Ley 27/2014 del Impuesto sobre Sociedades art. 8.1(c) (residence by seat of effective management)",
    p: [["legal address", "≈€200/year"]],
    links: [
      ["e-Residency (official)", "https://www.e-resident.gov.ee/"],
      ["Ley 27/2014 art. 8 (BOE)", "https://www.boe.es/buscar/act.php?id=BOE-A-2014-12328"],
      [
        "OECD Model Tax Convention",
        "https://www.oecd.org/tax/treaties/model-tax-convention-on-income-and-on-capital-condensed-version-20745419.htm",
      ],
    ],
  },
  {
    id: "gestoria",
    grp: "Money",
    name: "Tax paperwork: you, an accountant, or Finance",
    drives: "Company → Paperwork: who files your tax returns",
    f: "periodic returns and a yearly return on the calendar of the country you registered in (Spain: IVA/IRPF 20 Apr, 20 Jul, 20 Oct, 30 Jan; corporate tax 25 Jul; Germany: USt-Voranmeldung by the 10th; UK: VAT a month and 7 days after the quarter; Estonia: monthly VAT; US: estimated tax 15 Apr, 15 Jun, 15 Sep, 15 Jan…)\nyourself: days = hours to comply × (60% ÷ number of periodic returns, or 40% for the yearly one) ÷ 8, a sole trader 35% of a company; mistake chance 25% × (1 − your business skill)\naccountant: fee per job = Spanish 1998 rate (€45/€110 per periodic return, €60/€320 yearly, sole/company) × kind (0.55–1.6) × price index × the country's pay level; mistake chance 1–6% by kind; registers your company faster (×0.6–0.9 days) for €250\nFinance staff: no fee, mistake chance 10% × (1 − best accountant's skill)\nmistake: a fixed fine of €200 × price index",
    ref: "World Bank, Doing Business 2020: Paying Taxes, time to comply (hours a year: Spain 143, Germany 218, France 139, Italy 238, Portugal 243, UK 114, Ireland 82, Netherlands 119, Estonia 50, US 175, world ≈234); Spain: Ley 58/2003 General Tributaria art. 198 (fixed €200 fine), Orden HAC modelos 303/130/111/200 calendars; Germany: UStG §18; UK: HMRC VAT Notice 700/12; US: IRS Publication 505",
    p: [
      ["fine", "€200"],
      ["yearly share of the work", "40%"],
    ],
    links: [
      ["Doing Business 2020: Paying Taxes", "https://archive.doingbusiness.org/en/data/exploretopics/paying-taxes"],
      ["Ley General Tributaria art. 198 (BOE)", "https://www.boe.es/buscar/act.php?id=BOE-A-2003-23186"],
    ],
  },
  {
    id: "banks",
    grp: "Money",
    name: "Your banks: personal and business accounts",
    drives: "Personal → Bank account, Company → Paperwork: the bank tables",
    f: "each bank: monthly fee (personal, business) × price index 1.025^(year − 1998), personal overdraft rate, online banking from its launch year, days to open a business account\ndaily overdraft interest = −balance × your bank's rate ÷ 365\nmergers and renames move accounts on the 1st of the month: BBV → BBVA (2000), Santander → BSCH (1999) → Banco Santander (2007), la Caixa → CaixaBank (2011), Caja Madrid → Bankia (2011) → CaixaBank (2021), Popular → Santander (2017); elsewhere: Crédit Lyonnais → LCL (2005), BNP → BNP Paribas (2000), Dresdner → Commerzbank (2009), Credito Italiano → UniCredit (1998), Banca Intesa → Intesa Sanpaolo (2007), Midland → HSBC (1999), Lloyds TSB → Lloyds (2013), Postbank → ING (2009), Fortis → BNP Paribas Fortis (2009), Dexia → Belfius (2012), BES → Novo Banco (2014)\nthe main real banks of over 70 countries; elsewhere a high-street bank with a local name and a local savings bank\nwith a Finance team (a finance lead or anyone in finance): each month the business account moves to the bank with the lowest business fee (then overdraft rate) when it saves ≥ €3 a month, unless you picked a bank yourself\nbusiness account [#55]: required (with a registered company) for larger clients — projects and big-client gigs — and for hiring; no pay premium, so opening it changes neither open-offer pay nor signed contract fees, and agreed contracts are never repriced\ncash flow: the direct effect of opening it is the monthly business fee; what it unlocks is larger invoices, which arrive later (client net terms, deposits and late-payment risk) and can tie up more cash before collection",
    ref: "Banco de España, Memoria de Reclamaciones and Portal del Cliente Bancario (typical commissions by kind of bank); bank histories: BBVA (merger of BBV and Argentaria, 2000), Banco Santander annual reports (BSCH 1999, Popular 2017), CaixaBank (2011; Bankia merger 2021), FROB/SRB resolution of Banco Popular (7 June 2017); ING Direct España (1999), EVO Banco (2012), N26 (German banking licence 2016), Revolut (Bank of Lithuania licence 2018); each bank's own history and the financial press for merger dates; ECB and national central bank surveys of current-account fees and overdraft rates. Business-account eligibility is a game rule, and getting paid by larger clients uses the invoice terms and payment behaviour modelled under Deadlines, Late payments and Collecting unpaid invoices (Ley 3/2004; Directive 2011/7/EU).",
    p: [["Finance switches at", "≥ €3/month saved"]],
    links: [
      ["Banco de España: Portal del Cliente Bancario", "https://clientebancario.bde.es/"],
      ["SRB decision on Banco Popular (2017)", "https://www.srb.europa.eu/en/content/banco-popular"],
    ],
  },
  {
    id: "lending",
    grp: "Money",
    name: "Who lends: banks, relationships and guarantees",
    drives: "Finance → Loans & credit: the lenders and what each offers",
    f: "each bank of your country lends by its kind: big banks €10k–250k to companies (Z'' ≥ 1.1, 12 months of income); savings and cooperative banks €5k–60k (Z'' ≥ 0.6, 6 months); online and mobile banks only personal loans, answered in 0–3 days without a fee\na bank that has held your account for 180 days: 12 → 6 and 6 → 3 months of history, 3 → none, and the quick end of its answering time\ncards and personal loans: limit − what you owe or have asked for on the same kind at any bank\nloans you signed for (personal guarantee, personal loan, card, or any loan of a sole trader) stay yours when the company closes",
    ref: "Petersen, M. A. & Rajan, R. G. (1994). The Benefits of Lending Relationships: Evidence from Small Business Data. J. Finance 49(1), 3–37 (relationships widen access to credit, with a smaller effect on its price). Berger, A. N., Miller, N. H., Petersen, M. A., Rajan, R. G. & Stein, J. C. (2005). Does Function Follow Organizational Form? Evidence from the Lending Practices of Large and Small Banks. J. Financial Economics 76(2), 237–269. Jappelli, T. & Pagano, M. (2002). Information Sharing, Lending and Defaults: Cross-Country Evidence. J. Banking & Finance 26(10), 2017–2045; Banco de España, CIRBE. Código Civil art. 1822 (guarantee) and 1911 (personal liability). ENISA, Línea Emprendedores (€25,000–300,000, no guarantees). Amounts, terms and fees are typical game settings, not a bank's tariff.",
    p: [
      ["a bank knows you after", "180 days"],
      ["companies, big bank", "€10,000–250,000"],
      ["companies, savings bank", "€5,000–60,000"],
    ],
    links: [["Petersen & Rajan (1994)", "https://ideas.repec.org/a/bla/jfinan/v49y1994i1p3-37.html"]],
  },
  {
    id: "incorp",
    grp: "Money",
    name: "Registering a company, step by step",
    drives: "Company → Paperwork: the registration checklist",
    f: "fees by country (#23): official 2024 registry, notary and state fees (UK £50 online, Ireland €50, Estonia €265, Germany ≈ €800 for a GmbH, Italy ≈ €2,000 for an SRL, Portugal €360 Empresa na Hora…), moved with local pay; elsewhere Spain's, scaled to local pay\nprobation: the usual legal maximum where they work (Spain 6 months for qualified staff, Netherlands 2, US 3…)\na sole trader registers the same day (Spain: modelo 036/037 + RETA)\nlimited company: name check → capital deposit → founding deed (notary where required) → tax ID → [Spain before Dec 2010: 1% capital duty, ITP-AJD] → registry → employer social security\ntotal days = Doing Business 'days to start a business' for the country and year (corporation ×1.3; change of form ×0.6: deed + registry), split over the steps by fixed shares; steps run one after another\nfees: the form's cost split over the steps, each paid when its step starts; the capital duty is 1% of the minimum capital",
    ref: "UK Companies House fees (2024). Ireland CRO fees. Estonia e-Business Register state fees. Germany GNotKG. Portugal Empresa na Hora. Poland S24. Spain Estatuto de los Trabajadores art. 14 (probation). World Bank, Doing Business: Starting a Business (2004–2020 reports; procedures, time and cost by economy); Djankov, La Porta, Lopez-de-Silanes & Shleifer (2002), The Regulation of Entry, QJE 117(1); Spain: Real Decreto Legislativo 1/1993 (ITP-AJD), Real Decreto-ley 13/2010 (exemption), Ley 7/2003 (Sociedad Limitada Nueva Empresa, CIRCE); Portugal: Decreto-Lei 111/2005 (Empresa na Hora)",
    p: [
      ["corporation", "×1.3 days"],
      ["change of form", "×0.6 days"],
    ],
    links: [
      ["Djankov et al. 2002 (QJE)", "https://doi.org/10.1162/003355302753399436"],
      ["Doing Business: Starting a Business methodology", "https://archive.doingbusiness.org/en/methodology/starting-a-business"],
      ["RDL 13/2010 (BOE)", "https://www.boe.es/buscar/act.php?id=BOE-A-2010-18631"],
    ],
    live: (s) =>
      s.incorp
        ? `registering ${s.incorp.name}: ${s.incorp.steps.filter((x) => x.done != null).length}/${s.incorp.steps.length} steps`
        : "no registration under way",
  },
  {
    id: "registry",
    grp: "Money",
    name: "Your company record: legal form, registry, capital, ID",
    drives: "Company → Company record",
    f: "the record follows the country and city where you registered and the year of each change of legal form\nlocal form names, the registry, the founding document and whether a notary was needed, by country and year\nminimum share capital by year, in the currency of the time; euros at the fixed conversion rates (Council Regulation (EC) 2866/98 and later)\nactivity: national versions of NACE Rev.1 72.2 → NACE Rev.2 62.01 (2008); UK SIC 1992/2007; US SIC 7371 → NAICS 541511 (1997)\nIDs with the real check digits: Spanish CIF (Orden 3 julio 1998; RD 1065/2007) and DNI letter = number mod 23; French SIREN (Luhn); Portuguese NIPC (mod 11)",
    ref: "Spain: Ley 2/1995 de Sociedades de Responsabilidad Limitada; Real Decreto Legislativo 1/2010 (Ley de Sociedades de Capital); Ley 18/2022 (Crea y Crece). Estonia: Commercial Code (Äriseadustik, 1995; 2011 and 2023 amendments). Germany: GmbHG §5, AktG §7. France: Loi n° 2003-721 (Dutreil). Italy: D.Lgs. 6/2003; DL 76/2013; DL 91/2014. Portugal: DL 343/98; DL 33/2011. Netherlands: Wet vereenvoudiging en flexibilisering bv-recht (2012). Ireland: Companies Act 2014. Eurostat NACE Rev.2 (2008); US Census NAICS 1997",
    p: [["countries with full records", "ES EE GB DE FR IT PT NL IE US"]],
    links: [
      ["Ley de Sociedades de Capital (BOE)", "https://www.boe.es/buscar/act.php?id=BOE-A-2010-10544"],
      ["Ley 18/2022 Crea y Crece (BOE)", "https://www.boe.es/buscar/act.php?id=BOE-A-2022-15818"],
      ["Estonian Commercial Code", "https://www.riigiteataja.ee/en/eli/ee/Riigikogu/act/507042023001/consolide"],
      ["NACE Rev.2 (Eurostat)", "https://ec.europa.eu/eurostat/web/products-manuals-and-guidelines/-/ks-ra-07-015"],
      ["Council Regulation 2866/98 (euro rates)", "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:31998R2866"],
    ],
  },
  {
    id: "overdraft",
    grp: "Money",
    name: "Overdrawn personal account",
    drives: "Personal: your account below zero, and the HQ alert",
    f: "each day the balance is below zero: interest = −balance × r ÷ 365 (simple daily accrual, booked and compounded once a month)\nr = 20% a year\nlimit = max(€600 × CPI, a month of your income)\npast the limit: payments refused → day 30 debt collector (+€40 a month, on the debtors' list: no mortgages) → day 180 personal insolvency\nday 180: first a court-ordered sale of only what the debt needs, from what you own beyond your home: index funds first, then the property that brings least while still covering it (else the one that brings most, and again); if that pays it, no insolvency\ninsolvency: what's still owed is frozen into a 60-month plan with no interest, paid monthly from money you have; what's left at the end is written off\nduring the plan: no overdraft; 30 days below zero or 3 short instalments and the plan is revoked, the debt comes back",
    ref: "Banco de España, average APR on revolving card credit and overdrafts (≈20% in the 2010s–2020s); Ley 16/2011 de contratos de crédito al consumo, art. 20.4 (overdraft cost capped at 2.5× the legal interest rate); Ley 25/2015 de mecanismo de segunda oportunidad and Texto Refundido de la Ley Concursal 2020, arts. 486–502 (payment plan up to 5 years, discharge of what's left) and art. 499 (revocation when the plan isn't kept); Ley de Enjuiciamiento Civil 1/2000, art. 584 (no seizure worth far more than the debt) and art. 592 (order of seizure: money and securities before property, least burden to the debtor)",
    p: [["rate", "20% a year"]],
    links: [
      ["Ley 16/2011 (BOE)", "https://www.boe.es/buscar/act.php?id=BOE-A-2011-10970"],
      ["Banco de España interest rates", "https://www.bde.es/wbe/en/estadisticas/temas/tipos-interes/"],
    ],
  },
  {
    id: "agents",
    grp: "Money",
    name: "Estate agents: briefs, search and shortlists",
    drives: "Personal → Home and Company → Offices → Market: Estate agents",
    f: "by country [#91]: the high-street and online agencies are local (local names); flat fees and retainers × the country's pay index ÷ Spain's; percentage fees unchanged\nagent screens n = pool candidates in the area (Stigler search: more search, better best offer)\nhard limits first: price ≤ max, size ≥ min, condition ≥ min (satisficing)\nU = Σ wᵢ·uᵢ / Σ wᵢ, uᵢ min–max scaled; price counts as 1 − u (MAUT)\nthe agent ranks by Û = U + N(0, 0.3·(1 − skill)) and shortlists the top 3\nnegotiated: price × (1 − neg × U(0.5, 1.5)); off-market finds 6–18% under\nfee on closing: buy = price × rate (or flat), rent = months × rent; exclusive agreements charge it on anything you close in that country",
    ref: "Stigler, 'The Economics of Information' (1961); Simon, 'A Behavioral Model of Rational Choice' (1955); Keeney & Raiffa, Decisions with Multiple Objectives (1976); Thurstone, 'A Law of Comparative Judgment' (1927); Campbell, Giglio & Pathak, 'Forced Sales and House Prices' (AER 2011); typical Spanish/EU agency commissions 3–5% + one month's rent. Agencies are invented.",
    p: [
      ["shortlist", "3"],
      ["noise", "0.3·(1−skill)"],
    ],
    links: [
      ["Keeney & Raiffa (MAUT)", "https://doi.org/10.1017/CBO9781139174084"],
      ["Stigler 1961", "https://doi.org/10.1086/258464"],
      ["Campbell et al. 2011", "https://doi.org/10.1257/aer.101.5.2108"],
    ],
    live: (s) => `${(s.briefs ?? []).filter((b) => !b.done).length} searches running`,
  },
  {
    id: "employment",
    grp: "People",
    name: "Employing people legally: entities, EOR, contractors",
    drives: "Company → Employment; the 'Hire as' choice on offers; labour inspections; HR delegation",
    f: "employee: only where you have an entity (your headquarters' country, or a subsidiary: set-up = Doing Business days + 35, cost €2,500 + €4,000 × price index, upkeep €250 + €450 × price index a month)\nEOR: pay + local employer social security + provider fee (list × 0.98^years × volume: 10+ ×0.9, 50+ ×0.8 × annual plan 0.85); payroll goes wrong in (1 − q) of months (−6 morale)\ncontractor rate = pay × (1 + ½ local employer SS); freelancer × 1.15 more, 6-month terms\ninspection risk a year = 0.1 × strictness(country, year) × 1.5 if > 1 year × 1.4 if > 3 years × 2 if they manage people × 2.2 if in your office × 0.6 if a provider runs the contract (freelancers in their first year × 0.2), ≤ 60%\nfinding = back social security for up to 48 months × 1.3 (fine), then an employee or EOR contract\nlegal counsel: inspection risk × (1 − 0.5 × legal coverage), fine × (1.3 − 0.25 × legal coverage), subsidiary setup cost × (1 − 0.4 × legal coverage) and days × (1 − 0.3 × legal coverage); with legal coverage, registers a subsidiary where EOR fees exceed 1.5× its upkeep for 4+ people",
    ref: "ILO Employment Relationship Recommendation No. 198 (2006); Spain: falsos autónomos case law and Ley 12/2021 (Ley Rider); UK IR35 (2000; private sector 2021); California AB5 (2019, the ABC test); Germany §7 SGB IV (Scheinselbstständigkeit); EU Platform Work Directive 2024/2831; World Bank Doing Business 2004–2020; Staffing Industry Analysts, EOR market reports. Providers are invented.",
    p: [
      ["contractor premium", "+½ SS"],
      ["annual plan", "−15%"],
      ["fine", "+30%"],
    ],
    links: [
      ["ILO R198", "https://www.ilo.org/dyn/normlex/en/f?p=NORMLEXPUB:12100:0::NO::P12100_ILO_CODE:R198"],
      ["IR35 (GOV.UK)", "https://www.gov.uk/guidance/understanding-off-payroll-working-ir35"],
      ["California AB5", "https://leginfo.legislature.ca.gov/faces/billNavClient.xhtml?bill_id=201920200AB5"],
    ],
    live: (s) =>
      `${(s.entities ?? []).length} entities, ${s.people.filter((p) => p.eng === "eor").length} via EOR, ${s.people.filter((p) => p.eng === "contractor" || p.eng === "freelance").length} contractors`,
  },
  {
    id: "insolvency",
    grp: "Money",
    name: "Running out of money: late wages, insolvency, winding up",
    drives: "Needs attention, morale, the end of a company",
    f: "a month closes with business cash < 0: wages went out late → morale −15 for everyone (−25 from the second month)\ntwo month-ends in a row below zero: insolvent → 61 days to get above zero\nstill below zero at the deadline: wound up — staff let go (FOGASA pays them), products, offices, loans and receivables go to the creditors; you're a freelancer again\nlimited company: its debts die with it · sole trader: the debt comes out of your savings\nback above zero at any month-end: all cleared",
    p: [
      ["deadline", "61 days"],
      ["late wages", "−15 / −25"],
    ],
    ref: "Ley Concursal (RDL 1/2020) art. 5: duty to file within two months of insolvency; FOGASA (Estatuto de los Trabajadores art. 33); unlimited liability of sole traders (Código Civil art. 1911); unpaid pay and quitting: Griffeth, Hom & Gaertner (2000), Journal of Management 26(3).",
    links: [
      ["Insolvency", "https://en.wikipedia.org/wiki/Insolvency"],
      ["Ley Concursal", "https://www.boe.es/buscar/act.php?id=BOE-A-2020-4859"],
    ],
  },
  {
    id: "fundadvice",
    grp: "Money",
    name: "Your CFO's advice on funding rounds",
    drives: "Finance → Investors, Needs attention, CFO/CEO goals",
    f: "adviser: a CFO (Finance Manager or above), else a hired CEO; skill = ½·business + ½·leadership (CEO: ½·business + ½·operations)\nclimate as they see it = climate × e^(σ·z), σ = 0.25·(1 − skill/100), z ~ N(0,1) fixed per month\nqualified: raise if seen climate ≥ 0.6 or runway < 12 months, else wait; not qualified: what's missing, and months to the ARR at the recent compound MRR growth: ⌈ln(target/MRR)/ln(1+g)⌉\nthe CFO/CEO proposes 'Raise the round' when advised, or 'Recurring revenue to the round's bar' when within 2.5×",
    p: [
      ["fair climate", "0.6"],
      ["runway", "12 months"],
    ],
    ref: "Gompers, P. & Lerner, J. (2001). The Money of Invention. Kaplan, S. & Strömberg, P. (2004). Characteristics, contracts and actions: evidence from venture capitalist analyses. J. Finance 59(5).",
  },
  {
    id: "orgs",
    grp: "Work",
    name: "Organizations split work among their teams",
    drives: "Team → Organization",
    f: "[M120] director: monthly re-staffing; fair headcount per team = 2 + its share of the org's workload by Hamilton's largest-remainder method; moves from the most over- to the most under-staffed team, the person whose skills fit the receiving team's open tasks best (pace-weighted); 1 move a month, +1 at leadership ≥ 50, +1 at ≥ 80; managers, founders and anyone moved in the last 60 days stay (Tuckman). A hired CEO can direct any org, the CPO directs the Product organization. Directors name teams after their products ('Atlas squad', 'Atlas & Sprout support'); a name you set is kept\n[#302] old saves with a CPO or product managers get a Product organization, a Product discovery team with the non-C-level PMs moved into it, and the CPO as its director (C-levels stay outside teams)\nitems = products in scope (Engineering: not frozen; Product discovery: all products including those in development; others: live), or contracts for Client work; back-office duties (finance, people, legal) cover no products; load = the duty's workload (features/bugs/debt; product backlog ideas; tickets; users; servers; on-call effort needed for Security and SRE, as in the On-call coverage model) × the product's priority for it (Low 0.5, Normal 1, High 2; growth = mean of marketing and sales)\nLongest Processing Time first: items by load, descending; each to the team minimising (load + item)/capacity, capacity = Σ people's output; at most 2 items per person; an item stays with its team unless that team's ratio is over 1.2× the best (1.1× with a director)\na team with nothing shares the item with the most load per owner; re-balanced monthly (weekly with a director) and at once when items, teams or headcounts change; a director also coordinates teams at 70% of a team lead's effect on Brooks overhead\nThe organization's Choose each team's products manually checkbox (on by default) leaves each team's product allocations as the player set them; when unchecked, the org splits products among its teams with the Longest Processing Time first plan above and covers its scope (Everything or chosen products).",
    p: [
      ["priority", "0.5 / 1 / 2"],
      ["stickiness", "1.2 (1.1 with a director)"],
    ],
    ref: "Graham, R. L. (1969). Bounds on multiprocessing timing anomalies. SIAM J. Applied Math 17(2). Galbraith, J. R. (1973). Designing Complex Organizations.",
  },
  {
    id: "side",
    grp: "Work",
    name: "Side skills: work outside your role, slower",
    drives: "Who can do mobile, QA, ops… and at what pace",
    f: "Task fit = skill fit × pace. Team → Roles lists the rates. The Hungarian algorithm matches people to tasks.\nMobile developers and teams with Mobile tasks only enabled can deliver mobile client tasks on jobs, features and migrations to iOS, Android, React Native or Flutter. Other workers must cover backend, QA, desktop, bugs and maintenance.\nPrimary skills run at 1. Related skills transfer at a lower rate. Full-stack developers fix bugs at 1, code backend and frontend at 0.85 and refactor at 0.9. Backend developers handle ops at 0.7. QA fixes bugs at 0.6. Eligible engineers can cover an unstaffed task at 0.5.\nSecurity engineers reserve 60% for security, SREs 50% for reliability and support staff 15% for testing when needed. Unrestricted engineers, QA and designers can help with tickets and operations when idle. These rates are game settings.",
    p: [["paces", "0.3–0.9"]],
    ref: "Thorndike, E. L. & Woodworth, R. S. (1901). The influence of improvement in one mental function upon the efficiency of other functions. Psychological Review 8.",
  },
  {
    id: "oldversion",
    grp: "Products",
    name: "Old versions after an app rewrite",
    drives: "Users still on the old app, its extra bugs, switching it off",
    f: "after the client layer of an installed app is rebuilt, everyone starts on the old version (web apps have none: a deploy updates everyone)\nold share falls each day by: phone apps 1 − 0.5^(1/7) (half in a week), desktop 1 − 0.912^(1/548) (91.2% still on it after 18 months)\nbugs from the old codebase = Poisson(today's bugs × 0.356 × old share): fixing and adapting it, no new features\nswitch off: 90 days' notice, then 11.3% of the users still on it leave and the rest upgrade",
    p: [
      ["phone half-life", "7 days"],
      ["second codebase", "35.6% of maintenance"],
      ["forced-move churn", "+11.3 points"],
    ],
    ref: "Möller, A. et al. (2012). Update behavior in app markets and security implications: a case study in Google Play. CEI working paper 2012-2, Hitotsubashi University (an Office version on 8.8% of corporate machines 18 months after release). Lientz, B. P. & Swanson, E. B. (1980). Software Maintenance Management (corrective 17.4% + adaptive 18.2% of maintenance). Dikareva-Brugman, A., Guyt, J. Y., Konuș, U. & Verhoef, P. C. (2024). The impact of forced and reinforced channel migration strategies on churn. Journal of Interactive Marketing. Applying a channel-migration study to a software version is an estimate.",
    links: [["Forced migration and churn (JIM 2024)", "https://journals.sagepub.com/doi/abs/10.1177/10949968231173885"]],
  },
  {
    id: "reputation",
    grp: "Products",
    name: "Reputation: being good and being known",
    drives: "Reputation once your products have users",
    f: "target = 100 × good × known, good = the user-weighted rating of live products, (rating − 1) / 4; known = ln(1 + users) / ln(1 + 1,000,000), at most 1\nevery day: rep += (target − rep) × (1 − e^(−1/365)), so it closes about 63% of the gap in a year\nlaunches, press reviews, outages, late client jobs, support complaints and defaults still move it on top; below 1,000 users the market has no view yet and only those events count",
    p: [
      ["full prominence", "1,000,000 users"],
      ["adjustment", "1 year"],
    ],
    ref: "Rindova, V. P., Williamson, I. O., Petkova, A. P. & Sever, J. M. (2005). Being good or being known: an empirical examination of the dimensions, antecedents, and consequences of organizational reputation. Academy of Management Journal 48(6), 1033–1049. Board, S. & Meyer-ter-Vehn, M. (2013). Reputation for quality. Econometrica 81(6), 2381–2462. Jegadeesh, N. & Titman, S. (1993). Returns to buying winners and selling losers. Journal of Finance 48(1), 65–91. The year and the million users are game tuning.",
    links: [["Being good or being known (AMJ)", "https://doi.org/10.5465/AMJ.2005.19573108"]],
  },
  {
    id: "leadlearn",
    grp: "People",
    name: "Leaders keep learning",
    drives: "C-level skills over time",
    f: "leading a department practises its skills at 0.6× the pace of doing the work (a CEO: business 0.5, operations 0.45, design 0.05), on the usual learning curve\neach quarterly review: +3%·(0.5 + goal score) of the way to 100 in the goal owner's main skill",
    p: [
      ["practice", "0.6"],
      ["review", "3%·(0.5 + score)"],
    ],
    ref: "Ericsson, K. A., Krampe, R. T. & Tesch-Römer, C. (1993). The role of deliberate practice. Psychological Review 100(3). Kolb, D. A. (1984). Experiential Learning.",
  },
  {
    id: "brooks",
    grp: "Work",
    name: "Brooks's law and Ringelmann overhead",
    drives: "Bigger teams lose output to communication",
    f: "C(n) = n(n − 1)/2;  overhead = max(0.45, 1 − κ·C/n)\n[M119] n = the people who share at least one of your projects + ¼ of the rest of the team (standups and reviews still connect everyone), so a team split into 1–2 projects per person coordinates in smaller groups",
    p: [["κ", "0.10 − 0.06·(best team lead's leadership/100): 0.04–0.10"]],
    ref: "Brooks, F. P. (1975). The Mythical Man-Month. Ingham et al. (1974), J. Exp. Soc. Psych. 10.",
  },
  {
    id: "rate",
    grp: "Work",
    name: "Daily output",
    drives: "Points done per person per day (1 point ≈ one competent person-day)",
    f: "w = (0.3 + fit/100) × min(1.15, morale/75) × hours/8 × efficiency(F) × overhead × onboarding × e^(−λD) × N(1, 0.2) × share",
    p: [
      ["λ", "0.008 per point of tech debt"],
      ["onboarding", "50% → 100% over 40 days"],
    ],
    ref: "Tech debt as compounding interest: Cunningham, W. (1992), OOPSLA '92.",
  },
  {
    id: "fatigue",
    grp: "Work",
    name: "Banister fatigue",
    drives: "Long hours: efficiency, sick days, morale",
    f: "F ← F·e^(−1/τ) + hours today\nefficiency = 1 if F ≤ 45, else max(0.55, 1 − (F − 45)/100)",
    p: [
      ["τ", "7 days"],
      ["sick", "P = 2% per 10 points of F over 60"],
    ],
    ref: "Banister, E. W. et al. (1975). A systems model of training. Aust. J. Sports Med. 7. Pencavel, J. (2014). The productivity of working hours. Economic Journal 125.",
    live: (s) => `you: F = ${founder(s).fatigue.toFixed(0)}`,
  },
  {
    id: "learn",
    grp: "Work",
    name: "Learning by doing",
    drives: "Skills grow from the work people actually do",
    f: "Δsₖ = r × m × min(1.5, h/8) × Σ activities share × wₖ × (100 − sₖ)/100",
    p: [
      ["r", "0.12 per working day"],
      ["m", "morale/80 × fast learner 1.4 × mentor 1.3 × manager 0.5"],
    ],
    ref: "Thurstone, L. L. (1919). The learning curve equation. Psychological Monographs 26(3).",
    live: (s) => `your learning speed ×${personCard(s, founder(s).id).learns.toFixed(2)}`,
  },
  {
    id: "morale",
    grp: "Work",
    name: "Morale (EWMA)",
    drives: "Morale multiplies output and learning",
    f: "m ← m + 0.01·(T − m)\nT = 70 + 40·(salary/market − 1) + manager 5 + office − 20·overdue promotion − 0.6·max(0, F − 50) − 12·idle",
    p: [["half-life", "≈ 69 days"]],
    ref: "Roberts, S. W. (1959). Technometrics 1(3).",
  },

  {
    id: "inbound",
    grp: "Work",
    name: "Unsolicited applications and internships",
    drives: "People who write to you asking for a job or an internship",
    f: "job applications ~ Poisson(0.01 + rep/2500 + team/400) per weekday\ninternships ~ Poisson(0.006 + rep/5000) per weekday\nintern skill ≈ 45% of a junior's; pay 35% of junior market\nan internship lasts 4 months (120 days), capped by the country's law where it sets one (Spain RD 592/2014 and France Code de l'éducation L124-5: up to 6 months); without an answer in 14 more days, they leave\nat the end an offer at junior market pay is accepted if morale + min(10, skill points gained ÷ 2) ≥ 75; otherwise they turn it down and move on",
    p: [["requires", "a limited company or corporation"]],
    ref: "Poisson arrival process (see Knuth's sampler). Length: inside the six-month caps of Spain's Real Decreto 592/2014 and France's Code de l'éducation, art. L124-5.",
    live: (s) => {
      const [job, intern] = hiring(s).letters;
      return `λ jobs ${job.toFixed(3)} · interns ${intern.toFixed(3)} per weekday`;
    },
  },
  {
    id: "potential",
    grp: "Work",
    name: "Hidden potential (classical test theory)",
    drives: "How fast someone will learn; interviews only estimate it",
    f: "potential (true score) ~ Lognormal(median 1.15 interns / 1.0 others, σ 0.3 / 0.15), clamped 0.6–2.4\ninterview reading = potential + N(0, 0.25)\nlearning speed × potential",
    p: [["error σ", "0.25"]],
    ref: "Spearman, C. (1904). The proof and measurement of association between two things. Lord, F. M. & Novick, M. R. (1968). Statistical Theories of Mental Test Scores.",
  },
  {
    id: "leadership",
    grp: "Leadership",
    name: "Leadership skill and the management track",
    drives: "Who can become Team Lead, Manager, Senior Manager, Director or Executive; how much a lead helps",
    f: "Δlead = r × m × min(1.5, h/8) × (time leading + informal) × (100 − lead)/100\ninformal = 0.08 from Senior up (founder: + 0.04 per report, up to 10), 0.02 below\nTeam Lead needs lead 40 · Manager 60 · Senior Manager 70 · Director 80 · Executive 90\ntime leading: Team Lead 30% (70% hands-on) · Manager 70% · Senior Manager 80% · Director 90% · Executive 95%; a founder who leads: 30%\nteam overhead κ = 0.10 − 0.06 × lead/100;  morale + 2 + 6 × lead/100",
    p: [["track switch", "any Senior with lead ≥ 40"]],
    ref: "Same exponential learning curve as skills (Thurstone 1919). Leader effect on coordination: Hackman, J. R. (2002). Leading Teams. Harvard Business School Press.",
    live: (s) =>
      s.people
        .filter((p) => p.lead >= 30)
        .slice(0, 4)
        .map((p) => `${p.founder ? "you" : p.name.split(" ")[0]} ${p.lead.toFixed(0)}`)
        .join(" · ") || "nobody above 30 yet",
  },
  {
    id: "staffing",
    grp: "Leadership",
    name: "Headcount requests: square-root staffing",
    drives: "Leads asking for support people (and other roles) with a reason",
    f: "R = λ_workday / μ  (tickets per working day λ × 7/5 ÷ tickets per effective agent-day)\nagents = R + β√R,  β = 0.5; required effective agents compared with the product's actual effective support capacity (supportQ × time share, p.gtm.support; roster estimate when no workday has run yet)\ncompany-wide guardrail: while total effective support capacity already covers ticket demand, leads ask to rebalance instead of posting support jobs\nother roles: missing discipline on a live product (marketing, B2B sales, ops above 5k users, QA above the bug threshold, engineers when 3+ requests wait); no engineer or designer asks on a product at its market ceiling once its rating is 4.3★ or more (QA still asks when bugs are high)",
    p: [
      ["μ", "40 tickets per effective agent-day (TICKETS_PER_DAY × supportQ [M67])"],
      ["saturation guard", "users ≥ productMarket.M and rating ≥ 4.3★"],
      ["cadence", "each lead at most every 45 days"],
    ],
    ref: "Halfin, S. & Whitt, W. (1981). Heavy-traffic limits for queues with many exponential servers. Operations Research 29(3). Erlang, A. K. (1917).",
  },
  {
    id: "span",
    grp: "Leadership",
    name: "Span of control (Graicunas)",
    drives: "Directors proposing to split big teams or give go-to-market people their own team",
    f: "relationships R(n) = n·(2^(n−1) + n − 1)\nsplit proposed from n = 8 (R = 1,080)",
    p: [
      ["n = 5", "100"],
      ["n = 8", "1080"],
    ],
    ref: "Graicunas, V. A. (1933). Relationship in organization. Bulletin of the International Management Institute 7.",
  },
  {
    id: "promo",
    grp: "Leadership",
    name: "Promotion cases and calibration",
    drives: "What people cite when they ask for a promotion; how they rank against peers",
    f: 'promotion bar = role skill: Σ wᵢ·skillᵢ / Σ wᵢ with the role\'s skill mix (backend: Programming; full-stack 80% Programming + 20% Design; ops 20% Programming + 80% Operations; marketer 40% Design + 60% Sales; support staff: Support)\n[M95] promotion rounds: asks happen only in the round months you set (default March and September), once per person per round while still ready (if passed over or unanswered, they ask again next round); between rounds nobody asks and the "waiting for a promotion" morale hit can\'t start; "any time" = ask when ready, again 120 days after a no\nrecord = output per kind of work since the last promotion (feature work, bug fixing, support, sales…) + features shipped, bugs fixed, contracts delivered\nrate = Σ output ÷ working days\nz = (rate − mean of peers) ÷ sd of peers;  sd = max(peer sd, 25% of the peer mean);  percentile = Φ(z) ≈ 1/(1+e^(−1.702z))\nprobation compares skill-adjusted rates: (rate ÷ (0.3 + craft skill ÷ 100))\nthey ask when skill (or leadership) meets the bar and they\'ve served the usual time; you can promote earlier\nrefusing: morale −7 (−14 for a top-30% performer); they ask again after 120 days',
    p: [["peers", "same discipline, 20+ working days"]],
    ref: "Calibration by standard scores, as in performance-review practice. Bowling, S. R. et al. (2009). A logistic approximation to the cumulative normal distribution. J. Industrial Eng. & Management 2(1).",
    live: (s) =>
      s.people
        .filter((p) => !p.founder)
        .slice(0, 3)
        .map((p) => {
          const { pct } = staffRow(s, p.id);
          return `${p.name.split(" ")[0]} ${pct != null ? "P" + Math.round(pct * 100) : "—"}`;
        })
        .join(" · ") || "no employees",
  },
  {
    id: "quit",
    grp: "Leadership",
    name: "Resignations: discrete-time hazard",
    drives: "Who hands in their notice each month",
    f: "h = 0.004 · e^((60 − morale)/9), with morale excluding job cuts; downsizing adds its own extra hazard (see Staff cuts)\n  + 0.03 if you refused their promotion in the last 180 days\n  + 0.02 if paid under 90% of market\n  + 0.02 if waiting 60+ days for a promotion\n(capped at 35% a month)\ncounter-offer works with P = 0.35 + raise%/40 (− 0.25 after a refused promotion)\n[#181] notice review: the notice decision lists sole contracts (their team has nobody else) with % done and days left or overdue, products where they are the only builder in their teams, and live products where they are on the on-call rota; options: move the best internal fit into their team (role-weight skill fit), post a replacement job (same role and team, remote fallback), ask up to two sole clients for 7 more days; letting them go stays the last option",
    p: [["notice", "14 days"]],
    ref: "Allison, P. D. (1982). Discrete-time methods for the analysis of event histories. Sociological Methodology 13.",
    live: (s) =>
      s.people
        .filter((p) => !p.founder)
        .slice(0, 4)
        .map((p) => `${p.name.split(" ")[0]} ${(staffRow(s, p.id).risk * 100).toFixed(0)}%/year`)
        .join(" · ") || "no employees",
  },
  {
    id: "offer",
    grp: "Leadership",
    name: "Job offers: binary logit vs. the outside option",
    drives: "Chance a candidate accepts your salary",
    f: "ΔU = 14 · ln(salary ÷ outside) + 0.015 · (reputation − 30) + remote fit + trait + 0.6\nP(accept) = 1 / (1 + e^(−ΔU))\noutside = ask × hidden factor (lognormal, σ 0.06; strong candidates have better options)\nbefore the interview you see an estimate centred on the ask; offering the displayed ask/counter is a yes (P = 1) for that work mode and country\na refusal names the displayed ask for that mode/country; matching the counter is final and never raises it again\ncontractor and freelance hires invoice the base at the b2b rate (pay × (1 + ½ employer SS), freelance ×1.15); employee and EOR pay the base; the wage bill and the offer cost match",
    p: [["remote fit", "abroad & remote +0.4 · abroad & on-site −1.2"]],
    ref: "McFadden, D. (1974). Conditional logit analysis of qualitative choice behavior. Raiffa, H. (1982). The Art and Science of Negotiation.",
  },
  {
    id: "vacation",
    grp: "Leadership",
    name: "Holidays: seasonal Poisson requests",
    drives: "When people ask for time off; how rest restores them",
    f: "λ(t) = 0.0128 × season(month) × (days left ÷ 22) × (2 if fatigue > 60)\nseason: Jan .5 · Jun 1.2 · Jul 2.2 · Aug 3.5 · Dec 2.0\nrequest: 5 or 10 working days, starting 10–35 days later\nrefuse: morale −6 · move two weeks: −2 · back from holiday: +4\nunused > 6 days on 1 January: morale −5\non holiday hours = 0, so fatigue decays with Banister's τ = 7 days\nwhen delegated: the person's manager, else the People lead (the Head of People even outside a team, else the People team's lead); the People lead's own request goes to the hired CEO\nyour own days off: 1–10 working days at once, capped at the days left at a job; starts tomorrow",
    p: [["allowance", "22 working days (30 calendar days, Spain)"]],
    ref: "Lewis, P. A. W. & Shedler, G. S. (1979). Simulation of nonhomogeneous Poisson processes by thinning. Naval Research Logistics Quarterly 26(3). Estatuto de los Trabajadores, art. 38.",
  },
  {
    id: "resale",
    grp: "Office & gear",
    name: "Equipment resale",
    drives: "Sale price of a spare item",
    get f() {
      return tr(
        "Launch price × 0.62 per year since launch (at least one year). The game uses its second-hand PC rate for all gear. PCs round to €10 with a €60 minimum, capped at launch price. Other items round to €1 with a €1 minimum.",
      );
    },
    p: [],
    ref: "IAS 16, §62 (diminishing balance).",
  },
  {
    id: "gear",
    grp: "Office & gear",
    name: "Computers: performance by era",
    drives: "How much a machine slows you down as it ages",
    f: "compute index I(y): ×1.52/yr to 2003, ×1.23 to 2011, ×1.12 to 2015, ×1.035 after\nspeed = I(launch year) × class ÷ I(today)\noutput × (1 + 0.06·log₂ speed), clamped 0.82–1.08",
    p: [["class", "netbook .25 · Pentium tower .35 · M1 Pro 2.1"]],
    ref: "Hennessy, J. & Patterson, D. (2017). Computer Architecture: A Quantitative Approach, 6th ed., fig. 1.1. Doherty, W. J. & Thadani, A. J. (1982). The economic value of rapid response time. IBM.",
    live: (s) => `your ${s.people[0].gear.pc}: speed ×${deskOf(s, s.people[0]).speed.toFixed(2)} vs a new machine`,
  },
  {
    id: "screens",
    grp: "Office & gear",
    name: "Screens, chairs, desks, heat",
    drives: "Output, fatigue, sick days and morale from the workplace",
    f: "screens: output × (1 + 0.04·log₂(area ÷ the era's typical screen)), 0.94–1.10 (CRT counts 85%)\ngear output = computer × screen × heat\nergonomics e = chair 0–3 + desk 0–3 + peripherals 0–2 (max 8): fatigue build-up × (1 − 0.03e − 0.03 if standing), sick chance × (1 − 0.08e)\ngear morale = 50 × (computer factor − 1) + 0.5e + 1 with 2+ screens, clamped −4…+4\nJuly–August without air conditioning: output × 0.94\nperks: morale + best item per group (coffee, games, plants…)",
    p: [["typical screen", '15" 1998 → 27" 2018']],
    ref: "Czerwinski, M. et al. (2003). Toward characterizing the productivity benefits of very large displays. INTERACT. Amick, B. C. et al. (2003). Effect of office ergonomics intervention. Spine 28(24). Pronk, N. P. et al. (2012). Take-a-Stand Project. Prev. Chronic Dis. 9. Seppänen, O., Fisk, W. & Lei, Q. (2006). Effect of temperature on task performance in office environment. LBNL.",
  },
  {
    id: "pay",
    grp: "Leadership",
    name: "Your salary: money stress and investment in yourself",
    drives: "What paying yourself more or less does",
    f: "living cost = 1,200 × 1.025^(year − 1998)\nsavings += salary − living cost (every month)\nsalary < living cost with no savings: output and learning × 0.9, morale −8\notherwise morale + 4·log₂(salary ÷ living cost), −6…+5\nsalary ≥ 1.5 × living cost: learning × 1.1 (books, courses)",
    p: [["savings", "can be put into the company as founder capital"]],
    ref: "Mani, A., Mullainathan, S., Shafir, E. & Zhao, J. (2013). Poverty impedes cognitive function. Science 341. Becker, G. S. (1964). Human Capital.",
    live: (s) => `living cost ${life(s).out} · you pay yourself ${s.people[0].salary} · savings ${Math.round(s.savings)}`,
  },
  {
    id: "career",
    grp: "Leadership",
    name: "Your job market",
    drives: "Openings for you, interviews, promotions at an employer, layoffs",
    f: "openings per week ~ Poisson(0.6 × demand × (1 + rep/100))\nP(pass interview) = logistic(0.18 × (skill − level bar + rep/20))\nto poach you, an employer offers 10–25% more than you earn, up to the top of its pay range: 120% of the going rate for the level where the job is (compa-ratio 1.2); if that doesn't beat your pay, no offer comes. “Ask for 15% more” stops at the same top\nannual review: promoted if skill ≥ next bar (pay × band ratio), else +3%\nlayoff hazard per month = 0.4% × max(0, 2 − demand)²",
    p: [],
    ref: "Logit choice as in McFadden (1974); discrete-time hazard as in Allison (1982). Pay ranges of 80–120% of the midpoint: Milkovich, Newman & Gerhart, Compensation. Moving only for better pay from a fixed spread of offers: Burdett & Mortensen (1998), Wage Differentials, Employer Size, and Unemployment, International Economic Review 39(2).",
    live: (s) => (s.jobBoard[0] ? `best opening: pass ${Math.round(chances(s)[0].odds * 100)}%` : "no openings this week"),
  },
  {
    id: "macro",
    grp: "Money",
    name: "The economy: real GDP growth by year",
    drives: "Gigs, projects, credit approval, layoffs",
    f: "demand = e^(0.06·(g − 2.5)) × (1 + tech sentiment)\ng = Spain's real GDP growth that year (2009 −3.8%, 2020 −11.2%)\ntech sentiment: dot-com boom +15–20%, bust −25–30%",
    p: [["used in", "gig and project arrival, loan approval, job openings, layoffs"]],
    ref: "INE / World Bank real GDP series. Okun, A. M. (1962). Potential GNP: its measurement and significance.",
    live: (s) =>
      `growth ${GDP[Math.min(2025, new Date(s.start).getFullYear() + Math.floor(s.day / 365))]}% · demand ×${clientWork(s).demand.toFixed(2)}`,
  },
  {
    id: "price",
    grp: "Products",
    name: "Business models and price elasticity",
    drives: "How price and model change conversion, reach and churn",
    f: "buyers at a price = S(price ÷ market price) ÷ S(1), S(x) = 1 − Φ(m + ln(x) ÷ σ): the most each buyer would pay is log-normal. σ = 0.8 businesses, 0.6 consumers, who are more alike and react more; m is where revenue peaks at the market price: there 1% more on the price loses 1% of the buyers (Lerner)\nconversion × buyers; paying customers a raise is too much for cancel at once, but a licence already sold stays sold\nmarket price = price for its kind × software prices that year (producer price index, 1998 = 1) × rivals × rating\nrivals = e^(Σ A·ln(their price ÷ what their rating is worth ÷ year) ÷ (1 + ΣA)), A = their pull; rating = e^(0.15 × (rating − 3.6)); it moves 15% of the way a month\ngames from before this: buyers go from how they reacted then to this, 25% of the way a month\nreach (Bass p and q) × 1.0 subscription · 1.25 freemium · 0.9 licence · 1.4 ads\nads: churn × e^(0.8 × (ad rate ÷ reference − 1)), max ×8; revenue over a user's stay ∝ rate ÷ churn, highest at rate = reference ÷ 0.8 (×1.25)\nlicence: pays once per new buyer, no recurring revenue\nB2B sales deals close only with the chance that the company would pay the price\nprices are capped at 1,000× the market price",
    p: [
      ["reference prices", "sub €19 · freemium €9 · licence €49 · ads €0.25/user (B2B ×1.5)"],
      ["willingness to pay", "log-normal, σ 0.8 businesses · 0.6 consumers (game settings)"],
    ],
    ref: "Tellis, G. J. (1988). The price elasticity of selective demand: a meta-analysis. J. Marketing Research 25(4). Shampanier, K., Mazar, N. & Ariely, D. (2007). Zero as a special price. Marketing Science 26(6). Huang, J., Reiley, D. & Riabov, N. (2018). Measuring consumer sensitivity to audio advertising: a field experiment on Pandora internet radio. Jedidi, K. & Zhang, Z. J. (2002). Augmenting conjoint analysis to estimate consumer reservation price. Management Science 48(10). Abramowitz, M. & Stegun, I. (1964). Handbook of Mathematical Functions, 7.1.26 (normal CDF). Lerner, A. P. (1934). The concept of monopoly and the measurement of monopoly power. Review of Economic Studies 1(3). Winer, R. S. (1986). A reference price model of brand choice for frequently purchased products. J. Consumer Research 13(2). Mazumdar, T., Raj, S. P. & Sinha, I. (2005). Reference price research: review and propositions. J. Marketing 69(4). Rosen, S. (1974). Hedonic prices and implicit markets. J. Political Economy 82(1). US Bureau of Labor Statistics, producer price index of software publishers (PCU511210511210).",
    links: [["Software producer prices, 1997 to today", "https://fred.stlouisfed.org/series/PCU511210511210"]],
  },
  {
    id: "priceReview",
    grp: "Products",
    name: "Price review",
    drives: "Product → Market: raise, hold or cut; the mail each quarter; the advisor's and the quarterly plan's price advice",
    f: "who: the CMO, else the VP of Sales, the Chief Product Officer, the CEO, or you\nbuyers in a year at another price = S(new) ÷ S(today) × (share at the new price ÷ share today)^0.5, share from the attraction model with rivals as they are\nthey read buyers^r, r = e^(0.3·(1 − skill/100)·z), z fixed for the quarter and product; best price = the one with the most revenue they see, out of 81 between ×0.45 and ×2.2 the market's\nat most 20% a time, unless it's further from the market price; under 3% of a change or 1% more revenue, hold\nranges: as they see it ± their own doubt, too narrow as people's are (Soll & Klayman)\nthe CFO: the highest price that keeps 97% of the best revenue they see; the Chief Product Officer: the lowest\nthe CSO backs whoever is closest to the price they would set; a chief you let do it makes changes of up to 10% alone\nkeeping the old price on a raise: those customers pay it until they leave, at the rate users leave; n ÷ (conversion × buyers at their price) users are theirs, and only the rest count for the new price. Expected in a year: (1 − churn)^12 of today's revenue, the rest at the new price\ngoal: revenue per customer up by what the review's raises would add, from 5% to 15% in the quarter",
    p: [
      ["misreading", "σ 0.3 × (1 − skill/100)"],
      ["steps", "20%"],
    ],
    ref: "Nagle, T. T. & Müller, G. (2018). The strategy and tactics of pricing, 6th ed. Cooper, L. G. & Nakanishi, M. (1988). Market-share analysis. Soll, J. B. & Klayman, J. (2004). Overconfidence in interval estimates. J. Experimental Psychology: Learning, Memory, and Cognition 30(2).",
  },
  {
    id: "rep",
    grp: "Clients",
    name: "Reputation",
    drives: "Client offers, applicants, interview odds; every change is logged with its reason",
    f: "on-time gig +1 (+2 if ≥ €2,000) · project +4 · late delivery −1\nlaunch +2 · press review (score − 6) × 0.8 · launch night −3 to +3\nbrand marketing +0.04 × effort × (1 − rep/120)\npublic support complaints −1 · outage −0.5 to −2 · loan default −10\nrange 0–100",
    p: [],
    ref: "Diminishing returns as in ADBUDG (Little 1970).",
  },
  {
    id: "extension",
    grp: "Clients",
    name: "Asking a client for more time",
    drives: "Deadline extensions on client work",
    f: "P(yes) = logistic(−1.2 + 4·flexibility + 2·(satisfaction − 60)/40 + 1.5·progress − 3·(days asked / deadline) − 1.2·[already late] − 0.9·[asks so far])\nflexibility = type norm (small business ≈ 0.62, big or institutional ≈ 0.3) ± 0.2 personal streak; known after the first job together\nno: 40% of them meet you halfway; otherwise satisfaction −7 (−12 if late)\nyes still costs goodwill: −2 (−4 if late); at most 2 asks per job",
    p: [],
    ref: "Binary logit choice: McFadden, D. (1974). Conditional logit analysis of qualitative choice behavior. Concessions in negotiation: Pruitt, D. G. (1981), Negotiation Behavior.",
  },
  {
    id: "dunning",
    grp: "Money",
    name: "Chasing late invoices",
    drives: "Invoices tab: expected dates, reminders",
    f: "expected payment = due date + (1 − client reliability) × 23 days\nreminder (overdue only, one per 14 days): P(pays within 2–7 days) = 0.6 × (0.5 + satisfaction/200); at-risk invoices recover 15%\neach reminder: satisfaction −1; at-risk invoices are written off after the policy's write-off days (default 120; 0 = never)",
    p: [],
    ref: "Dunning and collections practice; late-payment rules: Directive 2011/7/EU and Ley 3/2004 (60 days max between businesses).",
  },
  {
    id: "collections",
    grp: "Money",
    name: "Collecting unpaid invoices, and payment clauses",
    drives: "Invoices tab: Burofax, Court, Agency; offer clauses",
    f: "burofax (€25, ≥7 days overdue): P(pay in 3–10 days) = 0.75 (0.30 if at risk) + 0.10 late-fee clause + 0.10 code-held clause + 0.15 × legal coverage (≤ 0.95); satisfaction −15\ncourt, before 2001: lawyer €300 + 15% × (1 − 0.4 × legal coverage), 6–12 months, P(win) = 0.70 + 0.15 × legal coverage\nproceso monitorio (from 2001; no lawyer under €2,000, else €150 × (1 − 0.4 × legal coverage)): debtor pays 45% (20–40 days) · ignores 35% → enforcement, recovered 65% + 0.10 × legal coverage (2–6 months) · objects 20% → trial, won 75% + 0.15 × legal coverage (5–10 months, lawyer €400 × (1 − 0.4 × legal coverage) if lost over €2,000)\nagency: no upfront cost, 20% of what's recovered, P = 0.65 (0.40 at risk) in 1–3 months\nlate interest (registered businesses): ECB + 7pp (2005–2012), + 8pp and €40 per invoice (2013+); legal rate 4.25% before 2005\nclauses on new jobs: late fees (P accept 0.65, 0.90 if they owe you) → payment delay ×0.6, default risk ×0.7; code held until paid (P 0.40, 0.75 if they owe you, −0.2 big clients) → default risk ×0.3; clients who never paid default twice as often",
    p: [],
    ref: "LEC 1/2000 arts. 812–818 (proceso monitorio); Ley 3/2004 and Ley 11/2013 (late payment, Directive 2011/7/EU); retention of title clauses.",
  },
  {
    id: "collectionspolicy",
    grp: "Money",
    name: "Automatic collections policy (Finance/Legal)",
    drives: "Finance → Overview and Finance/Client work → Invoices: who chases overdue invoices, thresholds, timeline and outcomes",
    f: "[#278] actors: reminders: CFO/Finance seat holder when held, else the best finance-department person (level, leadership, sales skill); formal demands/court/agency: General Counsel/legal seat holder, else best legal person, fallback finance person; if neither exists the policy does nothing\npolicy: enabled (default on), remindAfter default 7 days (0–90), demandAfter default 0 = never (when on, ≥7), escalateAfter default 0 = never (when on, ≥30), escalateTo agency (default) or court, minAmount default €100 (0–€1,000,000), writeOffAfter default 120 days (0–730; 0 = never; at-risk invoices only). Values are clamped on save/action\ndaily order: resolve pending collection steps (collectionsTick), then auto policy, then payment/write-off filter\nauto rules per overdue invoice: skip if not yet due, below minAmount, at-risk and at/after write-off, already in court/agency, or waiting for a burofax reply; if a burofax failed and escalateAfter > 0 and overdue ≥ escalateAfter: skip non-at-risk clients with satisfaction ≥ 65 (relationship guard), require expected recovery × amount > cash cost (burofax €25; court = courtCost; agency fee only on success), then chase court/agency through the normal staged action; else if demandAfter > 0 and overdue ≥ demandAfter: require canChase (≥7 days, cash) and expected recovery × amount > €25, send formal demand; else if overdue ≥ remindAfter and at least 14 days since last reminder and (at-risk or satisfaction > 5): send the normal polite reminder (satisfaction −1)\nexpected recovery probabilities reuse the collections model: burofax min(0.95, 0.75 or 0.30 at risk + 0.10 late clause + 0.10 code-held + 0.15 legal coverage); monitorio court 0.45 + 0.35 × min(0.95, 0.65 + 0.10 legal) + 0.20 × min(0.95, 0.75 + 0.05 late clause + 0.15 legal); pre-2001 court 0.70 + 0.05 late clause + 0.15 legal; agency 0.65 (0.40 at risk) + 0.10 code-held\nhistory: every manual and automatic reminder, demand, court/agency step and outcome (sent/filed/paidSoon/willCheck/ignored/recovered/failed/writtenOff/paid) is appended to Client.dunning with day, invoice id/title, actor id/name/role, auto flag, cost/amount/extra (cap 120 per client) — #271 timeline data and grouped-per-customer history (Client work Clients and invoices, Finance Invoices, Legal Client collections & court) with expandable timelines, actor/result labels and direct next-action buttons on overdue invoices; automatic day digest is one feed item; manual buttons still call the same functions without policy",
    p: [
      ["default", "reminders only"],
      ["remind after", "7 days, repeat ≥ 14 days"],
      ["formal demand", "off by default (min €25, ≥ 7 days)"],
      ["escalation", "off by default (≥ 30 days, after failed burofax)"],
      ["minimum invoice", "€100"],
      ["write-off at risk", "120 days (0 = never)"],
    ],
    ref: "Dunning and collections practice: Directive 2011/7/EU, Ley 3/2004 (late payment), LEC 1/2000 arts. 812–818 (proceso monitorio). Expected-value decision rule: Bernoulli (1738), Specimen theoriae novae de mensura sortis; Raiffa (1968), Decision Analysis. Policy delegation follows the existing Finance/Legal capacity model and legal coverage (see Legal and Collecting unpaid invoices).",
    links: [
      ["Ley 3/2004", "https://www.boe.es/buscar/act.php?id=BOE-A-2004-21826"],
      ["LEC 1/2000", "https://www.boe.es/buscar/act.php?id=BOE-A-2000-323"],
      ["Expected value", "https://en.wikipedia.org/wiki/Expected_value"],
    ],
    live: (s) => {
      const p = s.collections ?? {};
      const n = s.receivables.filter((i) => s.day > i.due).length;
      return `${n} overdue · policy ${p.enabled === false ? "off" : "on"} · reminders after ${p.remindAfter ?? 7} days · demand ${p.demandAfter || "never"} · escalate ${p.escalateAfter || "never"} (${p.escalateTo ?? "agency"}) · min ${p.minAmount ?? 100} · write-off ${p.writeOffAfter ?? 120}`;
    },
  },
  {
    id: "legal",
    grp: "Company",
    name: "The Legal department and its effects",
    drives: "Company → Legal; contract clauses; rival lawsuits; client collections",
    f: "lawyer capacity = Σ (0.3 + 0.7 × back-office skill) × min(1.15, morale ÷ 75) × (CEO management boost × General Counsel department boost up to 4%), using sales 70% and organisation 30%; the General Counsel counts as a lawyer themselves\nlegal coverage = min(1, capacity × 150 ÷ staff) × (0.5 + 0.5 × best lawyer's skill); ≈1 in-house lawyer per 150 staff (ACC benchmark ≈0.5–1 per 100 at tech firms)\ncontractor inspection risk × (1 − 0.5 × coverage) and fine × (1.3 − 0.25 × coverage)\nsubsidiary setup cost × (1 − 0.4 × coverage) and setup days × (1 − 0.3 × coverage)\ncontractor IP claim win chance = 0.45 + 0.30 × coverage\nrival lawsuit: settlement demand × (1 − 0.2 × coverage), defence fees × (1 − 0.4 × coverage)\nclient collections: burofax success +0.15 × coverage, court costs × (1 − 0.4 × coverage), court enforcement +0.10 × coverage, court-order/trial win +0.15 × coverage\n[#272] General Counsel goals: legal coverage to 60% while below it; zero at-risk contractors while any exist; every contract on the current template while any differ",
    p: [
      ["one lawyer", "≈150 staff"],
      ["best lawyer", "skill scales coverage"],
      ["coverage", "0–100%"],
    ],
    ref: "Association of Corporate Counsel, Chief Legal Officers Survey (in-house legal department staffing benchmarks: about 0.5–1 lawyer per 100 employees at technology companies); Priest, G. L. & Klein, B. (1984), The Selection of Disputes for Litigation, Journal of Legal Studies 13(1). Game tuning: coverage effects follow the existing legal-counsel coefficients in employment and contract claims.",
    links: [
      ["ACC legal department benchmarks", "https://www.acc.com/"],
      ["LEC 1/2000", "https://www.boe.es/buscar/act.php?id=BOE-A-2000-323"],
    ],
  },
  {
    id: "migration",
    grp: "Products",
    name: "Moving a live product to new technology",
    drives: "Product → Tech: Move",
    f: "nothing to build or move for their role on a live product: engineers answer tickets (if any wait) and run the servers; designers help marketing\none layer at a time (backend, web frontend, apps, database, hosting)\neffort = (4 + 1.6 × shipped features) × layer weight (backend 1, apps 1, frontend 0.8, database 0.6) points, + 30% QA\nhosting is a rehost (lift and shift): 0.5 + 0.05 × shipped features points (a point is a person-day of 8 hours), + a smoke test (30%, at least a quarter of a day)\nengineers split their product time by the priorities: new features, fixing bugs, refactoring and the move (its own slider, default 0.5)\nat switch-over: code quality = new stack's (performance + reliability) × 5 averaged; debt × 0.55 (database × 0.85, hosting unchanged); hidden regressions += 0.5 × features × weight\nrating breakdown: each driver's stars = r̂(x) − r̂(x − term), r̂ = 1 + 4·logistic(x)",
    p: [],
    ref: "Fowler (2004) Strangler Fig Application; Spolsky (2000) Things You Should Never Do, Part I; Gartner (2010) the five Rs of cloud migration, and AWS (2016) the six Rs: rehost (lift and shift) is the cheapest.",
  },
  {
    id: "care",
    grp: "People",
    name: "Support skill",
    drives: "how many tickets a person answers a day",
    f: "Δcare per day = learning rate × (share of time on support or account management + 0.02 if on client work) × (100 − care)/100\ntickets answered a day = 40 × labour × time × (0.3 + 0.7 × min(1, (0.7·support + 0.15·sales + 0.075·code + 0.075·ops)/100)): a top specialist ≈ 40, a Junior ≈ 18, an engineer helping out ≈ 12\nstarting level: support staff 25 + 12 × level; others 4 + sales/4",
    p: [],
    ref: "Same exponential learning curve as the other skills (Thurstone 1919); tenure effects on service productivity: Batt (2002), Managing customer services, Academy of Management Journal.",
  },
  {
    id: "promoraise",
    grp: "Leadership",
    name: "Promotion raises are negotiated",
    drives: "The salary that comes with a promotion",
    f: "they expect: max(current × 1.10, current + ½·(0.9 × market pay for the new level − current)), ×1.05 if ambitious, at most current × 1.4\nP(accept) = logistic(14·ln(offer / expected) + 2): ≈88% at their number, ≈60% at 10% under, 0 for a pay cut\nturned down: they name their number; morale on acceptance += clamp(12 + 60·ln(offer / expected), 2, 22)",
    p: [],
    ref: "Gibbs, M. & Hendricks, W. (2004). Do formal salary systems really matter? ILR Review (promotion raises); binary logit as in job offers (McFadden 1974).",
  },
  {
    id: "switching",
    grp: "People",
    name: "Context switching between projects",
    drives: "Time lost when a team works on several products and gigs",
    f: "time left for real work with n products/client jobs at once: 1 → 100%, 2 → 80%, 3 → 60%, 4 → 40%, 5+ → 25%\n[M119] a team takes up to 2 products per person; with more than 2 projects each person gets 1–2 of them by a Hungarian assignment (Kuhn 1955): 2 slots per person, each project gets slots ∝ its share of the work (≥1), fit = 3·(was already on it) + 1.5·(share of the product's stack they know); re-solved weekly or when people/projects change\nops run one platform (shared tooling, one on-call rota): they lose a quarter as much (4 products → 85%)\nsupport, sales and marketing pool their queues: they lose half as much (2 → 90%, 4 → 70%)\nat most 4 products per team",
    p: [],
    ref: "Weinberg, G. M. (1992). Quality Software Management, Vol. 1: Systems Thinking. Dorset House.",
  },
  {
    id: "angels",
    grp: "Money",
    get name() {
      return tr("Angel pitches");
    },
    get drives() {
      return tr("Finance → Investors");
    },
    get f() {
      return tr(
        "Logistic model: odds = (0.45 / 0.55) × market climate × 2ⁿ. Chance = odds / (1 + odds), limited to 5–95%. Each of four signals counts once: a beta demo, a launch, two completed contracts for one client, and a founder who knows at least one technology in the product. A launch includes the demo. Investors score the strongest single product. The starting chance and weights are game settings.",
      );
    },
    p: [],
    ref: "UCLA OARC, How do I interpret odds ratios in logistic regression?",
    links: [
      ["UCLA OARC", "https://stats.oarc.ucla.edu/other/mult-pkg/faq/general/faq-how-do-i-interpret-odds-ratios-in-logistic-regression/"],
    ],
  },
  {
    id: "database",
    grp: "People",
    name: "Database skill, DBAs and SREs; specialist jobs for you",
    drives: "Database moves, database outages, the person card's Database skill, Roles, your job offers (#131)",
    f: "database skill at hire: DBAs 30 + 10 × level; developers, ops, QA and founders 0.25 × (code + ops); others 0; learned by doing database work ([M25] curve)\ndatabase work (moving the database) has fit = database skill × tech familiarity × (1 for a DBA, ½ for anyone else: side work [M120]); pace = rate(fit) = 0.3 + fit/100\na database overload's length × min(1, (0.3 + 0.15) ÷ (0.3 + best database skill on call ÷ 100)): a DBA fixes it up to ~3× faster, never slower\nDBAs take backend tasks at 80% and learn coding by doing them; SREs (from 2003) are hired with reliability 40 + 10 × level and do SRE work\nyour job families: Code, Design, Ops, Sales by (skill + 5)²; Reliability (from 2003), Security and Database by skill², so they only come once you have the skill",
    ref: "Beyer, Jones, Petoff & Murphy (2016), Site Reliability Engineering, O'Reilly (the SRE role at Google from 2003). Campbell & Majors (2017), Database Reliability Engineering, O'Reilly (DBA to DBRE). Learning curve: Newell & Rosenbloom (1981).",
    p: [
      ["DBA on database work vs a developer", "≈ 2–3×"],
      ["DBA on backend tasks", "80%"],
    ],
    links: [
      ["Google: Site Reliability Engineering (the book, free online)", "https://sre.google/sre-book/introduction/"],
      [
        "O'Reilly: Database Reliability Engineering",
        "https://www.oreilly.com/library/view/database-reliability-engineering/9781491925935/",
      ],
    ],
    live: (s) => `${s.people.filter((p) => p.role === "dba").length} DBAs, ${s.people.filter((p) => p.role === "sre").length} SREs`,
  },
  {
    id: "security",
    grp: "Products",
    name: "Security: skill, security engineers and teams, the CISO",
    drives: "Products → Security; Team → duties → Security; Leadership → CISO; the person card's Security skill (#130)",
    f: "security skill at hire: security engineers 20 + 10 × level; developers, ops, QA and founders 0.1 × (code + ops); others 0; learned by doing security work ([M25] curve)\nsecurity work runs at rate(security skill) × (CEO management boost × CISO department boost up to 4%); security engineers do it on their team's products, a team with the Security duty on every product it covers\nsecurity maturity m = security effort (averaged over working days) ÷ the product's on-call need, ≤ 1\nbreach cost × (1 − 0.40·m) (−$1.76M of $4.45M with extensive security AI and automation); days to identify and contain = 277 − 108·m\nthe chance of a breach is unchanged (no source gives it by security effort)\nCISO: a level-7 (Executive) security engineer, usual from 50 staff; proposes security maturity +30 points on the least secure live product while it is under 100%, plus hiring a security engineer; lifts security engineers' output up to 4% (leadership). With no security engineers the seat proposes the hire but no security work happens until one joins",
    ref: "IBM Security & Ponemon Institute (2023). Cost of a Data Breach Report 2023: average cost $4.45M; average lifecycle 277 days (204 to identify, 73 to contain); extensive security AI and automation −$1.76M and 108 days shorter; lifecycles under 200 days cost $3.93M vs $4.95M.",
    p: [
      ["cost cut at full maturity", "40%"],
      ["lifecycle", "277 → 169 days"],
    ],
    links: [
      [
        "IBM: Cost of a Data Breach Report 2023 (press release)",
        "https://newsroom.ibm.com/2023-07-24-IBM-Report-Half-of-Breached-Organizations-Unwilling-to-Increase-Security-Spend-Despite-Soaring-Breach-Costs",
      ],
    ],
    live: (s) => `${s.people.filter((p) => p.role === "security").length} security engineers`,
  },
  {
    id: "sre",
    grp: "Products",
    name: "SRE: reliability skill, SRE teams and failed releases",
    drives: "Team → duties → SRE; Products → Reliability (SRE maturity); the person card's Reliability skill (#129)",
    f: "reliability skill at hire: ops 20 + 10 × level; developers, QA and founders 0.2 × ops skill; others 0\nlearning: the exponential learning curve of [M25], at the full rate while doing SRE work and half while running servers\nSRE work runs at rate(reliability skill): a developer at 8 works at 0.38 of the base pace, an ops engineer at 40 at 0.70\nan SRE team (duty SRE) does SRE work on every product it covers; a spent error budget sends developers to it too\nSRE maturity m = SRE effort (averaged over working days) ÷ the on-call need of the product, ≤ 1\nchange failure rate = 53% − (53% − 7.5%) × m; a release's extra incident risk = 0.5 × CFR ÷ 53% (was a flat +50%)",
    ref: "Forsgren, N., Humble, J. & Kim, G. (2018). Accelerate: The Science of Lean Software and DevOps. IT Revolution; DORA, Accelerate State of DevOps Report 2018 and 2019 (change failure rate: low performers 46–60%, elite 0–15%). Beyer, B. et al. (2016). Site Reliability Engineering, O'Reilly. Skelton, M. & Pais, M. (2019). Team Topologies (SRE as a team of its own or within a platform).",
    p: [
      ["change failure, no SRE", "53%"],
      ["change failure, mature SRE", "7.5%"],
    ],
    links: [
      ["DORA research", "https://dora.dev/research/"],
      ["Site Reliability Engineering (book)", "https://sre.google/sre-book/table-of-contents/"],
    ],
    live: (s) =>
      s.products
        .filter((p) => p.stage !== "dev")
        .map((p) => `${p.name}: SRE ${Math.round(reliability(s, p).sre * 100)}%`)
        .join(" · ") || "no live products",
  },
  {
    id: "ebpolicy",
    grp: "Products",
    name: "Error-budget policy and on-call fatigue",
    drives: "Quality → Reliability: feature releases stop while the error budget is spent; night pages tire the on-call engineer (#36)",
    f: "policy (on unless turned off): error budget spent over the last 30 days (down hours > (1 − SLA) × 720 h) → no feature work on the product; its people fix bugs and pay down debt (weight ≥ 1 each) and keep it running (+0.5 for anyone who can do ops); lifted when it's back within budget\nout of hours = 128 of 168 hours a week: an incident (Poisson, uniform in time) falls there with p = 0.76\non call: the week's person in the product's rota (people keeping it running), in turn by week\nnight page: the restore time (≤ 12 h) adds to that person's Banister fatigue as hours worked\nrota guide: ≥ 8 people (one-week shifts, ≤ 25% of the time on call)",
    ref: "Beyer, B., Murphy, N.R., Rensin, D.K., Kawahara, K. & Thorne, S. (2018). The Site Reliability Workbook, O'Reilly: appendix B, Example Error Budget Policy. Beyer, B., Jones, C., Petoff, J. & Murphy, N.R. (2016). Site Reliability Engineering, O'Reilly: ch. 11, Being On-Call (at most 25% of time on call; eight engineers for a single-site rota).",
    p: [
      ["out-of-hours share", "76%"],
      ["rota guide", "8 people"],
      ["night page cap", "12 h"],
    ],
    links: [
      ["SRE Workbook: Example Error Budget Policy", "https://sre.google/workbook/error-budget-policy/"],
      ["SRE book ch. 11: Being On-Call", "https://sre.google/sre-book/being-on-call/"],
    ],
    live: (s) => `${s.products.filter((p) => p.ebHalt != null).length} products with releases stopped`,
  },
  {
    id: "discovery",
    grp: "Products",
    name: "Product managers: testing ideas before building them",
    drives: "Team → Product manager; Products → Backlog → Tested; what each shipped feature adds to the rating (#34)",
    f: "a new idea's worth = 2 (hit), 1 (average) or 0 (unused), a third each (mean 1); MVP and compliance work = 1\nA/B test: n = 2 × 16·p(1−p) ÷ δ², p = the model's conversion (≤ 0.5), δ = 10% of p; days = max(14, 14 × n ÷ users); exact\notherwise 20 customer interviews in 28 days, right 90% of the time\none test per PM at a time, the most-voted untested idea of their team's products\n[#272][#302] a PM's test days = base days ÷ (CEO management boost × CPO department boost), rounded, at least 1; the CPO always tests the backlog across all products, one idea at a time, prioritising products no PM covers\nbacklog with a PM: tested hits first, duds skipped",
    ref: "Kohavi, R., Crook, T. & Longbotham, R. (2009). Online Experimentation at Microsoft. Third Workshop on Data Mining Case Studies (a third of ideas improve their metric, a third flat, a third negative). Kohavi, R., Tang, D. & Xu, Y. (2020). Trustworthy Online Controlled Experiments, Cambridge University Press (sample size rule of thumb after van Belle 2008; run at least a week, ideally two). Griffin, A. & Hauser, J.R. (1993). The Voice of the Customer. Marketing Science 12(1):1–27 (20–30 interviews find 90–95% of needs). Bloom, N. & Van Reenen, J. (2007). Measuring and explaining management practices across firms and countries. QJE 122 (management practices raise output; the same evidence as the executive boosts).",
    p: [
      ["ideas that help", "1/3"],
      ["A/B test, subscription", "60,800 users"],
      ["interviews", "28 days, 90%"],
    ],
    links: [
      ["Kohavi et al. 2009 (Microsoft Research)", "https://exp-platform.com/Documents/ExPThinkWeek.pdf"],
      ["Trustworthy Online Controlled Experiments", "https://experimentguide.com/"],
      ["Griffin & Hauser 1993 (Marketing Science)", "https://doi.org/10.1287/mksc.12.1.1"],
    ],
    live: (s) => `${s.people.filter((p) => p.role === "pm" && !(p.track === "mgr" && p.level >= TOP_MGR)).length} product managers`,
  },
  {
    id: "dealproducts",
    grp: "Company",
    name: "Target company products and due diligence",
    drives: "Ranking / World → Buy companies: product list, product-detail card, seller claims vs verified numbers and merger inheritance",
    f: "[#277] each company for sale gets explicit target product records (category available in the year, business model, stack, features, users, paying, MRR, annual revenue, growth, rating, monthly churn, bugs, debt, uptime, security, stack quality, headcount, 12-week history, changelog) from deterministic FNV hashes of the deal id and product index (no game RNG consumed)\nproduct revenue total = 85% of the deal's annual revenue (services ≈15% end with the deal); each product's share and weights come from index and hash; price = reference price × industry value × 0.78–1.28; users/paying derive from monthly revenue and model conversion; growth = deal growth ± 0.15; rating 2.1–4.95 from bugs and debt; churn = category churn × 0.65–1.55 + bugs/debt; uptime 93–99.98% from bugs/debt; security 15–98 from bugs/debt; stack quality from the chosen stack\nseller claims (shown before due diligence, unverified): users/paying +8–38%, MRR/revenue +10–45%, growth +8–35 pts, rating +0.2–0.7★, churn −20–45%, bugs −25–55%, debt −20–45%, uptime +0.1–0.8 pts, security +10–30%, stack quality +8–25%, 1–2 more features done and fewer backlog; verified truth is revealed by the existing due diligence action (1% of price, ≥ €5k, Akerlof framework)\nrisks after due diligence: churn > 1.45× category, bugs ≥ 10, debt ≥ 28%, uptime < 99.5%, security < 55%, team ≤ 2, rating < 3.3, growth < 0\nweekly history: 12 weekly points backwards from the current figures at the growth rate plus small deterministic noise; claimed history uses claimed figures; merge preserves the verified history and changelog\non merge/purchase: same names, attributes, features, stack, users/MRR/rating and weekly history become the real products; old saves/deals/subs without item records derive the same deterministic records from their counts and figures",
    p: [
      ["history", "12 weeks"],
      ["product revenue", "85% of deal revenue"],
      ["due diligence", "1% of price, ≥ €5k"],
    ],
    ref: "Akerlof, G. A. (1970). The market for lemons: quality uncertainty and the market mechanism. QJE 84(3). Raiffa, H. (1968). Decision Analysis: due diligence as information value. Product category, business model and stack models: engine docs Products / Category market / Tech stack. Deterministic variation: FNV-1a hash (Fowler, Noll, Vo).",
    links: [
      ["Market for lemons", "https://en.wikipedia.org/wiki/The_Market_for_Lemons"],
      ["Due diligence", "https://en.wikipedia.org/wiki/Due_diligence"],
      ["Fowler–Noll–Vo hash", "https://en.wikipedia.org/wiki/Fowler%E2%80%93Noll%E2%80%93Vo_hash_function"],
    ],
    live: (s) => {
      const ds = s.world?.deals ?? [];
      return ds.length
        ? `${ds.length} for sale · ${ds.reduce((a, d) => a + (d.items?.length ?? d.products), 0)} target products`
        : "no deals on the market";
    },
  },
  {
    id: "industry",
    grp: "Products",
    name: "Industries a business product is built for",
    drives: "Products → Built for: market size, reference price and the compliance work a product needs (#33)",
    f: "market = category market × industry share of enterprises (retail 18.1%, professional services 15.6%, construction 12.1%, health 7.3%, manufacturing 6.7%, hotels and restaurants 6.1%, administrative services 5.7%, repairs and personal services 5.5%, real estate 4.8%, transport 4.4%, education 2.9%, finance 2.7%, media and publishing 0.9%, energy and utilities 0.8%)\nreference price × value added per enterprise ÷ the business-economy average €312k (energy and utilities 4.73, manufacturing 3.60, finance 3.34, transport 1.45, administrative services 1.02, retail 0.87, media 0.72 (film, TV and broadcasting: publishing's value added is confidential), real estate 0.56, repairs and personal services 0.12, health 0.81, construction 0.55, professional services and hotels 0.46, education 0.24)\nrules with required work: health (security level from 1999, GDPR art. 9 from 2018), education (GDPR art. 8 from 2018), finance (DORA from 2025); each joins the backlog a year before it applies, and no new customers there until it ships\nno fit bonus: a specialist sells to fewer, richer buyers, nothing more",
    ref: "Eurostat, Structural business statistics: enterprises by detailed NACE Rev. 2 activity (sbs_ovw_act), EU-27, 2022: enterprises (ENT_NR) and value added (AV_MEUR) by section (media: divisions J58–J60; personal services: S95–S96; utilities: D and E together), over B–S excluding O and S94. Directive 2008/104 (temporary agency work); Directive (EU) 2015/849 (4th AML Directive); Directive (EU) 2019/790 art. 15 (press publishers' right); Directive (EU) 2022/2555 (NIS2). Real Decreto 994/1999 and 1720/2007 (Spain, security levels); Regulation (EU) 2016/679 arts. 8–9 (GDPR, applicable 25 May 2018); Regulation (EU) 2022/2554 (DORA, applicable 17 January 2025); Directive (EU) 2015/2366 (PSD2); Regulation (EU) 2017/745 (MDR); PCI DSS 1.0 (December 2004).",
    p: [
      ["finance share", "2.7%"],
      ["finance price", "×3.34"],
      ["education price", "×0.24"],
    ],
    links: [
      ["Eurostat sbs_ovw_act", "https://ec.europa.eu/eurostat/databrowser/view/sbs_ovw_act/default/table"],
      ["DORA, Regulation 2022/2554 (EUR-Lex)", "https://eur-lex.europa.eu/eli/reg/2022/2554/oj"],
      ["GDPR, Regulation 2016/679 (EUR-Lex)", "https://eur-lex.europa.eu/eli/reg/2016/679/oj"],
      ["Real Decreto 1720/2007 (BOE)", "https://www.boe.es/buscar/act.php?id=BOE-A-2008-979"],
    ],
    live: (s) => {
      const t = s.products.filter((p) => p.industry).map((p) => `${p.name}: ${p.industry}`);
      return t.length ? t.join(" · ") : "no product built for one industry";
    },
  },
  {
    id: "family",
    grp: "Life",
    name: "Partner and children",
    drives: "Personal → Family: meeting someone, moving in, children, their cost and your leave (#30)",
    f: "meeting someone while you look: h = 2 × (1 − ((1 − 0.518) ÷ (1 − 0.024))^(1/192)) ≈ 0.73% a month (share in a couple 2.4% at 18–24 → 51.8% at 25–49, Spain 2019; half of singles aren't looking)\nmoving in: your partner pays half the home\nconceiving a month = 13.5% × fecundability ratio (1 at 21–24, 0.91, 0.88, 0.87, 0.82, 0.60, 0.40 at 40–45); birth 280 days later\nchild = €587/month 2018, €672 2022, €758 2024 (halved with a partner at home), ±2.5% a year outside\nleave (Spain): birth parent 16 weeks; other parent 2 days → 15 days (24 Mar 2007) → 4 weeks (2017) → 5 (5 Jul 2018) → 8 (1 Apr 2019) → 12 (2020) → 16 (2021); taken = no work",
    ref: "Eurostat LFS lfst_hhindws (persons by household composition, Spain 2019). Pew Research Center (2020), Nearly half of U.S. adults say dating has gotten harder (half of singles not looking). Wesselink, A.K. et al. (2017). Age and fecundability in a North American preconception cohort study. AJOG 217(6):667.e1–8. Save the Children España, El coste de la crianza (2018, 2022, 2024). Estatuto de los Trabajadores art. 48; Ley Orgánica 3/2007; Real Decreto-ley 6/2019.",
    p: [
      ["meeting someone a month", "0.73%"],
      ["conceiving a month at 21–24", "13.5%"],
      ["child a month (2024)", "€758"],
    ],
    links: [
      ["Eurostat lfst_hhindws", "https://ec.europa.eu/eurostat/databrowser/view/lfst_hhindws/default/table"],
      ["Wesselink et al. 2017 (PubMed Central)", "https://pmc.ncbi.nlm.nih.gov/articles/PMC5712257/"],
      [
        "Save the Children: El coste de la crianza 2024",
        "https://savethechildren.es/sites/default/files/2024-12/El_coste_de_la_crianza_2024_ok.pdf",
      ],
      ["Real Decreto-ley 6/2019 (BOE)", "https://www.boe.es/buscar/act.php?id=BOE-A-2019-3244"],
    ],
    live: (s) => (s.family ? `${s.family.partner ? "partner" : "single"} · ${s.family.kids.length} children` : "single"),
  },
  {
    id: "age",
    grp: "Life",
    name: "Your age and coming of age",
    drives: "Life (your age); leases, cars, loans and company registration before 18 (#30)",
    f: "age = 17 + days played ÷ 365.25\nuntil 18: no lease or property, no driving licence (so no car), no loan, no limited company as director (the UK: 16); a sole-trader registration is open at 16+ with your parents' consent",
    ref: "Spain: Código Civil arts. 315 (majority at 18) and 1263 (minors' contracts); RD 818/2009 Reglamento General de Conductores art. 4 (B licence at 18); Ley de Sociedades de Capital art. 213 (directors); Ley 20/2007 del Estatuto del Trabajo Autónomo art. 9 (self-employment from 16). UK: Companies Act 2006 s.157 (directors from 16).",
    p: [
      ["start age", "17"],
      ["age of majority", "18"],
    ],
    links: [
      ["Código Civil (BOE)", "https://www.boe.es/buscar/act.php?id=BOE-A-1889-4763"],
      ["Ley de Sociedades de Capital, art. 213 (BOE)", "https://www.boe.es/buscar/act.php?id=BOE-A-2010-10544"],
      ["Companies Act 2006 s.157", "https://www.legislation.gov.uk/ukpga/2006/46/section/157"],
    ],
    live: (s) => `age ${Math.floor((s.age0 ?? 17) + s.day / 365.25)}`,
  },
  {
    id: "sex",
    grp: "People",
    name: "Women among candidates",
    drives: "Who applies for your jobs; the laws that depend on sex (#126, #80)",
    f: "P(candidate is a woman) = share of women among the country's employed ICT specialists that year\nEurostat isoc_sks_itsps from 2011 (ISCO-08), interpolated; before 2011 the 2011 value (the ISCO-88 years count a broader group); after the last year, the last value\nUkraine: 24% (DOU salary survey, Dec 2023); countries Eurostat doesn't cover: the EU-27 series\nthe first name is drawn from that sex's names; old saves take the sex from the first name",
    ref: "Eurostat, Employed ICT specialists by sex (isoc_sks_itsps). DOU, salary survey of Ukrainian IT, December 2023.",
    p: [
      ["Spain 2024", "19.6%"],
      ["EU-27 2024", "19.5%"],
    ],
    links: [["Eurostat isoc_sks_itsps", "https://ec.europa.eu/eurostat/databrowser/view/isoc_sks_itsps/default/table"]],
    live: (s) => {
      const st = s.people.filter((p) => !p.founder);
      return st.length ? `${Math.round((100 * st.filter((p) => p.sex === "f").length) / st.length)}% women on your staff` : "no staff yet";
    },
  },
  {
    id: "war",
    grp: "People",
    name: "The war from 2022: Ukraine and Russia",
    drives: "Company → Employment → Ukraine: Diia City; relocations out of Ukraine; staff called up (#80)",
    f: "each person: their recorded sex (#126); of the men, 0.49 ÷ 0.76 are liable for service (150k ÷ 307k liable, IT Ukraine Association, May 2023; men 76% of IT, DOU Dec 2023), drawn once from their id\nfrom 24 Feb 2022: a man working in Ukraine can't relocate abroad (martial law)\ncall-up hazard = 5,000 serving ÷ 150,000 liable ÷ 1.72 years ≈ 1.9% a year per liable person (halved for Diia City residents from 27 Jan 2023: up to half reserved); called up = away, unpaid, can't be dismissed\nDiia City (from 8 Feb 2022): employer contribution = 22% × minimum wage (6,500 UAH 2022, 6,700 Oct 2022, 7,100 2024, 8,000 Apr 2024, 8,647 2026) instead of 22% × salary\nRussia: partial mobilisation on 1 Oct 2022 = 300,000 ÷ 25 million = 1.2% per liable man, none at accredited IT companies; emigration = 10% of IT staff abroad × 20% who stopped working for Russian firms = 2% quit, half on 24 Mar and half on 1 Oct 2022; IT accreditation (from 10 Oct 2022): profit tax 0% 2022–24, 5% from 2025, employer contributions 7.6%",
    ref: "Russia: Decree 647 (21 Sep 2022); Defence Minister Shoigu (21 Sep and 28 Oct 2022); Ministry of Digital Development (23 Sep 2022); Minister Shadayev to the State Duma (20 Dec 2022); Tax Code arts. 284 §1.15 and 427 §2.2. Ukraine: Presidential Decree 64/2022 (martial law). Labour Code of Ukraine arts. 40 and 119; Law 2352-IX (1 July 2022). Law 1667-IX on stimulating the digital economy (Diia City). Cabinet Resolution 76 (27 Jan 2023, reservation). IT Ukraine Association figures via DOU (14 Nov 2023); DOU salary survey (Dec 2023). Laws on the State Budget (minimum wage).",
    p: [
      ["men in IT", "76%"],
      ["liable for service", "49%"],
      ["call-up a year", "1.9%"],
    ],
    links: [
      ["DOU: about 5,000 IT specialists serving (Nov 2023)", "https://dou.ua/goto/KavY"],
      ["Minfin: Ukraine minimum wage", "https://index.minfin.com.ua/en/labour/salary/min/"],
      ["KPMG: Diia City (2022)", "https://assets.kpmg.com/content/dam/kpmg/ua/pdf/2022/02/Diia-City-en.pdf"],
      [
        "Meduza: Shoigu, 300,000 reservists (21 Sep 2022)",
        "https://meduza.io/en/news/2022/09/21/shoigu-300-thousand-reservists-to-be-drafted-into-army",
      ],
      [
        "Novaya Gazeta Europe: 10% of IT specialists left (20 Dec 2022)",
        "https://novayagazeta.eu/articles/2022/12/20/minister-10-of-it-specialists-left-russia-after-war-broke-out-and-never-returned-en-news",
      ],
    ],
    live: (s) =>
      `${s.people.filter((p) => p.service != null).length} serving${s.diia != null ? " · Diia City" : ""}${s.itAcc != null ? " · IT accreditation" : ""}`,
  },
  {
    id: "roleTools",
    grp: "People",
    name: "Languages and tools by occupation",
    drives: "Job ads, applicant profiles, training and the CV",
    get f() {
      return tr(
        "Tools appear from their release year. Applicants keep their stack and add a tool if needed from the first available group for their occupation (in demand, hot, other). These groups reflect modern O*NET data. The game maps Dreyfus stages to its CV scores at 0, 15, 35, 60 and 80.",
      );
    },
    ref: "Adapted from O*NET® 30.2 Technology Skills, USDOL/ETA (CC BY 4.0), matched to the game catalogue. Dreyfus, S. E. (2004). The Five-Stage Model of Adult Skill Acquisition.",
    p: [],
  },
  {
    id: "roles_product_design",
    grp: "Team",
    name: "Roles: Product vs Design",
    drives: "Team → Roles and Team → Hiring groups: Product manager and UX/UI designer are separate roles",
    f: "[#274] Product manager (role id pm, department product, dossier product): discovery and roadmap ownership; tests backlog ideas before building (about a third become hits, a third duds) and feeds what each feature adds to the rating; no delivery task of its own, duty product.\nUX/UI designer (role id designer, department design, dossier build, task Design): UX/UI and visual design of features and interfaces; takes Design tasks at full pace and helps marketing/support when there is no design work (role matrix idle rule); drives product quality and ratings.\nHiring groups: Product contains product managers only; Design contains UX/UI designers only (one title, one department). Team → Roles separates the same groups and shows each role's 'what they do', what changes, when to hire, career ladder and pay; role names stay English as job titles.",
    ref: "O*NET OnLine: 27-1024.00 Graphic Designers; 15-1255.00 Web and Digital Interface Designers; 11-2021.00 Marketing Managers (product management task inventory). Existing game model: ROLES, roleMatrix, work.ts design and idle rules.",
    p: [
      ["Product manager department", "Product"],
      ["UX/UI designer department", "Design"],
      ["Design task pace (UX/UI designer)", "100%"],
      ["Design skill weight (UX/UI designer)", "100%"],
    ],
    links: [["O*NET 27-1024.00 Graphic Designers", "https://www.onetonline.org/link/summary/27-1024.00"]],
  },
  {
    id: "launch_council",
    grp: "Products",
    name: "Launch council: cross-functional beta advice",
    drives: "Products → beta product → Work tab: launch council advisers and strategy choices",
    f: "[#265] on a beta product (not frozen/closing) each available seat gives one path among polish first, launch now, keep developing features, fix quality and reliability, prepare go-to-market; confidence from leaderSkill (confident >=75, fairly sure >=50, else a hunch). CPO reads delivered feature value vs expected and MVP done; CMO reads projected press score vs SOLID_REVIEW (6.5) and rating; VP Sales reads price vs refPrice (under 80% or over 125% -> go-to-market/polish); CTO reads bugs (>8), debt (>35%), outage and weak rating part; CFO reads runway (<6 months) when finance exists or cash burn; COO reads support wait (>2 days) and bugs; support lead reads expected ticket load/backlog wait. The CEO breaks ties and makes the final call; missing seats are listed and excluded from agreement count. Each path has tradeoffs and a direct action/tab; existing launch readiness notification and eligibility rules are unchanged.",
    ref: "Kahneman, D. & Lovallo, D. (1993). Timid choices and bold forecasts: a cognitive perspective on risk taking. Management Science 39(1). Janis, I. L. (1972). Victims of Groupthink. Houghton Mifflin. Raiffa, H. (1968). Decision Analysis. Existing launch readiness thresholds from #246.",
    p: [],
    links: [],
  },
  {
    id: "notification_center",
    grp: "Company",
    name: "Unified notification center (Inbox)",
    drives: "Mail / Inbox sidebar screen and header Inbox bell; decisions, alerts, mail and news",
    f: "[#259] one Inbox screen merges the former Mail archive and the header Inbox/alerts drawer: all non-routine feed items (mail, decisions, important news) are listed with folders People/Money/Clients/Products/Leadership/Market/Offices/Company, filters All/Unread/To decide, mark-read/mark-category-read and full message detail; the header bell opens this screen instead of a separate drawer. Insights from the existing alert rules (cash, runway, pay, equipment, etc.) appear once in Needs attention with Open/Dismiss; quiet routine news from the last week stays grouped separately; read/unread (covering mail and non-decision important news), decision answers/expiry, WhoLinks/GoLink and readMail/resolve actions stay coherent and old saves keep their feed flags. [#290] alerts are rendered as coloured, severity-marked rows in the same stream instead of a separate block above the list; the list and reader are independent scroll panes (fixed-height on desktop, stacked on narrow screens) so opening any message keeps it visible without scrolling up.",
    ref: "Existing insight/alert model and mailCat rules; notification center follows the field/decision-queue pattern described in issue #259.",
    p: [],
    links: [],
  },
  {
    id: "living_offices",
    grp: "Company",
    name: "Living offices",
    drives: "Company → Offices → Living offices: per-office animated scenes, local time, roster and remote team",
    f: "[#267] each owned/coworking/acquired office and the home office gets an animated isometric scene with the real crew assigned there (on-site and hybrid; remote staff are separated into a remote strip grouped by country/timezone). Presence reuses existing engine rules: sick, holiday, armed service, training course/conference away, notice, work mode and the schedule. Local clock is approximated from city longitude as UTC offset = round(lon / 15 h) (no DST or political timezone database; ambience only), giving each office its own sky, daylight/night darkness and local working hours. Characters reuse the shared avatar look hash (skin, hair style including curly/bun/spiky/bald, glasses, beard and team shirt); gear, chair, desk and office perks come from the same records as the HQ office view. Scene floor dimensions derive from the office m² and desk count (more m² expands the floor, every desk is drawn in a grid from officeSceneShape; home remains the single home desk); sublet desks belong to the tenant, are drawn distinctly and labelled with the tenant's name, are left out of our own seat count and never take our staff, and a whole-office let shows all desks and the tenant as rented out. The accessible roster lists everyone, with current equipment per person and owned office perks shown as chips; remote staff live on their own tab grouped by country/timezone, and contractors, freelancers and EOR staff are labelled with their engagement. Animation can be paused, defaults to paused under prefers-reduced-motion, and all people are buttons that open their card. No new save fields; old saves derive everything from existing offices and people.",
    ref: "City coordinates from GeoNames/lutangar cities.json (CC BY 4.0) as bundled for #270; existing game rules for work mode, schedule, vacation, sickness, service, training and notice; shared Face/looks avatar generator; WCAG 2.2 AA (pause, keyboard-accessible list alternative).",
    p: [
      ["local UTC offset", "round(longitude / 15 h)"],
      ["scene desks", "home 1 · offices: actual m² and desk count"],
      ["Sky phases", "night < 06 / >= 21 · dawn 06–08 · day 08–17 · dusk 17–21"],
    ],
    links: [["GeoNames cities.json (CC BY 4.0)", "https://github.com/lutangar/cities.json"]],
  },
  {
    id: "combobox",
    grp: "Team",
    name: "Searchable grouped dropdowns (teams, people, roles)",
    drives:
      "Team → People row team picker, move selected, hiring/new people join, Client work team, All hands team event, Products built by, Team views team/department/country filters",
    f: "[#273] shared searchable combobox: typing filters options by label, hint or group, case- and accent-insensitive (NFD decomposition then strip combining marks, Unicode UAX #15); groups show Current team / Other teams / No team (or department/country/role); options show context (member count, team colour, title/team, country label); keyboard: ArrowDown/ArrowUp cycle enabled options, Home/End jump, Enter selects the active option, Escape closes and restores the selected label, Tab closes; clear button resets when allowed; ARIA combobox/listbox/option with aria-expanded, aria-controls, aria-activedescendant; no server or external lookup; old values/saves unchanged",
    ref: "WAI-ARIA Authoring Practices Guide, Combobox pattern (listbox popup, aria-activedescendant); Unicode Standard Annex #15, Unicode Normalization Forms (NFD).",
    p: [],
    links: [
      ["WAI-ARIA APG: Combobox pattern", "https://www.w3.org/WAI/ARIA/apg/patterns/combobox/"],
      ["Unicode UAX #15", "https://www.unicode.org/reports/tr15/"],
    ],
  },
  {
    id: "osm_maps",
    grp: "Home",
    name: "OpenStreetMap buildings and offline maps",
    drives: "Company → Offices listings/owned office cards; Personal → Homes listing/live home/rental cards",
    f: "[#270] precomputed OpenStreetMap building snapshots (Overpass API, snapshot 2026-12-25, ODbL) bundled for 15 featured cities (Barcelona, Madrid, Valencia, Lisbon, Berlin, London, Paris, Kraków, Tallinn, Kyiv, Lviv, Kharkiv, Bangalore, Mexico City, Noia): 6 real building footprints per city with id/type/floors/year/address/name when tagged. Listings/homes/offices pick a deterministic building from the city's bundled set (FNV hash of listing seed and home/office kind; compatible types preferred), stored in optional osmId for new saves; old saves derive from city + seed without migration. Other cities show an OSM city-centre tile map from precomputed city coordinates and district/price data, with no invented building geometry; detailed building snapshots cover the 15 featured cities. Footprint area from lat/lon ring: local equirectangular projection (111,320 m/deg; longitude scaled by cos(lat)) and shoelace area. Modern OSM geometry is used as representative stock; building age is shown only when start_date/year is tagged, never inferred. OSM attribution and map link are visible; maps are inline SVG, no tile requests or tracking. Prices/rents stay on the existing cited city/neighbourhood indices (CBRE/JLL/Cushman & Wakefield, Idealista/Immowelt/Rightmove etc. in districts); building tags enrich display (footprint, floors, address), while rent/buy behavior keeps the existing hedonic/cycle models.\n[#270] rooms and bathrooms derived from type and m²: room/studio 1 room+1 bath; flat/attic max(1,min(6,round((m²−20)/28))) rooms and 2 baths from 140 m²; house max(3,min(7,round((m²−25)/27))) rooms and 2 baths (3 from 180 m²); price and rent continue to scale by m² (hedonic €/m² × area × neighbourhood × condition × city), so more rooms/larger homes cost/rent proportionally more",
    ref: "OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright); Overpass API; WGS84 local equirectangular projection; shoelace polygon area. Real-estate price sources unchanged: see City markets and Homes entries (CBRE/JLL/Cushman & Wakefield 2019; INE/MITMA; neighbourhood indices).",
    p: [
      ["featured map cities", "15"],
      ["real buildings per city", "6"],
      ["OSM snapshot", "2026-12-25"],
      ["coordinate projection", "equirectangular local"],
      ["attribution", "© OpenStreetMap contributors"],
    ],
    links: [
      ["OpenStreetMap copyright", "https://www.openstreetmap.org/copyright"],
      ["Overpass API", "https://overpass-api.de/"],
    ],
  },
  {
    id: "expanded_cities",
    grp: "Home",
    name: "Expanded city and town coverage",
    drives: "Place search, office/housing market pickers, listings, OSM city-centre maps and local office scenes for 3,161 places",
    f: "[#287] 2,840 additional towns/cities from GeoNames cities15000 (CC BY 4.0, downloaded 2026-12-26) are bundled with id x<geonameid>, name, country, lat/lon, population, admin-1 region name and business language (firmLang). Selection: every candidate with population >= 200,000, every national capital, the five most populous remaining places per game country, plus requested Ivano-Frankivsk and Bern. Coordinates/population/regions are real GeoNames data; no place-specific rent or price is invented: rent €/m², sale €/m², coworking desk and pay index are inverse-distance weighted from the curated city anchors in the same country using Shepard (1968) weights 1/(distance_km + 20)²; the historical price cycle is copied from the nearest curated anchor; countries with one anchor reuse its values. District names use the existing documented genericAreas fallback in the country's business language. Detailed OSM building footprints stay limited to the 15 featured cities; all expanded towns get the city-centre OSM tile map (zoom 13) and address/neighbourhood fallbacks; existing 321 curated city ids and market data are unchanged (ten wrong curated coordinates corrected). Old saves keep loading; expanded ids are stable.",
    ref: "GeoNames cities15000 and admin1CodesASCII (https://download.geonames.org/export/dump/, CC BY 4.0); Shepard, D. (1968). A two-dimensional interpolation function for irregularly-spaced data. Proceedings of the 23rd ACM National Conference, 517–524. Curated market anchors: CBRE/JLL/Cushman & Wakefield 2019 and the national sources described in City markets / Atlas entries.",
    p: [
      ["expanded places", "2,840"],
      ["total searchable places", "3,161"],
      ["IDW weights", "1 / (distance km + 20)²"],
      ["detailed OSM buildings", "15 curated cities"],
      ["expanded map", "OSM city-centre tiles, zoom 13"],
    ],
    links: [
      ["GeoNames cities15000", "https://download.geonames.org/export/dump/"],
      ["GeoNames CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"],
      ["Shepard (1968)", "https://doi.org/10.1145/800186.810616"],
    ],
  },
  {
    id: "skills10",
    grp: "People",
    name: "Thirteen skills, rated from O*NET",
    drives: "Career → My CV, person cards, Team and Organization skill columns (#183)",
    f: "each person stores 13 skills: programming, testing, design, operations, reliability, databases, security, sales, marketing, customer service, people management, financial management, legal\nkept skills: customer service = care, people management = lead, reliability = rel, security = sec, databases = db\nconverted skill = family value × importance(role, skill) ÷ top importance among the family's converted skills\nfamily (Code, Design, Ops, Sales) = Σ skill × importance ÷ Σ importance² / top: gives back the old value exactly\na change to an older value (a course, a test) moves them the next day (kept: copied; converted: scaled)\ntask speed = Σ wₖ·skillₖ over the task's skills with the same weight per family as before (QA: 0.5 testing + 0.5 operations; Frontend: 0.6 programming + 0.4 design; Bugfix: 0.7 programming + 0.15 testing + 0.15 operations…); duties read and train their own (sales, marketing, legal 0.6 + operations 0.4; the CEO's business share split as O*NET rates chief executives)\npractice: skillₖ += rate·wₖ·(100 − skillₖ)/100; transfer of learning lifts the family's other skills so the family grows as before\nmentoring: a mentee also practises, for a tenth of a day, the skill of their job where the mentor is furthest ahead\njob ads ask for three skills (a specialist's own first, then the role's families by O*NET importance); an interview reveals them\nlevel and pay: the role's mix of family values, each an importance-weighted mean of its skills\na team whose best person has under 15 in the skill its work needs gets a warning naming it",
    ref: "O*NET 30.2 Database, U.S. Department of Labor, Employment and Training Administration (USDOL/ETA), Skills and Knowledge files (importance scale), used under the CC BY 4.0 licence. O*NET® is a trademark of USDOL/ETA. Databases is the game's own skill (#131). Transfer of learning: Thorndike & Woodworth (1901), Singley & Anderson (1989), The Transfer of Cognitive Skill. Mentoring: Allen et al. (2004).",
    p: [
      ["skills", "13"],
      ["source scale", "importance 1–5"],
      ["occupations", "16"],
    ],
    links: [
      ["O*NET 30.2 Database", "https://www.onetcenter.org/database.html"],
      ["O*NET database licence (CC BY 4.0)", "https://www.onetcenter.org/license_db.html"],
    ],
    live: (s) => `${s.people.filter((p) => p.skills).length} people with stored skills`,
  },
  {
    id: "privacy",
    grp: "Money",
    name: "Data breaches and data protection law",
    drives: "Products → Security → Data protection; breach costs and fines (#20)",
    f: "monthly breach hazard = 1 − (1 − 0.279)^(1/24) ≈ 1.35% while a product has 10,000+ users\nrecords = min(users, 24,615 × e^N(−0.32, 0.8)); cost = $25,450 × (records ÷ 100)^0.4235 × 1.025^(year−2015) ÷ USD per EUR (a log-log fit: 1,000 records ≈ $67k, 100,000 ≈ $475k; 10M ≈ $3.3M)\nfine: Spain's LOPD from 14 Jan 2000, serious infringement (art. 44.3.h) from €60,101.21 (art. 45), €40,001 from 6 Mar 2011 (Ley 2/2011); GDPR from 25 May 2018 in the EEA and UK: the AEPD's average fine (€48k 2019, €55k 2022), at most max(€10M, 2% of turnover) (art. 83(4)); elsewhere no fine",
    ref: "IBM Security & Ponemon Institute (2018), Cost of a Data Breach Study: Global Overview (hazard, breach size). Verizon (2015), Data Breach Investigations Report, the breach cost model (J. Jacobs). Ley Orgánica 15/1999 (LOPD), arts. 44–45; Ley 2/2011 de Economía Sostenible. Regulation (EU) 2016/679 (GDPR), arts. 33 and 83. CMS GDPR Enforcement Tracker Report, Spain.",
    p: [
      ["breach in 24 months", "27.9%"],
      ["records per breach", "24,615"],
      ["cost of 100 records (2015)", "$25,450"],
      ["cost exponent on records", "0.4235"],
    ],
    links: [
      ["GDPR (EUR-Lex)", "https://eur-lex.europa.eu/eli/reg/2016/679/oj"],
      ["LOPD 15/1999 (BOE)", "https://www.boe.es/buscar/act.php?id=BOE-A-1999-23750"],
      ["CMS Enforcement Tracker Report: Spain", "https://cms.law/en/int/publication/gdpr-enforcement-tracker-report/spain"],
    ],
    live: (s) => `${(s.breaches ?? []).length} breaches`,
  },
  {
    id: "ending",
    grp: "Money",
    name: "Endings, the legacy score and the Top 100",
    drives: "Ranking → Your legacy; the yearly Top 100 feature (#29)",
    f: "endings: step down after the IPO (listed), retire at the top (a year as world #1), sell the company (a buyer's offer), retire (any time); you may play on\nsale: a banker finds a buyer in 3–6 months; price = company value (market value once listed) × (1.2–1.5); you get your share; the board votes if there is one\nlegacy score = (personal net worth + your share × company value) ÷ 1.025^(years since you started)\nTop 100: every 15 January, the year's largest software companies by revenue and your place",
    ref: "Andrade, G., Mitchell, M. & Stafford, E. (2001). New Evidence and Perspectives on Mergers. Journal of Economic Perspectives 15(2) (takeover premiums). The price index follows the game's 2.5% a year (ECB's medium-term target of 2% plus Spain's late-1990s inflation).",
    p: [["takeover premium", "20–50%"]],
    links: [["Andrade, Mitchell & Stafford (2001), JEP", "https://www.aeaweb.org/articles?id=10.1257/jep.15.2.103"]],
    live: (s) => (s.ended ? `ended: ${s.ended.k}, score ${Math.round(s.ended.score)}` : "still playing"),
  },
  {
    id: "board",
    grp: "Money",
    name: "The board of directors",
    drives: "Finance → Investors: board seats, quarterly targets, votes on budgets, the CEO, big sales and the IPO (#27)",
    f: "seats: founders up to 2; each priced round's lead investor 1; an independent from Series B and another from Series C\ntarget each quarter: MRR × g^(1/4), g = 3 in the first two years after the first priced round, then 2 (T2D3)\nconfidence c ← 0.6·c + 0.4·score, score = 100 × min(1, MRR ÷ target), halved with under 6 months of runway; starts at 70\nvote: founders for; each other director for with probability c/100 (a sale: + premium over the broker's value); ties to the chair\nbudget: needs a vote if it leaves under 12 months of runway\nCEO: investors and independents in the majority and c < 45 → warning; c < 35 → vote on an outside CEO, search fee = ⅓ of a year's salary\nsale of a product ≥ 25% of the company's value, or the only live product, and the IPO need the board's vote\n[#155] listing: a listed company is run by a board, at least half independent; one with no board gets one at the IPO, with independents added until they hold the majority",
    ref: "Feld, B. & Mendelson, J. (2011). Venture Deals. Wiley. Kaplan, S. N. & Strömberg, P. (2003). Financial Contracting Theory Meets the Real World: An Empirical Analysis of Venture Capital Contracts. Review of Economic Studies 70(2). Agrawal, N. (2015). The SaaS Adventure (T2D3). TechCrunch. Brown, R. G. (1956). Exponential smoothing for predicting demand. Wasserman, N. (2003). Founder-CEO Succession and the Paradox of Entrepreneurial Success. Organization Science 14(2). Ley de Sociedades de Capital, art. 160(f); Delaware General Corporation Law §271. Spain: Ley de Sociedades de Capital, art. 529 bis (listed companies are run by a board). CNMV (2020), Código de buen gobierno de las sociedades cotizadas, recommendation 17 (at least half independent directors).",
    p: [
      ["confidence weight", "0.4"],
      ["runway floor", "12 months"],
      ["replacement below", "35"],
    ],
    links: [
      ["Kaplan & Strömberg (2003)", "https://doi.org/10.1111/1467-937X.00245"],
      ["Agrawal (2015), T2D3", "https://techcrunch.com/2015/02/01/the-saas-travel-adventure/"],
      ["Wasserman (2003)", "https://doi.org/10.1287/orsc.14.2.149.14995"],
      ["LSC art. 160", "https://www.boe.es/buscar/act.php?id=BOE-A-2010-10544"],
    ],
    live: (s) => (s.board ? `confidence ${s.board.conf}/100, ${s.board.seats.length} seats` : "no board yet"),
  },
  {
    id: "funding",
    grp: "Money",
    name: "Venture funding: rounds, valuation, dilution",
    drives: "Finance → Investors",
    f: "rounds: angel €150k · seed €600k · Series A €4M · B €15M · C €40M · IPO €150M (× 0.6 + 0.4·climate)\nSeed–C: P(term sheet) = climate × (0.45 + 0.5 × traction above the round's bar), 5–95%; no deal: wait 30 days\npre-money = max(round floor × climate, ARR × multiple of the year) × N(1, 0.12)\nmultiples: 1998 8× · 1999 15× · 2000 20× · 2001 3× · 2002 2× … 2008 4× · 2009 3× … 2021 18× · 2023 6×\ndilution: post = pre + investment; each holder keeps pre/post; counter at +33%: accepted 30%",
    p: [],
    ref: "Damodaran, A. Revenue multiples by sector and year (NYU Stern); PitchBook/Crunchbase venture reports; ASCRI (Spain) annual reports; Feld & Mendelson, Venture Deals.",
  },
  {
    id: "countries",
    grp: "Money",
    name: "Country rules: corporate tax and employer social security",
    drives: "Company → Countries; payroll; the yearly corporate tax",
    f: "employer social security = salary × the rate of the country where the person works (their office, else headquarters)\ncorporate tax (SL or SA, once a year) = (profit − losses carried forward) × the HQ country's rate that year\nSpain 2013+: 15% for the first two profitable years · Estonia 2000+: 0% while profits stay in the company\nrates: ES 30%→25% (2008) · DE 52%→38.6% (2001)→29.8% (2008) · GB 31%→19% (2017)→25% (2023) · EE 26%/0% retained · UA 30%→18% (2014) · PL 36%→19% (2004)…",
    p: [],
    ref: "OECD Tax Database (statutory corporate rates, social security contributions); KPMG corporate tax rate tables; Estonian Income Tax Act (2000); Ley 14/2013 (Spain).",
  },
  {
    id: "wages",
    grp: "People",
    name: "Job market by country",
    drives: "Market pay everywhere: asking salaries, pay vs market, morale, resignations",
    f: "market pay = Spanish pay for the level and year × country path × city factor × cycle\ncountry path: dev pay relative to Spain, interpolated between yearly anchors (convergence in Poland, Estonia, Romania; currency crashes: Argentina 2002, the pound 2008 and 2016, the zloty 2009, the hryvnia 2014–15, the real 2015)\ncycle (log): Ornstein–Uhlenbeck, weekly: dx = θ·(target − x)·dt + σ·√dt·ε, θ = 1.2/yr, σ = 0.05/√yr\ntarget = 0.18 × ln(tech demand), the same in every country (#91): booms raise pay, busts lower it\nyour position: compa-ratio = salary ÷ local market; morale moves 4 points per 10% over or under\n[#86] countries without a surveyed path: a floor from national income, fitted by least squares on the 15 surveyed countries: ln(developer pay, € a year) = α + β·ln(GNI per capita, €), β ≈ 0.58 (R² ≈ 0.86); pay is never below the fitted value, so a developer in a poor country earns several times the average income",
    p: [],
    ref: "Uhlenbeck, G. E. & Ornstein, L. S. (1930). On the theory of the Brownian motion. Phys. Rev. 36. Blanchflower, D. & Oswald, A. (1994). The Wage Curve. MIT Press. Anchors approximate Eurostat/OECD ICT earnings at ECB exchange rates. Freeman, R. B. & Oostendorp, R. H. (2000). Wages Around the World: Pay Across Occupations and Countries. NBER Working Paper 8058 (skilled pay rises with income per head with an elasticity below one). World Bank, World Development Indicators: GNI per capita, Atlas method (current US$), NY.GNP.PCAP.CD.",
    links: [
      ["Freeman & Oostendorp (2000), NBER WP 8058", "https://www.nber.org/papers/w8058"],
      ["World Bank: GNI per capita, Atlas method", "https://data.worldbank.org/indicator/NY.GNP.PCAP.CD"],
    ],
  },
  {
    id: "payrange",
    grp: "People",
    name: "Pay by role, ranges, forecast and raises",
    drives: "Team → Job market; every market comparison",
    f: "role pay vs backend: support 0.72, marketer 0.85, QA 0.85, sales 0.88 (base), designer 0.9 (×1.06 from 2012), accountant 0.9, frontend 0.95, ops 1.02 (×1.08 from 2014), mobile ×1.12 in 2009–16\nrange: lognormal around the median, log-sd = √(sd of asks for the level² + 0.08²); P10/P25/P75/P90 at z = ∓1.28, ∓0.67\nposition = Φ(ln(salary ÷ median) ÷ sd)\nforecast: path slope × 1.8%/yr × e^(E[x_t] − x), E[x_t] = target + (x − target)e^(−θt), 80% range from Var = σ²(1 − e^(−2θt))/(2θ)\nheat = cycle level; applicants per post × e^(−4·heat)\nmerit matrix: raise % by performance (vs department peers) × position (quartile), scaled to the budget",
    p: [],
    ref: "WorldatWork, Salary Budget Survey and merit-matrix practice. Hays / Michael Page / Robert Walters salary guides (1999–2024). Stack Overflow Developer Survey (2015–2024). Abramowitz & Stegun (1964) 7.1.26 for the normal CDF.",
  },
  {
    id: "duties",
    grp: "Work",
    name: "Team duties",
    drives: "What each team does on a product; whose gaps are whose",
    f: "duties = any mix of Build, Support, Growth, Ops, Client work (none = a general squad)\non a product, a member's time splits only across buckets their team covers, re-weighted; if their role can do none of them they keep their own job\nworkload weight per product = sum of the covered parts (features/bugs/debt, tickets, servers, users and sales)\nteams with only functional duties cover every live product automatically\na gap is raised only by the team responsible (a specialist team beats a general one) and counts people covering it across all teams\ndeleting a team sends its members to No team: they stay employed and idle until you assign them another team; Team → Teams shows how many employees are with no team, a link to list them and an assign control for each; its open jobs move to the first team left (or wait unassigned if none), its product/contract allocations end (unassigned contracts show on Client work to reassign), and it is removed from organizations and client-work policy; a subsidiary team can be deleted only while another team remains",
    p: [],
    ref: "Skelton & Pais (2019), Team Topologies: stream-aligned vs. platform and enabling teams. Conway (1968), How do committees invent?",
  },
  {
    id: "holidays",
    grp: "People",
    name: "Holiday allowance by country",
    drives: "Holiday requests, the team calendar, unused-holiday morale hit",
    f: "allowance = statutory minimum where they work, in working days: ES 22 · PT 22 · FR 25 · DE 20 · GB 20 (15 in 1998) · IT 20 · PL 20 (26 after 10 years) · EE 20 · UA 17 · RO 20 · IN 15 · MX 6 (12 from 2023) · AR 10 · BR 22 · NG 6\nrequests: Poisson with a seasonal intensity (peaks in August and December)\nan unanswered request lapses on its start date: morale −3\ncompany closure: everyone takes the same days from their allowance (fewer if they lack days), morale +2",
    p: [],
    ref: "Estatuto de los Trabajadores art. 38; Code du travail L3141-3; Bundesurlaubsgesetz §3; UK Working Time Regulations 1998; Kodeks pracy art. 154; Ley Federal del Trabajo art. 76 (2023 reform); CLT art. 130; Nigeria Labour Act s.18.",
  },
  {
    id: "payreview",
    grp: "People",
    name: "Yearly pay review and raise expectations",
    drives: "January pay review; morale of people without raises",
    f: "suggested budget = payroll-weighted expected market move over 12 months + 1.5 points, rounded to 0.5, within 1–10%\nsplit with the merit matrix (performance × position in range)\nskipping: −4 morale for everyone under their market median\nno raise or promotion for 18+ months: −2 morale per further 6 months (max −8; half if paid 10%+ over market)\nbudget the matrix can't use (team already high in range, or the ×3 cap) is spread evenly over everyone but low performers (a general increase)\nred-circled: paid above the top of the range (median × 1.2, a ≈40% range spread) gets no merit and no general raise until the market catches up",
    p: [],
    ref: "WorldatWork Salary Budget Survey; WorldatWork, The WorldatWork Handbook of Compensation, Benefits & Total Rewards (2007), ch. on salary ranges (range spread, red-circle rates); Mercer Total Remuneration Surveys. Adams (1963), Toward an understanding of inequity (equity theory).",
  },
  {
    id: "keep",
    grp: "Work",
    name: "Protected product time",
    drives: "How much client deadlines can take from a team",
    f: "by workload: client deadlines reserve what they need, up to min(90%, 1 − keep) when the team has product work\noffer time estimates use the same cap",
    p: [["keep", "0, 20, 35 or 50%"]],
    ref: "Time-boxing / capacity allocation (Scaled Agile capacity allocation; Reinertsen 2009, The Principles of Product Development Flow).",
  },
  {
    id: "poach",
    grp: "People",
    name: "Competing offers",
    drives: "Recruiters approaching your people",
    f: "monthly hazard = 0.012 × e^(4·heat) × performance (1.8 top, 1.3 strong, 0.8 otherwise) × position (2 under P25, 1 under P50, 0.3 above) × 1.5 if senior+, max 15%\noffer = P50 + (0.4–1.3) × (P75 − P50), at least +8%\nmatch: stays with P = 0.75 + (morale − 50)/200\ncounter: P = logistic(6g − 3.6 + (morale − 60)/20), g = share of the gap you close\nno answer in 7 days: they take it",
    p: [],
    ref: "Burdett & Mortensen (1998), Wage differentials, employer size, and unemployment. Barron, Berger & Black (2006), Selective counteroffers. Boushey & Glynn (2012), There are significant business costs to replacing employees.",
  },
  {
    id: "world",
    grp: "Company",
    name: "Countries and cities",
    drives: "Offices, homes, hiring, taxes, labour law, wages and holidays in 48 countries",
    f: "per country: corporate tax and employer social security by year, days to set up, developer pay relative to Spain by year (at that year's exchange rate), severance, statutory holiday, public holidays, applicant names, talent pool\nremote applicants: country drawn in proportion to its talent pool\ncities: office rent, price and coworking desk (2019) × the local property cycle; homes priced from the city's office prices",
    p: [],
    ref: "OECD Tax Database; KPMG and PwC worldwide tax summaries; World Bank Doing Business (2004–2020); ILO EPLex; Stack Overflow Developer Survey; CBRE, JLL and Cushman & Wakefield office reports.",
  },
  {
    id: "pubhol",
    grp: "People",
    name: "Public holidays",
    drives: "Days off where each person works; the team calendar",
    f: "fixed dates + nth-weekday rules + Easter-based days\nEaster (Gregorian): Anonymous algorithm (Meeus/Jones/Butcher)\nOrthodox Easter: Meeus's Julian algorithm + 13 days\nemployees don't work on their country's holidays; the founder decides for themselves\nUkraine: holidays suspended under martial law from 2022",
    p: [],
    ref: "Meeus (1991), Astronomical Algorithms, ch. 8. National holiday laws of each country.",
  },
  {
    id: "letting",
    grp: "Office & gear",
    name: "Renting out an owned office or subletting a rented one",
    drives: "Tenant offers, lease or sublease income, empty months",
    f: "market rent = local rent per m² (with the property cycle) × m² × condition factor (0.75 needs work → 1.35 prime)\nweekly chance a tenant offers = min(60%, 10% × (ask ÷ market)^−5 × the local cycle)\nexpected wait = 1 ÷ that chance (≈ 10 weeks at market, ≈ 16 at +10%)\nleases of 3–10 years; ending one early costs 3 months' rent\nyou keep paying the mortgage, property tax (0.6%/yr) and upkeep\na rented office can be sublet whole (with the landlord's consent): subleases of 1–3 years, and you keep paying your rent\nwith an accountant: an office empty for 30 days is flagged (then every 90) with their suggested ask, or selling / giving it up",
    p: [],
    ref: "Wheaton & Torto (1988), Vacancy rates and the future of office rents; Rosen & Smith (1983), The price-adjustment process for rental housing and the natural vacancy rate.",
  },
  {
    id: "hr",
    grp: "People",
    name: "Recruiters and HR",
    drives: "Applicants per job post, their quality, and how many people quit",
    f: 'capacity = Σ over people staff (0.3 + 0.7 × skill) × min(1.15, morale ÷ 75) × (CEO management boost × Head of People department boost up to 4%), skill = 0.7·people + 0.3·organisation; the Head of People counts as people capacity themselves\nin-house channel: no fee; applicants/day = 0.45 × min(1.4, recruiter coverage) × the usual pull (pay, mode, reputation)\nbrief (job handed over): weekly, the recruiter interviews all applicants; read of skill = true + N(0, 15·(1 − best recruiter skill)); offers the top read ≥ your bar at their real number if ≤ your max; asks you about strong ones above it; reports "no match" after 45 days\nrecruiting coverage = min(1, capacity × 12 ÷ open roles): one recruiter runs ≈ a dozen roles\napplicants per post × (1 + 0.8 × coverage): sourcing instead of waiting\nwith chance 0.6 × coverage they meet two and send you the stronger (✓ screened)\nHR coverage = min(1, capacity × 60 ÷ staff): ≈ 1 HR person per 60 people\nquit hazard × (1 − 0.2 × HR coverage)\nwith HR: a probation review 10 days before probation ends (output percentile, morale, severance now vs after)\nwith HR: an exit interview names the two biggest morale drags behind a resignation\n[#272] Head of People goals: morale to 75 while under it; headcount to the next band or what the work asks for; revenue per employee when under 80% of benchmark; pay everyone at least 92% of local market when morale is already 75+ and someone is under it\n[#301] team asks, insights and Team → Hiring advise a recruiter when at least 4 positions are open and recruiting coverage is under 85% or at most one non-executive recruiter carries the load; one recruiter runs about a dozen open roles at a time (SHRM/Bersin)',
    p: [],
    ref: "Brogden (1949), When testing pays off; Schmidt & Hunter (1998), The validity and utility of selection methods in personnel psychology, Psychological Bulletin 124(2); Bauer (2010), Onboarding new employees, SHRM Foundation; Bloomberg BNA HR department benchmarks (HR staff ≈ 1.4–1.7 per 100 employees); Lee & Mitchell (1994), An alternative approach: the unfolding model of voluntary employee turnover, Academy of Management Review 19(1).",
    live: (s) => {
      const { people: c, recruiting, hr, keeps } = backOffice(s);
      return c.cap
        ? `capacity ${c.cap.toFixed(2)} · recruiting coverage ${Math.round(recruiting.coverage * 100)}% · HR coverage ${Math.round(hr * 100)}% · quits ×${keeps.toFixed(2)}`
        : "no recruiter: you hire and look after people yourself";
    },
  },
  {
    id: "budget",
    grp: "Money",
    name: "Department budgets",
    drives: "The yearly budget draft, over-budget warnings, and whether leads may hire",
    f: "lines: each team's salaries (+ its share of employer social security), then Recruiting, Office, Infrastructure, Training, Legal & admin, Finance, Other\nmethod by accountant skill (Hyndman & Athanasopoulos): skill < 45 → naïve (last month); 45–70 → 3-month average; ≥ 70 or a Finance Manager → average + commitments\nEquipment line = machines, desks, perks, renovations (capex); planned = open jobs × standard kit + machines < 40% of today's speed × a new PC\nhistory: each January the past year is filed: budget vs monthly average actually spent, per line\npayroll and rent lines are exact (rounded up to €50); only estimated lines carry the accountant's error ε·σ(skill)\nleft (team) = budget − payroll today; hires that fit ≈ left ÷ (Regular market pay × role factor × 1.3 for employer social security)\nleft (other) = budget − spent this month; for the year: 12 × budget − spent so far\ndraft (5 January, or any time) = today's payroll per team × (1 + 85% of the merit budget while the pay review is still to come), rent + perks, max(hosting, 3-month average), the 3-month average of the rest\nCFO: + open roles × posted salary × ½ for the team that's hiring\nemployer social security is shared over the teams whose employees pay it (not founders or foreign contractors)\neach line × (1 ± the accountant's error, ½ × (4% + 14% × (1 − skill)))\nvariance = actual ÷ budget − 1; flagged after each month closes if > +10% and > €300\na lead with delegated hiring posts a job only if the team's headroom ≥ 1.25 × the market salary",
    p: [],
    ref: "Horngren, Datar & Rajan, Cost Accounting: A Managerial Emphasis (flexible budgets and variance analysis); Wildavsky (1964), The Politics of the Budgetary Process (incremental budgeting).",
    live: (s) => {
      const b = budgetNow(s);
      return b ? `${b.y} budget ${Math.round(budgetTotal(b))}/month over ${Object.keys(b.lines).length} lines` : "no budget this year";
    },
  },
  {
    id: "wfpref",
    grp: "People",
    name: "Where candidates want to work",
    drives: "Each applicant's preferred work mode, the work mode in your offer, and which modes your recruiter may offer",
    f: "preference drawn by year: before 2010 75% on-site / 17% hybrid; 2010–19 55/30; from 2020 25/50, rest remote; people abroad lean remote\nfit (logit units, 14 per ln of pay): match +0.35 · one step off −0.15 · opposite end −0.85\nrevealed by the interview; the recruiter offers the allowed mode that's cheapest to sign",
    ref: "Barrero, Bloom & Davis (2021), Why working from home will stick, NBER w28731: workers value their preferred arrangement at about 5–8% of pay. Discrete-choice acceptance as in [M36] (McFadden 1974).",
    p: [
      ["match", "+0.35"],
      ["opposite", "−0.85"],
    ],
    links: [["NBER w28731", "https://www.nber.org/papers/w28731"]],
    live: (s) => {
      const a = s.jobs.flatMap((j) => j.apps).filter((x) => x.iv && x.pref);
      return a.length
        ? `${a.length} interviewed: ${["onsite", "hybrid", "remote"].map((m) => `${a.filter((x) => x.pref === m).length} ${m}`).join(", ")}`
        : "no interviewed applicants";
    },
  },
  {
    id: "balance",
    grp: "People",
    name: "Leads balance the work",
    drives: "How often a team's split of work is re-tuned, and managers moving people between teams",
    f: "re-tune every max(1, round(14 × (1 − leadership/100))) days with a lead; daily when you run the team; 14 days (a sprint) with nobody\nmonthly, if delegated to a Manager+ : move the longest-serving non-lead of a needed role from a team with 2+ of them and no need, chance 0.5 + leadership/200 that the call is right",
    ref: "Schwaber & Sutherland, The Scrum Guide (two-week sprints, re-planning at each); leadership judgment as in [M42].",
    p: [["no lead", "14 days"]],
    links: [["Scrum Guide", "https://scrumguides.org/scrum-guide.html"]],
    live: (s) => `${s.teams.length} teams`,
  },
  {
    id: "valuation",
    grp: "Money",
    name: "What your property is worth",
    drives: "Estimated value of owned offices, your home and rentals (and their sale price)",
    f: "value = market price for size and area × factors\nhomes: × city cycle vs Spain since bought × wear (1 − 1%/yr, floor 0.85) × tenant (sitting 0.93, in arrears 0.85) × own drift\noffices: × condition (0.75–1.35) × income (let whole: 0.5 + 0.5 × (rent × 12 ÷ 7%) ÷ market, 0.8–1.3) × own drift\nown drift: AR(1) in logs, ρ 0.9 a month, σ 1.2% (≈3% either way)\ntips, at most once a year each: your accountant flags an owned office worth ≥25% more than you paid that is empty or let; an estate agent flags a rental worth ≥30% more than paid, or whose rent after costs ÷ value is below the mortgage rate",
    ref: "Rosen (1974), hedonic prices; Harding, Rosenthal & Sirmans (2007), Depreciation of housing capital, J. Urban Econ.; Case & Shiller (1987), repeat-sales indices.",
    p: [
      ["wear", "1%/yr"],
      ["yield", "7%"],
      ["sitting tenant", "−7%"],
    ],
    links: [["Harding et al. 2007", "https://doi.org/10.1016/j.jue.2006.07.007"]],
    live: (s) => `${s.offices.filter((o) => o.own).length} offices, ${(s.props ?? []).length} rentals${s.home.own ? ", your home" : ""}`,
  },
  {
    id: "exits",
    grp: "People",
    name: "Exit interviews and turnover",
    drives: "Team → Leavers: who left, why, where they went, turnover by year",
    f: "every departure recorded: how (quit, hired away, let go, failed probation), tenure, pay ÷ local market, morale\nwhy: their two worst morale factors when they left, only if a recruiter or HR person held an exit interview\nregretted = top third of their department's output\nturnover = separations in a year ÷ average month-end headcount (this year annualised)",
    ref: "BLS JOLTS separations rate (separations ÷ average employment); Lee & Mitchell (1994), the unfolding model of voluntary turnover. Benchmark: LinkedIn Talent Insights 2018, software ≈13% a year.",
    p: [
      ["regretted", "top 33%"],
      ["underpaid", "< 90% of market"],
    ],
    links: [["BLS JOLTS", "https://www.bls.gov/jlt/"]],
    live: (s) => {
      const t = s.exits?.length ?? 0;
      return `${t} left so far`;
    },
  },
  {
    id: "hometown",
    grp: "Life",
    name: "Where you start",
    drives: "New game → home town: prices, pay, savings, holidays, taxes and the first offices",
    f: "price level = the home city's pay index (Barcelona 100%, Madrid 105%, Kraków 65%, Kyiv 35% …)\nliving costs, utilities, starting savings and job salaries × price level\ngig pay × (½ + ½ × price level): half your clients are abroad\nself-employed contribution: Spain's RETA (and its flat rate) at home; elsewhere RETA × price level\nholidays, labour law, corporate tax and employer social security follow the country",
    ref: "Eurostat comparative price levels (prc_ppp_ind) track wage levels closely across the EU (Balassa–Samuelson effect).",
    p: [],
    links: [["Eurostat price levels", "https://ec.europa.eu/eurostat/databrowser/view/prc_ppp_ind/default/table"]],
    live: (s) => `home: ${s.home.city ?? "bcn"}`,
  },
  {
    id: "platforms",
    grp: "Products",
    name: "Platform shifts: desktop to phones",
    drives: "A consumer product's market ceiling and the Market screen's device line (#28)",
    f: "reach = desktop share × (has a web front end or a desktop app) + phone & tablet share × phone fit\nphone fit: React Native or Flutter = iOS + Android share; iOS or Android alone = that system's share; web only = 0.14 (time in the browser)\nmarket ceiling × reach; content sites, communities, mobile apps and AI assistants only (business software and games keep their audience)\nbelow 80% reach once: a warning to rewrite the client for phones (the existing layer migration)",
    ref: "StatCounter Global Stats (2009–2025), platform market share and mobile OS market share, worldwide, yearly. Flurry Analytics (2015): apps take 86% of time on phones, browsers 14%. Christensen, C. M. (1997). The Innovator's Dilemma. Cusumano, M. (2010). Staying Power: Six Enduring Principles for Managing Strategy and Innovation in an Uncertain World.",
    p: [["web time on phones", "14%"]],
    links: [
      ["StatCounter: desktop vs mobile vs tablet", "https://gs.statcounter.com/platform-market-share/desktop-mobile-tablet/worldwide"],
      ["StatCounter: mobile OS", "https://gs.statcounter.com/os-market-share/mobile/worldwide"],
    ],
  },
  {
    id: "rivals",
    grp: "Products",
    name: "Rivals and market share",
    drives: "Product → Market: competition, your share, why users change; rival news",
    f: "pull A = e^(1.2·(rating − 3.5)) × (price ÷ price for its kind)^(−0.5; businesses −0.3) × brand · share = A ÷ ΣA\nyour market ceiling = category size × interest × your share; extra churn from switching = 1% × Σ rival share × max(0, A_rival ÷ A_you − 1), max 3%\nrating above 4 keeps users: churn × (1 − 0.15 × (rating − 4))\nrivals: users move 10%/month toward size × Bass adoption F(t) × share; entry Poisson, more in hot young markets; share < 3% after a year → 8%/month to close or be bought\nevents: price cut 20% (2%/mo), big release +0.3 (3%/mo), funding brand ×1.4; all revert 4%/month to the norm; prices, to what software costs that year × e^(0.15 × (rating − 3.6))\nmarketer: exact analysis; Marketing Manager or CMO: advice",
    ref: "Cooper & Nakanishi (1988), Market-Share Analysis: attraction models; Bass (1969); Klepper (1996), Entry, exit, growth and innovation over the product life cycle, AER; Reichheld (2003), The one number you need to grow, HBR.",
    p: [
      ["rating weight", "1.2"],
      ["reversion", "4%/mo"],
    ],
    links: [["Klepper 1996", "https://www.jstor.org/stable/2118212"]],
    live: (s) => `${(s.rivals ?? []).filter((x) => x.gone == null).length} rivals active`,
  },
  {
    id: "expansion",
    grp: "Products",
    name: "Where companies come from and where they have offices",
    drives: "Rivals' home countries, their offices abroad and the world ranking's offices; who can poach you locally (#123)",
    f: "pull of market m from country c: A = GDP_m ÷ distance^0.9 (great-circle between capitals; within a country 0.67·√(area/π))\na rival in your market comes from country c with probability ∝ A(your country → c)\na company from c with revenue R has an office in m when R × A(c → m) ÷ (10 × A(c → c)) ≥ €1M a year (1998 money, +2.5%/yr): markets are entered in order of pull, bigger firms reach further\nexpansion follows revenue a year ago (step by step)\na rival without an office in your country poaches 70% less often",
    ref: "Tinbergen, J. (1962). Shaping the World Economy. Disdier, A.-C. & Head, K. (2008). The Puzzling Persistence of the Distance Effect on Bilateral Trade. Review of Economics and Statistics 90(1). Head, K. & Mayer, T. (2002). Illusory Border Effects: Distance Mismeasurement Inflates Estimates of Home Bias in Trade. CEPII WP 2002-01. Anderson, J. E. & van Wincoop, E. (2003). Gravity with Gravitas. American Economic Review 93(1). McCallum, J. (1995). National Borders Matter. AER 85(3). Melitz, M. J. (2003). The Impact of Trade on Intra-Industry Reallocations. Econometrica 71(6). Eaton, J., Kortum, S. & Kramarz, F. (2011). An Anatomy of International Trade: Evidence from French Firms. Econometrica 79(5). Johanson, J. & Vahlne, J.-E. (1977). The Internationalization Process of the Firm. Journal of International Business Studies 8(1). Data: World Bank, GDP (NY.GDP.MKTP.CD), land area (AG.LND.TOTL.K2), capitals' coordinates.",
    p: [
      ["distance elasticity θ", "0.9"],
      ["border effect", "10×"],
      ["office cost", "€1M/yr (1998)"],
    ],
    links: [
      ["Disdier & Head (2008)", "https://doi.org/10.1162/rest.90.1.37"],
      ["Anderson & van Wincoop (2003)", "https://doi.org/10.1257/000282803321455214"],
      ["Eaton, Kortum & Kramarz (2011)", "https://doi.org/10.3982/ECTA8318"],
      ["Johanson & Vahlne (1977)", "https://doi.org/10.1057/palgrave.jibs.8490676"],
      ["World Bank country API", "https://api.worldbank.org/v2/country?format=json"],
    ],
  },
  {
    id: "founders",
    grp: "Products",
    name: "Rival founders and their strategies",
    drives: "Price wars, offers for your products, lawsuits and who poaches your people (#26)",
    f: "each rival has a founder (70% from the country you compete in) with one of Miles & Snow's strategy types\nprospector: poaches staff (3× as likely to be the poacher) and bids for products; analyzer: bids; defender: price wars and lawsuits; reactor: none of these\nprice war: defender cuts 25% when your product reaches 80% of its users, 15%/month, at most every 6 months; fades 4%/month; C-level advice from the CMO, else VP of Sales, else CEO: compares our market share × price matching the rival's new price × the buyers it suits against holding today's price under the attraction model, with the matching/holding ratio read through noise σ = 0.3·(1 − skill/100), and recommends matching when ≥ 1\nbid: prospector or analyzer with ≥ 1.5× your users, 4%/month, once a year per product: broker value × (1.2–1.5)\nlawsuit: defender you've overtaken, 2%/month, once; claim = 5–15% royalty on revenue to date (≥ €20,000 in 1998 money); settlement ask = (60–80% of the claim) × (1 − 0.2 × legal coverage); defence = (€15,000 + 4% of the claim) × (1 − 0.4 × legal coverage), paid up front; claimant wins 50%; loser pays the winner's costs up to a third of the claim; no answer in 30 days = judgement in default",
    ref: "Miles, R. E. & Snow, C. C. (1978). Organizational Strategy, Structure, and Process. McGraw-Hill. Rao, A. R., Bergen, M. E. & Davis, S. (2000). How to Fight a Price War. Harvard Business Review 78(2). Cooper, L. G. & Nakanishi, M. (1988). Market-Share Analysis. Kluwer. Tellis, G. J. (1988). The price elasticity of selective demand: a meta-analysis. Journal of Marketing Research 25(4). Green, D. M. & Swets, J. A. (1966). Signal Detection Theory and Psychophysics. Andrade, G., Mitchell, M. & Stafford, E. (2001). New Evidence and Perspectives on Mergers. Journal of Economic Perspectives 15(2). Priest, G. L. & Klein, B. (1984). The Selection of Disputes for Litigation. Journal of Legal Studies 13(1). Directive 2004/48/EC on the enforcement of intellectual property rights, art. 13. Ley 1/2000 de Enjuiciamiento Civil, art. 394.",
    p: [
      ["price cut", "25%"],
      ["takeover premium", "20–50%"],
      ["claimant win rate", "50%"],
    ],
    links: [
      ["Rao, Bergen & Davis (2000), HBR", "https://hbr.org/2000/03/how-to-fight-a-price-war"],
      ["Andrade, Mitchell & Stafford (2001), JEP", "https://www.aeaweb.org/articles?id=10.1257/jep.15.2.103"],
      ["Priest & Klein (1984)", "https://www.jstor.org/stable/724227"],
      ["Directive 2004/48/EC", "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32004L0048"],
      ["LEC art. 394", "https://www.boe.es/buscar/act.php?id=BOE-A-2000-323"],
    ],
  },
  {
    id: "research",
    grp: "Products",
    name: "Research",
    drives: "Research screen: which technologies your engineers study, and the bugs that ship with new code",
    f: "points a day = Σ full-time researchers 1.5 × (code ÷ 100)² × working time + Σ other engineers the same × innovation time (0, 10% or 20%; their product work shrinks by that share)\ncost = 20 × 1.5^era (Web 1.0, Web 2.0, Cloud, Mobile, Data & ML, AI)\nwhat's next: your queue in order; when it's empty (automatic picks on) the highest score = 100 × products using it + 50 if bleeding edge under them + 20 if a product type needs it + 30 if started + year ÷ 100 − cost ÷ 10\nnew code's latent defects × 0.85 per researched stack part; × 1.25 per unresearched part under 3 years old\nbuild speed × (1 + 0.04 × researched parts of the product's stack); a move to a researched technology × 0.75 work",
    ref: "Rogers (1962), Diffusion of Innovations: innovators bear the risk of early adoption; convex returns to expertise in R&D (Lotka 1926, Price 1963); learning curves: Wright (1936), Argote & Epple (1990); innovation time: 3M's 15% rule (1948), Google's 20% time. Tree and cost rule from the Stackforge prototype.",
    p: [
      ["researched", "×0.85 bugs"],
      ["bleeding edge", "×1.25 bugs"],
      ["speed / layer", "+4%"],
      ["migration", "×0.75"],
    ],
    links: [
      ["Rogers, Diffusion of Innovations", "https://en.wikipedia.org/wiki/Diffusion_of_innovations"],
      ["Argote & Epple 1990, Learning curves in manufacturing", "https://doi.org/10.1126/science.247.4945.920"],
      ["20% time (Wikipedia)", "https://en.wikipedia.org/wiki/Side_project_time"],
    ],
    live: (s) =>
      s.research?.cur
        ? tr("{{count}} researched, researching {{tech}}", { count: s.research.done.length, tech: s.research.cur })
        : tr("{{count}} researched", { count: s.research?.done.length ?? 0 }),
  },
  {
    id: "mresearch",
    grp: "Products",
    name: "Market research for new products",
    drives: "New product → Market research (marketer), recommendation (Marketing Manager/CMO), outlook chart, stack suggestion",
    f: "per category: size = M × interest now; momentum = interest in 2 years ÷ now; newcomer share = A(3.8, market price, your brand) ÷ (that + rivals' pull; estimated rivals if you haven't entered)\ncould earn = size × share × ½ adopted × best model (conversion × price, × reach for free models); ranked by that × momentum (0.5–1.5)\noutlook: forecast = real interest curve × (1 + z·σ·years), z fixed per category and year (±1.2), σ = 12% × (1.2 − marketing skill/100), 80% band ±1.28·σ·years\nstack: 35% speed + 20% reliability + 15% performance + 15% hiring pool − ½ running cost, +2 team knows it, +1.5 researched, −1.5 bleeding edge; required clients enforced",
    ref: "Forecast error grows with the horizon (Makridakis & Hibon 2000, the M3 competition); attraction-model shares (Cooper & Nakanishi 1988); weighted scoring of alternatives (multi-attribute utility, Keeney & Raiffa 1976).",
    p: [],
    links: [["M3 competition", "https://doi.org/10.1016/S0169-2070(00)00057-1"]],
    live: (s) => `${s.people.filter((p) => p.role === "marketer").length} marketers`,
  },
  {
    id: "salesneg",
    grp: "Clients",
    name: "Your salesperson negotiates",
    drives: "Client work → offer → Let them negotiate; the sales autopilot negotiates before signing",
    f: "time: asked when the team's estimate > 85% of the deadline (client patience + 15% × sales skill)\ndeposit and faster payment: asked when the client's habits allow it and sales skill > 35\nprice: estimate of the client's top = top × e^(N(0, 0.3·(1 − skill))); ask = min(pay × 1.25, 95% of the estimate), only if > 3% more\nif the ask is above their top: they walk away with P = logistic(ask/top − 1) × (1 − skill/2), else counter at their top",
    ref: "Raiffa, H. (1982). The Art and Science of Negotiation: bargaining against a hidden reservation price; informed first offers anchor the deal (Galinsky & Mussweiler 2001).",
    p: [],
    live: (s) => {
      const sp = s.people.filter((p) => p.role === "sales").sort((a, b) => b.sk[3] - a.sk[3])[0];
      return sp ? `${sp.name}, sales skill ${Math.round(sp.sk[3])}` : "no salesperson";
    },
  },
  {
    id: "workdays",
    grp: "Clients",
    name: "Deadlines in working days",
    drives: "Client offers and contracts: the deadline counts working days; the due date skips weekends and your country's public holidays",
    f: "offer deadline (working days) = ⌈person-days ÷ crew × 1.2 × patience × (2.5 for beginner jobs)⌉ + 2\ndue date = count that many working days forward from signing, skipping Saturdays, Sundays and public holidays (HQ country)\nteam estimate = person-days ÷ (pace × share × availability), in working days; availability = the team's average of 1 − yearly paid leave ÷ 252 working days (each employee's statutory or policy leave; 1 for the founder, who takes only the holidays you book) (#164)\n\"At this pace\" (a job in progress): pace = each working day's work ÷ that day's share of the team, smoothed by exponential smoothing over ≈2 working weeks (α = 2 ÷ (10 + 1)); days left = work left ÷ (pace × share) × 7 ÷ working days a week. Before 3 working days: work so far ÷ days so far",
    ref: 'Business-day conventions in contracts ("working days" exclude weekends and public holidays), as in EU Regulation 1182/71 on periods, dates and time limits. Exponential smoothing: R. G. Brown, Statistical Forecasting for Inventory Control (1959); Hyndman & Athanasopoulos, Forecasting: Principles and Practice, §8.1.',
    p: [],
    links: [
      ["Regulation 1182/71", "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:31971R1182"],
      ["Simple exponential smoothing (FPP3 §8.1)", "https://otexts.com/fpp3/ses.html"],
    ],
  },
  {
    id: "autoclients",
    grp: "Clients",
    name: "Sales autopilot",
    drives: "Client work → intake policy and Sales autopilot; Team → Organization",
    f: "each weekday, if on, with a salesperson and a client team:\ncandidates = open offers the team qualifies for, with pay ÷ person-days ≥ the policy minimum, job size within the policy limits, finished before the deadline at the risk tolerance (strict 1×, balanced 1.5× if negotiating time is allowed else 1×, bold 2×), no job in progress pushed past its deadline, and not over the team's job limit or share cap\n[#275] intake policy: controlled by the Client work organization director when one exists, else the VP of Sales seat, else the best salesperson; stores who set it and when; fields maxJobs per team (0 = auto 1 per 3 people), maxShare of a team's time on client work, minDay € per person-day (effective margin vs the market day rate), minDays/maxDays person-days, risk tolerance, negotiation permissions, allowed client teams and spread (even by room or fill first team)\nlegacy autopilot minDay/maxJobs/neg are the defaults for old saves; auto-taking caps contract allocations at maxShare and leaves the rest for other work or finding clients; client organization assignment only uses allowed client teams; manual acceptance always remains available with a warning\ntake the best pay per person-day (one a day), up to your job limit\n[#318] one Client work card combines the intake policy with the autopilot on/off; client teams ask for one more person (same role as the biggest remaining task kind, else the common role) when active contracts reach the policy job limit or committed time reaches the share cap and at least one open offer fits the policy rate/size/team; delegated headcount posts that ask weekly like any lead's",
    ref: "Greedy selection by value density (pay ÷ effort), the classic heuristic for knapsack-style job selection (Dantzig 1957).",
    p: [],
    links: [["Knapsack problem: greedy approximation", "https://en.wikipedia.org/wiki/Knapsack_problem#Greedy_approximation_algorithm"]],
    live: (s) => (s.autoClients?.on ? `on, ≥ ${Math.round(s.autoClients.minDay)}/day, up to ${s.autoClients.maxJobs} jobs` : "off"),
  },
  {
    id: "propresult",
    grp: "Property",
    name: "Property result (profit or loss)",
    drives: "Offices and Personal → history of each property: Result",
    f: "result = rent received + what came back (sale net of 5% fees and the mortgage, or the deposit) − paid upfront − renovations − running costs (rent, or mortgage + upkeep; for rentals also owner costs and tax)\nwhile you still own it: + today's value − mortgage left (as if sold now, before fees)",
    ref: "Cash-on-cash accounting of an investment's life: net cash flows plus terminal value (the standard real-estate pro forma).",
    p: [],
    links: [["Cash-on-cash return", "https://en.wikipedia.org/wiki/Cash-on-cash_return"]],
    live: (s) => `${Object.values(s.propHist ?? {}).filter((r) => r.cf && !r.cf.part).length} properties fully tracked`,
  },
  {
    id: "boomerang",
    grp: "People",
    name: "Former employees coming back",
    drives: "Leavers → their card → Ask them back; former staff writing to you; returners in Team → Hiring",
    f: "they reach out: each month, P = 0.6% × clamp(morale when they left ÷ 60, 0.4, 1.5), from 4 months to 4 years after leaving (not if let go)\nyou ask: P(yes) = clamp(45% × clamp(morale ÷ 70, 0.3, 1.3) × (0.3 if let go) × (0.4 in their first 3 months elsewhere) × e^(−months/48), 2%, 80%); once per 6 months\nthey bring their skills on the last day + up to 10 points learned elsewhere (0.35 a month); 35% promoted elsewhere after 14 months\nthey ask max(market, old salary × (1.08 + 0.10 if they left over pay + 0.12 if promoted)); known work: no interview",
    ref: "Swider, Liu, Harris & Gardner (2017). Employees on the rebound: extending the careers literature to include boomerang employment. Journal of Applied Psychology 102(6). Workplace Trends & Kronos (2015): about 15% of employees have returned to a former employer.",
    p: [],
    links: [["Swider et al. 2017", "https://doi.org/10.1037/apl0000206"]],
    live: (s) => `${(s.exits ?? []).filter((e) => e.back).length} came back`,
  },
  {
    id: "flexdesks",
    grp: "Property",
    name: "Desks month to month while listed",
    drives: "Offices: desk tenants while you look for a whole-office tenant",
    f: "while an office is listed: desk offers are month to month at 85% of the usual desk rate\nthe search for a whole-office tenant goes on; when one signs, the desk tenant leaves",
    ref: "Flexible-workspace licences (month-to-month desk agreements) used to fill vacant space before a long lease: the meanwhile-use model.",
    p: [],
  },
  {
    id: "prophist",
    grp: "Money",
    name: "Property history",
    drives: "The History of every office, home and rental, and the archive of past ones",
    f: "each day every property is compared with yesterday's snapshot: bought, leased, renovated (with its cost from the ledger), rent changes, tenants in and out, listed for rent, mortgage paid off, sold or given up\nvalue line: owned = the market valuation (m² × city price index × condition), rented = the rent, coworking = desks × price; one point a month, up to 20 years",
    ref: "A property register, as kept by asset managers (RICS valuation practice: periodic revaluation at market value).",
    p: [],
    live: (s) =>
      `${Object.keys(s.propHist ?? {}).length} properties recorded, ${Object.values(s.propHist ?? {}).filter((r) => r.closed != null).length} closed`,
  },
  {
    id: "officemkt",
    grp: "Office & gear",
    name: "Office markets and agents",
    drives: "Office rents and prices by city and year, where listings turn up, agent searches",
    f: "rent and price = the city's 2019 level (CBRE, JLL, Cushman & Wakefield; Colliers for Ukraine) × the local cycle, interpolated between anchors\nSpain: ×0.6 in 1998, ×1.15 at the 2007 peak, ×0.7 in 2013\nUkraine: ×1.25 in 2008, ×0.7 in 2010, ×0.55 after the 2014–15 devaluation, then the 2022 invasion: Kyiv ×0.6, Kharkiv ×0.35, Lviv ×1.15 (relocated firms)\nnew listings ≈ Poisson(1.5) a week, 65% in your HQ's city\nagent search: 3 listings in the country or city you ask for, fee ≈ one month's rent of 50 m² there (min €150)",
    p: [],
    ref: "Wheaton & Torto (1988); DiPasquale & Wheaton (1992), The markets for real estate assets and space, Real Estate Economics 20(2); Colliers International Ukraine office market reports (2008–2023).",
  },
  {
    id: "officespace",
    grp: "Office & gear",
    name: "Office-space shortage advice",
    drives: "Company → Offices: shortage card, email from the Head of People and CFO, Head of People quarterly plan goal",
    f: "desks free = Σ officeCap (desks after sublets, halved during renovation) − Σ deskNeed (on-site 1, hybrid 0.5, remote 0)\nopen posts reserve deskNeed × count for on-site/hybrid posts; room = Σ roomIn (free desks minus open posts and pending moves)\nshortage when the company has an office and room ≤ 0 or desks free < 1\nextra desks needed = max(1, ceil(open posts + 4 − free)) (open roles plus a four-desk planning cushion)\nbuy candidates: market offices still available, financed with officeLoanFor (40% down, 15 years, 10% taxes and fees, payment ≤ 40% of monthly revenue); enough desks first, then the HQ city, then lowest price per desk; top 3 shown for the team's own use, not as an investment\nadvisers: Head of People and CFO (Executive-level managers), else the best person in each department; one mail at most every 90 days while the shortage lasts, cleared once desks are free again\nquarterly plan: Head of People (or whoever covers the seat) proposes desks = capacity sum + needed, measured by officeDesks; steps buy the top candidate or open Company → Offices\nup to 5 goals can be picked per quarter (not forced)",
    p: [],
    ref: "British Council for Offices Guide to Specification (2019) on 8–12 m² per workstation, commercial mortgage annuity as in Office market, and OKRs (Doerr, 2018).",
  },
  {
    id: "propdesk",
    grp: "Office & gear",
    name: "The accountant's property desk",
    drives: "Off-market office deals and the rent to ask",
    f: "deal chance a week = min(45%, 10% × finance capacity)\ntrue discount ~ uniform(−8%, +30%) (estate and forced sales; some aren't bargains)\ntheir estimate = true + error, error sd = 4% + 14% × (1 − best accountant's skill)\nflagged only if the estimate ≥ 8%\nyield ≈ market rent × 12 ÷ (price × 1.1 for taxes)\nsuggested ask = the rent a that maximises a × L ÷ (L + wait(a)/52), L = 5-year lease, wait from the letting model, ± their error",
    p: [],
    ref: "Campbell, Giglio & Pathak (2011), Forced sales and house prices, American Economic Review 101(5); Crosby, Lavers & Murdoch (1998), Property valuation variation and the margin of error in the UK, Journal of Property Research 15(4); Wheaton & Torto (1988).",
    live: (s) => {
      const { finance: c, error } = backOffice(s);
      return c.cap
        ? `${c.who} leads it · capacity ${c.cap.toFixed(2)} · valuation error ±${Math.round(error * 100)}% · deal chance ${Math.round(Math.min(0.45, 0.1 * c.cap) * 100)}%/week`
        : "no accountant: no deals, no advice";
    },
  },
  {
    id: "reloc",
    grp: "People",
    name: "Relocating people",
    drives: "Whether someone accepts a move to another city, and its cost",
    f: "real pay change = (offer ÷ market there) ÷ (salary ÷ market here)\nP(yes) = logistic(0.8 + 7·ln(real pay change) + 0.6·ln(pay level there ÷ here) − 3·roots + trait + (morale − 60)/40 − 1 if they said no in the last 6 months + home tie)\nhome tie = +2 moving back to their own country, −0.6 leaving it for another (DaVanzo 1983; Dustmann 2003)\nroots = personal 0–0.7 + years with you/20 (max 0.3)\ncost = a month of the new salary + €2,500 moving + €1,500 across borders\nyou (the founder) work in an office only in the city where your home is",
    p: [],
    ref: "Sjaastad, L. (1962). The costs and returns of human migration. J. Political Economy 70(5). Mincer, J. (1978). Family migration decisions. J. Political Economy 86(5).",
  },
  {
    id: "permits",
    grp: "People",
    name: "Work permits and free movement",
    drives:
      "Hires from abroad and moves to another country: whether a permit is needed, which one, how long it takes and whether it's refused",
    f: "no permit: same country · Nordic passport union · UK–Ireland Common Travel Area · both in the EU/EEA on that date and past any transitional period\nEU/EEA from: the six 29 Jul 1968 · DK IE GB 1973 · GR 1988 · ES PT 1992 · EEA (AT FI SE NO IS) 1994 · LI 1995 · 2004, 2007 and 2013 enlargements · UK out 1 Jan 2021 · Switzerland from 1 Jun 2002 (EU-15 fully from 2007)\ntransitional periods by destination: EU-8 workers free in GB IE SE from 2004, ES PT FI GR 2006, IT Jul 2006, NL 2007, FR 2008, BE DK 2009, DE AT 2011; BG/RO in ES 2009 (RO again restricted Jul 2011–2013), DE FR GB NL 2014; HR in most of the old members 2015, AT 2020\nfuture members after 2026 (never Russia): accession day = 1 Jan 2027 + Exp(λ) years from the game's seed, λ per candidate by negotiation stage (Montenegro 0.22 … Türkiye 0.01); their workers are free in most members after 2 years, Germany and Austria after 7\nroute = among those open that day and that they qualify for, the one with the lowest refusal × 365 + days\nBlue Card (EU from Jun 2011; ES Jul 2011, DE Aug 2012…): salary ≥ threshold; threshold = Germany's (€44,800 in 2012 … €48,300 in 2025) × pay level there ÷ pay level in Germany\nH-1B: register in March, start 1 October; refused = 1 − share selected in the cap lottery that year\nintra-company transfer: only for your own staff, after 3–12 months with you\nfees are paid by the company when the permit is filed; on refusal they are lost and the hire or move doesn't happen",
    p: [
      ["Spain, general permit", "90–180 days, €190, 30% refused"],
      ["Spain, Ley 14/2013 (from Sep 2013)", "20–30 days, 5% refused"],
      ["Germany, IT Green Card (2000–2004)", "engineers only, 7–30 days"],
      ["UK Skilled Worker (2021+)", "≈ €3,000"],
      ["H-1B selection", "e.g. 0.15 in 2023, 0.35 in 2025"],
    ],
    ref: 'Regulation (EEC) 1612/68 and Directive 2004/38/EC (free movement). Agreement on the EEA (1994); EU–Swiss Agreement on the Free Movement of Persons (1999, in force 2002). Acts of Accession 2003, 2005, 2012: transitional arrangements; European Commission, "Transitional provisions on the free movement of workers" (https://ec.europa.eu/social/main.jsp?catId=466). EU–UK Withdrawal Agreement (2020). Council Directive 2009/50/EC (EU Blue Card) and Directive (EU) 2021/1883; Directive 2014/66/EU (intra-corporate transferees). Spain: Ley Orgánica 4/2000; Real Decreto 557/2011; Ley 14/2013 (https://www.boe.es/eli/es/l/2013/09/27/14). Germany: IT-ArGV (2000); Aufenthaltsgesetz (2004); Fachkräfteeinwanderungsgesetz (2020); BAMF Blue Card thresholds (https://www.bamf.de). UK Home Office, Points-Based System (2008) and Skilled Worker guidance (https://www.gov.uk/skilled-worker-visa). USCIS, H-1B Electronic Registration Process data (https://www.uscis.gov/working-in-the-united-states/temporary-workers/h-1b-specialty-occupations). Waiting time to accession: exponential (Poisson process) with rates assumed by the game from the European Commission\'s 2024 Enlargement Package. OECD (yearly), International Migration Outlook.',
  },
  {
    id: "clauses",
    grp: "People",
    name: "Non-compete, IP assignment and confidentiality",
    drives: "Employment → Contract clauses: poaching, what candidates accept, costs when people leave, IP claims",
    f: "new hires sign the template; people already employed keep theirs; contractors get no non-compete\nnon-compete months ≤ the legal maximum where you're based (Spain 24, Germany 24, Italy 36, UK 12…)\npoaching hazard × (1 − 0.6 × enforceability × min(1, months / 12))\ncandidates: offer felt = salary ÷ (1 + k × months / 12), k = 3% where the law makes you pay for it, 6% where it doesn't (compensating differential)\nwhen someone with a paid non-compete leaves: you pay salary × legal share × months (Spain 40%, Germany 50%, France 30%…)\ncontractor leaves without IP assignment: 25% chance they claim their code, asking 2–5 months of pay; in court you win with 45% + 30% × legal coverage, and losing costs twice the claim, plus legal costs of half the claim either way\nsomeone leaves for a rival without confidentiality: 30% chance your largest product loses 3% of users to a copy",
    p: [["enforceability", "Germany 0.9, Spain 0.8, UK 0.5, Canada 0.3 (game assumption from case law)"]],
    ref: "Rosen, S. (1986). The theory of equalizing differences. Handbook of Labor Economics 1. Starr, E., Prescott, J. J. & Bishara, N. (2021). Noncompete agreements in the US labor force. J. Law & Economics 64(1). Marx, M., Strumsky, D. & Fleming, L. (2009). Mobility, skills, and the Michigan non-compete experiment. Management Science 55(6). Spain: Estatuto de los Trabajadores art. 21.2; Ley de Propiedad Intelectual arts. 51 and 97.4. Germany: HGB §§74–75; UrhG §69b. France: Cass. soc. 10 juillet 2002, n° 00-45.135. Italy: Codice civile art. 2125. Portugal: Código do Trabalho art. 136. Belgium: Loi du 3 juillet 1978 art. 65. Denmark: Ansættelsesklausulloven (2016). UK: Herbert Morris Ltd v Saxelby [1916] 1 AC 688. US: 17 U.S.C. §101 and §201(b) (work made for hire); Cal. Bus. & Prof. Code §16600. Canada: Shafron v. KRG Insurance Brokers, 2009 SCC 6.",
  },
  {
    id: "pit",
    grp: "Life",
    name: "Personal income tax and net pay",
    drives: "Your payslip from a job, salaries shown as net, and (Countries) tax by country",
    f: "net = gross − employee social security − income tax − levies, for a single person with no children, where you live, that year\nsocial security: rate × the part of gross inside each band (caps: Spain €56,646, Germany €90,600, US $168,600…)\ntaxable = gross − social security (where deductible) − allowance; tax = Σ brackets, or Germany's §32a formula; − credits (Italy, Netherlands, Ireland, Estonia); + levies (Ireland USC, Ukraine's military levy 1.5% from Aug 2014 and 5% from Dec 2024, Poland's health contribution)\namounts: 2024 euros (GBP 1.17, USD 0.924, PLN 0.232, UAH 0.0229), moved to other years with the country's nominal pay index = Spanish developer pay × the country's pay relative to Spain\nown tables: ES PT FR DE IT GB IE NL PL EE US UA, with their real rate changes (UK NI 10→11→12→8%, Estonia 26→20→22%, Poland 2022 reform, US 2018 TCJA, German Soli to 2020…); elsewhere Spain's structure scaled to local pay (approximate)",
    p: [["2024, €3,000 a month gross", "net ≈ ES €2,270 · DE €2,080 · FR €2,190 · GB €2,500 · US €2,560 (no state tax)"]],
    ref: "OECD (2024). Taxing Wages 2024. PwC Worldwide Tax Summaries (individual taxes). Spain Ley 35/2006 del IRPF. Portugal CIRS art. 68. France CGI art. 197. Germany EStG §32a; SolZG 1995. Italy TUIR arts. 11 and 13. UK HMRC Income Tax and National Insurance rates. Ireland Revenue: income tax, USC and PRSI. Netherlands Belastingdienst box 1 and heffingskortingen. Poland ustawa o PIT; Polski Ład (2022). Estonia Income Tax Act. US IRS Rev. Proc. 2023-34; Tax Cuts and Jobs Act (2017); SSA contribution and benefit base. Ukraine Tax Code art. 167; Law 1622-VII (2014) and Law 4015-IX (2024), military levy. ECB euro reference rates (2024 averages).",
  },
  {
    id: "jobcontract",
    grp: "Life",
    name: "Your job as a contract",
    drives: "Career → My job: probation, pay and payments a year, payslip, employer cost, notice, severance",
    f: "probation = the country's usual months (none for internships)\npayslip a month = gross − your social security − income tax withheld (the country's own tax and contribution schedules for that year)\nemployer cost = gross + employer social security (the country's rate that year)\npayments a year: 14 in Spain, Portugal, Austria and Greece; 13 in Italy, Belgium, Brazil and the Philippines; else 12 (paid here as 12, with the extras spread over the year)\nresigning: the notice your country's labour code sets (none on probation); you keep working and being paid until your last day, or leave today and the notice not worked comes off your final pay\nif they let you go: the country's severance law, as for your own staff",
    p: [],
    ref: "ILO EPLex (employment protection legislation database); Estatuto de los Trabajadores art. 49 and 31 (pagas extraordinarias); BGB §622; Employment Rights Act 1996 s.86; Kodeks pracy art. 36; Codul muncii art. 81; Código do Trabalho art. 400; CLT art. 487 and Lei 4.090/1962 (13º salário).",
  },
  {
    id: "statement",
    grp: "Life",
    name: "Your bank statement",
    drives: "The Bank account tab: account number, your products at the bank, and every movement with a running balance",
    f: "one-off movements are booked the day they happen; daily flows (living costs, bills, rent, car, a product's income and hosting before you have a company) are added up and booked once a month, on its last day\nrunning balance: today's balance, then step back one line at a time\nwhat no line explains is booked as \"Other movements\", so the lines always add up to the balance (reconciliation)\nIBAN (from 2003): country + check digits + national number; check digits = 98 − (number with the country moved to the end, letters as 10–35) mod 97",
    p: [],
    ref: "ISO 13616 (IBAN) and ISO 7064 MOD 97-10 check digits; Regulation (EC) 2560/2001 (IBAN on statements); SWIFT IBAN Registry (national number lengths).",
  },
  {
    id: "hosting",
    grp: "Products",
    name: "Hosting, distribution and store fees by kind of product and year",
    drives:
      "Each product's hosting and distribution cost a month, the hosting comparison when you move it, store and retail fees, and the ads break-even",
    f: "what a product pays depends on what it is:\n• hosted (content website, business web app, shop, community, API, AI; mobile with a backend; game with online features; desktop with cloud features): bill = app servers × base(hosting, year) + GB × price per GB + server licences + per-request charges + AI inference\n• offline desktop or game: no app servers or server licences; only one small download and update site + download/update GB (the digital share of copies)\n• mobile app without a backend: no servers or hosting bill; the app store delivers it\n• desktop cloud features (Cloud sync, Collaboration) add a backend and its hosting; game online features (Multiplayer, Leaderboards, Cloud saves) add game servers\nGB a month: hosted = active users × pages a month (by kind) × median page weight(year) ÷ 1024; desktop with cloud features = 30 pages; offline desktop/game downloads = active users × download/update MB a month × (1 − boxed share) ÷ 1024\nservers = ⌈users ÷ capacity⌉, capacity = 5,000 × 2^((year − 1995) ÷ 3) (Moore's law); an office server also needs ⌈GB ÷ the line's capacity⌉ lines\nprices between anchor years: geometric interpolation (linear for shares)\noffice: a 64 kbit/s leased line until ADSL (1999), then ADSL, then fibre, plus power · shared hosting (1995) · rented dedicated server (1997) · colocation (1998) · VPS (2004) · PaaS (2009) · cloud VMs (2006) · serverless (2014)\nlicences: Oracle per processor plus 22% support over three years; Windows Server for ASP and .NET; none for offline apps\nAPI and AI: serverless request charge on serverless hosting; API gateway/compute at €3.50 per million requests (5,000 calls per API user and 60 per AI user a month); AI inference per active user a month from 2023\ndistribution fees by kind:\n• mobile apps and mobile games: app store 30% of paid app/subscription revenue from 2008 (Apple App Store 70/30, Google Play); 15% from 2021 for small developers with annual product revenue ≤ €1M (Apple Small Business Program, Jan 2021; Google Play, July 2021), modelled as one blended rate from annual product revenue; ads sold directly carry no store cut\n• games: boxed share falls from 100% (1990s) to 0 (2020s); boxed copies pay a 35% retail/distribution margin of the retail price plus physical media, box, manual and shipping (€3.20 in the 1990s falling to €2 by 2010; 1993 CD replication $1.40 + jewel case $0.30 + shipping $0.75 plus box/manual); digital sales pay a 30% platform cut from 2003 (Steam 70/30 from 2003; console stores about 30%)\n• desktop one-off licences: boxed share falls from 100% to direct downloads by 2013; boxed copies pay the same 35% retail margin and media cost; direct downloads carry no store cut\n• one-off licence model: no recurring hosting per user beyond downloads and updates; boxed media is charged per copy sold\n• content websites, shops, communities, SaaS and AI: hosted as above",
    p: [],
    ref: "Library Systems Newsletter (February 1993), CD-ROM pricing: replication $1.40 per disc, jewel box $0.30, shipping $0.75 (Library Technology Guides); ZDNet (2001), Hard times for software dealers (software retail margins); Apple App Store launch, 10 July 2008 (70/30 split); Apple Small Business Program (January 2021, 15% for proceeds up to $1M); Google Play developer blog (March 2021: 15% on first $1M from 1 July 2021); Valve Steam 70/30 revenue share from 2003 (25/20% tiers above $10M/$50M from October 2018); Amazon API Gateway pricing ($3.50 per million REST requests) and AWS Lambda pricing ($0.20 per million requests plus duration); Telefónica leased-line and ADSL tariffs; OECD Communications Outlook; TeleGeography IP transit price surveys; HTTP Archive State of the Web; AWS EC2/S3 data-transfer prices; Heroku, Linode and DigitalOcean price lists; Oracle Technology Global Price List; Microsoft Windows Server licensing.",
    links: [
      ["Library Technology Guides: CD-ROM pricing (1993)", "https://librarytechnology.org/document/5215"],
      ["ZDNet: Hard times for software dealers", "https://www.zdnet.com/article/hard-times-for-software-dealers/"],
      ["Apple: App Store Small Business Program", "https://developer.apple.com/app-store/small-business-program/"],
      ["Google Play: 15% on first $1M (2021)", "https://android-developers.googleblog.com/2021/03/boosting-dev-success.html"],
      ["Steamworks: revenue share tiers (2018)", "https://steamcommunity.com/groups/steamworks/announcements/detail/1697191267930157838"],
      ["Amazon API Gateway pricing", "https://aws.amazon.com/api-gateway/pricing/"],
      ["AWS Lambda pricing", "https://aws.amazon.com/lambda/pricing/"],
      ["HTTP Archive: State of the Web", "https://httparchive.org/reports/state-of-the-web"],
    ],
  },
  {
    id: "buyrules",
    grp: "Life",
    name: "Foreigners buying a home",
    drives: "Whether you can buy a home abroad, the permit you need, and the foreign-buyer tax on the price",
    f: "the rules in force that day in that country (and city), for a non-citizen: foreigners · foreigners living abroad (buying a home to move into counts as living there if you may live there) · non-EU citizens in the EU\nsome rules cover only houses with land; flats in a building are allowed\na ban wins; else a permit (fees, U(min, max) days, granted with probability 1 − refusal rate; valid for 12 months); foreign-buyer taxes add up, × the price\nDK permission · MT AIP · CH Lex Koller · PL, HU, HR, AT permits · RO and BG land bans with EU transitions · CA ban 2023–2027 and BC/Ontario taxes · NZ ban from 2018 · AU FIRB and the 2025–2027 ban · SG ABSD and landed homes · HK BSD · UK 2% surcharge · TH, PH, ID land · VN · IN · CN · AE before 2002",
    p: [],
    ref: "Erhvervelsesloven (DK); Cap. 246 (MT); Lex Koller (CH); Act of 24 March 1920 (PL); Gov. Decree 251/2014 (HU); Constitution art. 44 and Law 312/2005 (RO); Constitution art. 22 (BG); Act on Ownership art. 356 (HR); Grundverkehrsgesetze (AT); Prohibition on the Purchase of Residential Property by Non-Canadians Act; BC Property Transfer Tax Act; Ontario NRST; Overseas Investment Amendment Act 2018 (NZ); Foreign Acquisitions and Takeovers Act 1975 (AU); Stamp Duties Act and Residential Property Act 1973 (SG); Stamp Duty Ordinance (HK BSD); Finance Act 2021 (UK); Land Code 1954 (TH); Constitution art. XII (PH); Basic Agrarian Law 1960 (ID); Housing Law 2014 (VN); FEMA 1999 (IN); Circular 171 (CN); Dubai Law No. 7 of 2006.",
  },
  {
    id: "residence",
    grp: "Life",
    name: "Moving abroad: residence permits for founders",
    drives:
      "Whether you can move home to another country, the permits you can apply for there, and whether you can register a company there",
    f: "free to settle: your own country · EU/EEA citizens anywhere in it (freedom of establishment, Directive 2004/38/EC) · Nordic union · UK–Ireland Common Travel Area · Switzerland–EU from 2002\nelse a residence permit, each route open between its real dates: self-employment and investor permits and start-up visas (you may freelance and register a company), digital nomad visas (work for employers and clients abroad only)\napply if your means ≥ the route's proof of funds (savings, plus company cash for a company route) and you can pay the state's fees\ndecision after U(min, max) days; granted with probability 1 − refusal rate (Bernoulli, as for staff work permits)\ncountries without a modelled route: a self-employment permit with a year of a regular developer's pay there as proof of means\nan on-site job stays in its country: you quit it before moving abroad; a remote job moves with you if an employer-of-record service covers the new country that year (your employer keeps you on through it), else you quit first\nyour income tax follows the country you live in",
    p: [],
    ref: "Directive 2004/38/EC; TFEU art. 49; UK Immigration Rules (Tier 1 Entrepreneur, Start-up, Innovator, Innovator Founder); US INA §101(a)(15)(E); Ireland INIS STEP; IND (NL self-employment, start-up visa, DAFT); AufenthG §21 (DE); CESEDA (FR talent passport, French Tech Visa); Ley 14/2013, Ley 28/2022 (ES); Lei 23/2007, Lei 18/2022 (PT); Estonian Aliens Act; IRCC Start-up Visa; Romania Law 22/2022; Croatian Aliens Act; Greek Law 4825/2021; Italia Startup Visa; Residency Malta; Dubai Remote Work; Remotely from Georgia; Brazil RN CNIg 45/2021; Ley de Migración (MX); Ley 10008 (CR); Japan ISA; Korea F-1-D, D-8-4; Thailand LTR, DTV; Singapore EntrePass; Australia subclass 188.",
  },
  {
    id: "fx",
    grp: "Money",
    name: "Local currencies on the Countries page",
    drives: "The local amount shown in brackets after a euro figure (display only: the game keeps all money in euros)",
    f: "local = euros × units per euro in that year\nbetween anchor years: rate = r₀ × (r₁ / r₀)^((year − y₀) / (y₁ − y₀)) (geometric interpolation)\npegged currencies: the anchor currency's rate × the peg (Gulf and Hong Kong dollars to the US dollar; CFA francs, Comoros, Cape Verde, Bulgaria and Bosnia to the euro)\neuro area: the old currency at its irrevocably fixed rate until the cash changeover (2002 for the first twelve), then euros only\ncountries not listed: euros only",
    p: [],
    ref: "European Central Bank, euro foreign exchange reference rates (annual averages, 1999–2024); Eurostat ECU rates before 1999; Council Regulations (EC) 2866/98, 1478/2000, 1086/2006, 1135/2007, 694/2008, 1290/2010, 870/2013 and (EU) 2015/119, 2022/1208 (euro conversion rates); BCEAO/BEAC (CFA franc peg); central bank peg announcements (UAE, Saudi Arabia, Qatar, Bahrain, Oman, Jordan, Hong Kong).",
  },
  {
    id: "abroad",
    grp: "Life",
    name: "Banking across borders",
    drives: "What living, or having a mortgage, in another currency costs at your bank",
    f: "card payments where you live, from a bank in another currency: 2% markup × (living costs + car + rent), monthly\nrepayments to a lender in another currency: 2% × the payment\nthe euro counts from each country's cash changeover (2002 for the first members); neobanks convert at the interbank rate (no markup)\na mortgage from a bank abroad: a current account there for the repayments, with its monthly fee\nolder mortgages (from before lenders were recorded) stay with your bank",
    p: [],
    ref: "European Commission (2018), impact assessment for Regulation (EU) 2019/518 on cross-border payments and currency conversion charges (bank markups typically 1–3%); Regulation (EC) 2560/2001 (cross-border euro payments at domestic prices).",
  },
  {
    id: "accounts",
    grp: "Life",
    name: "More than one personal account",
    drives: "Extra accounts, transfers between them, and which account pays what (#118)",
    f: "up to 3 more accounts, at banks where you live, where you own a home, or in your own country; each with its own monthly fee\nwhat each pays: your pay, living costs and your home, each let home's rent and bills; a debit it can't cover comes from the main account\ntransfer cost = conversion (2% if the currencies differ; none from a neobank) + cross-border charge (€24 between countries; none for euro transfers from 1 July 2003, or from a neobank)\nliving costs paid from an account in the local currency pay no conversion markup",
    p: [],
    ref: "European Commission (2001), survey of cross-border credit transfer charges (average ≈ €24 on a €100 transfer); Regulation (EC) 2560/2001, art. 3(2) (euro credit transfers within the EU at domestic prices from 1 July 2003); European Commission (2018), impact assessment for Regulation (EU) 2019/518 (conversion markups 1–3%).",
    links: [
      ["Regulation (EC) 2560/2001", "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32001R2560"],
      ["Regulation (EU) 2019/518", "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32019R0518"],
    ],
  },
  {
    id: "selfemp",
    grp: "Company",
    name: "Self-employed contributions by country",
    drives: "Your monthly contribution as a registered sole trader, and back bills after an inspection",
    f: "Spain: RETA on the minimum base × rate by year, with the new-registrant flat rate (2013+)\nelsewhere: max(floor, Σ rate × the part of the pay you take, ×12, inside each band) ÷ 12, amounts in 2024 euros moved with the country's pay\nPT 29.6% (21.4% from 2019) on 70% of income, first 12 months free · FR 45% TNS, 22% micro-entrepreneur from 2009 · DE health and care ≈ 19.7%, floor €230 · IT Gestione Separata 12% → 26.07% · GB Class 2 + Class 4 (6/8/9%, 6% from 2024) · IE PRSI S 4%, floor €500/yr · NL Zvw 5.32% · PL ZUS ≈ €370 + 9% health from 2022, cheaper first 24–30 months · EE 33% social tax, floor on the minimum wage · US 15.3% on 92.35% · UA single tax 5% + ESV (6% from 2025)\nback bills: months owed × the full contribution + income tax at your own effective rate, plus surcharge or penalty\nother countries (#91): the country's social security rate × max(the pay you take, Spain's minimum base moved to local pay) (approximate)",
    p: [],
    ref: "Spain Ley General de la Seguridad Social (RETA), Ley 11/2013, Ley 6/2017, RDL 13/2022. Portugal Código Contributivo arts. 162–168. France LME 2008 (micro-entrepreneur), URSSAF. Germany SGB V §5 and §240. Italy L. 335/1995 and INPS circulars. UK HMRC Class 2 and 4 NIC. Ireland PRSI Class S. Netherlands Zorgverzekeringswet. Poland ustawa o systemie ubezpieczeń społecznych; Prawo przedsiębiorców (ulga na start, 2018); Polski Ład (2022). Estonia Social Tax Act. US IRC §1401–1402. Ukraine Tax Code sec. XIV; Law 2464-VI (ESV). OECD (2024), Taxing Wages; European Commission MISSOC tables (social protection of the self-employed). OECD (2019), The Future of Social Protection: What Works for Non-standard Workers? (minimum contribution bases).",
  },
  {
    id: "severance",
    grp: "People",
    name: "Letting someone go",
    drives: "The cost of a dismissal without cause",
    f: "notice paid in lieu + statutory severance, by the law of the country where they work, in that year\nSpain: 45 days/yr up to 42 months before 2012, then 33 days up to 24; economic dismissal 20 days/yr up to 12 months and 15 days' notice (30 until 19 Sep 2010)\nPoland: notice ½–3 months; severance 1–3 months only in firms of 20+\nEstonia: 1 month + notice 15–90 days (from 2009)\nGermany: notice 4 weeks–5 months; ½ month per year settlement (KSchG §1a, 10+ staff)\nFrance: notice 1–2 months; ¼ month/yr (1/5 2008–17, 1/10 before)\nUK: a week per year notice; statutory redundancy capped\nItaly: TFR + 2 months/yr indemnity (min/max by period)\nUkraine, Portugal, Romania, India, Mexico, Argentina, Brazil, Nigeria: see their codes\nremote contractors abroad: one month's notice",
    p: [],
    ref: "OECD Employment Protection Legislation database; ILO EPLex; national labour codes.",
  },
  {
    id: "repceil",
    grp: "Clients",
    name: "Reputation from client work",
    drives: "Reputation after each delivery",
    f: "on time: Δrep = base × max(0, (ceiling − rep) / ceiling)\nbase: gig 1, gig ≥ €2,000 2, project 4\nceiling: small gig 35, larger gig 45, project 65, big-client project 85\nlate: −min(2, 0.3 + days late / 14), whatever the size\nso small jobs make you known locally; to become a name you need bigger work, products, press",
    p: [],
    ref: "Partial-adjustment model (Nerlove 1958): each step closes a share of the gap to the target.",
  },
  {
    id: "homes",
    grp: "Life",
    name: "The housing market",
    drives: "Personal → Home and Property listings",
    f: "listings arrive weekly (Poisson ≈ 3), stay 3–6 weeks, in your city and every city with an office of yours\nprice = Spanish price per m² (by year) × standard size × (size ÷ standard) × neighbourhood (0.7–1.4) × condition (0.8 + 0.4 × cond/100) × city price ÷ Barcelona's\nrent: the same, with the neighbourhood counting 40% (rents vary less than prices)\nmorale: the home type + (condition − 60)/20\nyou can work on-site or hybrid only if you live in a city with one of your offices; otherwise remote\noffice mortgages can be paid early like a home's: 0.25% fee, lower payment or shorter term",
    p: [],
    ref: "Rosen, S. (1974). Hedonic prices and implicit markets. J. Political Economy 82(1).",
  },
  {
    id: "sunset",
    grp: "Products",
    name: "Selling or shutting down a product",
    drives: "Product page → Sell… / Shut down…",
    f: "sale price ≈ max(R × max(1, ½ × the year's investor multiple) × (0.6 + 0.1 × rating), €1 × users) × U(0.75, 1.2)\nR = max(MRR × 12, the product's revenue in the books over the last 12 months), so one-off sales and ads count\nno offer below €1,000\nan offer arrives 3–8 weeks after you put it up for sale; you can refuse\nshutdown: 30 days' notice, users and MRR fall 5% a day, reputation −min(4, 0.5 + users/4,000); then hosting stops and its team is freed",
    p: [],
    ref: "Damodaran, A. (2012). Investment Valuation, 3rd ed., ch. 20 (revenue multiples). Wiley.",
  },
  {
    id: "versions",
    grp: "Products",
    name: "New versions of features",
    drives: "Backlog once the usual requests are built",
    f: 'when every typical request for the category is built and fewer than 3 are waiting, a request may be for a new version of a built feature ("Search 2.0")\nchance × 1/(1 + versions so far / 6): it slows down but never stops',
    p: [],
    ref: "Lehman, M. M. (1980). Programs, life cycles, and laws of software evolution. Proc. IEEE 68(9).",
  },
  {
    id: "workmode",
    grp: "People",
    name: "On-site, hybrid and remote",
    drives: "Desks, hiring pool, quits, office morale",
    f: "desks needed: on-site 1, hybrid 0.5 (two hybrid people share a desk), remote 0\nremote people living in another country are contractors: no employer social security\nlearning from mentors and seniors: remote half the bonus, hybrid three quarters (proximity)\nquit chance × 0.67 for hybrid and remote\noffice morale: on-site full, hybrid half, remote none\nhiring pool: on-site mostly local, hybrid 60% local, remote from anywhere (×3 applicants from 2020)\nnew hires sit where there's a free desk: the office asked for, then HQ, then any; [#298] hiring-country preferences (Team → Hiring): preferred countries first, avoided countries skipped; automatic posts pick an allowed office with room or fall back to remote (targeting the first preferred country when set); random remote applicants exclude avoided countries; inbound hires and approved headcount follow the same preference; manual posts can still pick any office",
    p: [],
    ref: "Emanuel, N., Harrington, E. & Pallais, A. (2023). The power of proximity to coworkers. NBER w31880; Bloom, N., Han, R. & Liang, J. (2024). Hybrid working from home improves retention without damaging performance. Nature 630; Bloom, N. et al. (2015). Does working from home work? Evidence from a Chinese experiment. QJE 130(1).",
  },
  {
    id: "mentoring",
    grp: "People",
    name: "Mentoring and training",
    drives: "How fast people learn",
    f: "mentor: role skill ≥ 15 above the mentee, at most 2 mentees; mentee learns ×1.6 (instead of ×1.3 for just having a senior on the team); mentor gives 10% of their hours per mentee and grows leadership\nbooks / online course: learning ×1.25 for 30 days, no time off\ncourse: 5 working days away, the trained skill grows at 4× the daily learning pace; morale +3\nconference: 3 working days away, 2.5× pace, morale +8\nprices rise 2% a year from 1998",
    p: [],
    ref: "Allen, T. D. et al. (2004). Career benefits associated with mentoring for protégés: a meta-analysis. J. Applied Psychology 89(1); Arthur, W. et al. (2003). Effectiveness of training in organizations: a meta-analysis. J. Applied Psychology 88(2); Ericsson, K. A., Krampe, R. T. & Tesch-Römer, C. (1993). The role of deliberate practice. Psych. Review 100(3).",
  },
  {
    id: "workload",
    grp: "People",
    name: "Teams split time by workload",
    drives: "Team → time split, every day",
    f: "client jobs first (earliest deadline first): share needed = 1.2 × work left ÷ working days to the deadline ÷ team output per day (×1.25 high priority, ×0.8 low); all jobs together at most 90%; when they need more, the soonest deadline gets all it needs first, then the next (#176), and the job that falls short says so\nthe rest to products ∝ priority × work waiting: min(4, (feature in progress + 6 × backlog)/20) + min(2, move/20) + min(1, bugs/15) + min(0.6, debt/40) + min(2, tickets/22.5) + 0.1 if live\nnew business: 0.3 × priority · priorities: Low 0.5, Normal 1, High 2 · 'Fixed %' keeps your own split",
    p: [],
    ref: "Liu, C. L. & Layland, J. W. (1973). Scheduling algorithms for multiprogramming in a hard-real-time environment. JACM; Waldspurger, C. A. & Weihl, W. E. (1994). Lottery scheduling: flexible proportional-share resource management. OSDI.",
  },
  {
    id: "property",
    grp: "Money",
    name: "Buying homes to let",
    drives: "Property tab: prices, rents, tenants, monthly result",
    f: "price = m² × market €/m² (INE/MITMA, peaks 2007, falls to 2013); market rent = m² × rent €/m² (idealista from 2007; earlier = price × Banco de España gross rental yield ÷ 12, ≈7% in 1998)\nbuy-to-let mortgage: ≤ 70% LTV, rate + 0.3 pp; bank test: all mortgage payments ≤ 35% × (income + 70% of rents)\ntenant found: Poisson, mean 25 days; leaves ≈ every 3 years or at lease end (LAU: 5 years, 3 in 2013–2019), never in the first 6 months, with 30 days' notice (LAU art. 11); impago ≈ 2%/yr, 3–9 months to eviction\nrules follow the country the home is in (#110; rent is taxed where the home is: OECD Model Tax Convention art. 6)\nowner costs/month = (€25 + €0.25/m²) × CPI (× local pay ÷ Spanish pay abroad) + (property tax + 0.5% of value upkeep) ÷ 12\nSpain: IBI ≈ 0.4%/yr of value; tax = (rent − costs − interest) × taxed share (100%; 50% from 2003; 60% reduction from 2007) × 24%\nPoland: podatek od nieruchomości = m² × the national maximum (PLN 0.43/m² 1998 → 1.15 in 2024) at the year's exchange rate; rent tax 8.5% of gross rent from 1999 (12.5% above PLN 100,000/yr from 2023), the income-tax scale before; no minimum lease (1-year leases)\nFrance: taxe foncière ≈ 0.4%; micro-foncier (70% of rent × income tax + social charges 10% → 17.2%); 3-year leases; prepay ≤ min(3%, 6 months' interest) · Germany: Grundsteuer ≈ 0.2%; income tax on net rent; open-ended leases (10 years); 2% within 10 years · Italy: ICI/IMU ≈ 0.3%; cedolare secca 21% from 2011, IRPEF on 85% before; 4 + 4 years; no prepay fee from 2007 · Portugal: CA 0.8% → IMI 0.4% (2004); 28% flat from 2013; prepay 0.5% · UK: council tax paid by the tenant; income tax; 6-month ASTs; 2% in the first 5 years · Netherlands: OZB 0.1%; box 3 from 2001 (1.2% of equity a year); open-ended leases; 1% · Ireland: LPT 0.18% from 2013; income tax; 4 → 6-year tenancies; no fee · Romania: 0.1%; 16% → 10% (2018) of 60% → 80% (2023) of rent; no fee from 2010 · US: 1.1% (Tax Foundation); income tax; 1-year leases; no fee\nshown in Countries → a country → Owning a home (#112)\nelsewhere (approximate): property tax 0.3%/yr of value (OECD, Housing Taxation in OECD Countries, 2022); rent taxed at the country's income-tax rates; 1-year leases\nselling: 3% fees, 19% on the gain over price + 10% buying costs\nyou can also buy the flat or house you rent (no move, no agency fee); rooms in shared flats aren't for sale",
    p: [],
    ref: "LAU 29/1994 and reforms (Ley 4/2013, RDL 7/2019); IRPF rental reduction: Ley 46/2002, Ley 35/2006 art. 23.2; prices: INE Índice de Precios de Vivienda, MITMA valor tasado; rents: idealista/INE.",
  },
  {
    id: "jobholidays",
    grp: "People",
    name: "Holidays at your job, and what rest does",
    drives: "Your days off while employed, fatigue, morale",
    f: "allowance = round(22 × days employed this calendar year / 365) working days; resets on 1 Jan and with each new job\nunused days are paid out when you leave: days × salary / 22\nyou book your own days off: 1–10 working days at once, no more than the days left at your job (10 with none), starting tomorrow; other counts are refused\non holiday: no work hours, so fatigue decays (Banister model); morale +8\nafter: morale + 6 × (1 − days since / 30), gone after a month",
    p: [],
    ref: "Estatuto de los Trabajadores, art. 38 (30 calendar days ≈ 22 working days); art. 49 (finiquito). de Bloom, J. et al. (2009), Do we recover from vacation? Meta-analysis of vacation effects on health and well-being, J. Occupational Health.",
  },
  {
    id: "mycareer",
    grp: "People",
    name: "Your career: internships, job families, promotions",
    drives: "Career → Jobs for you, interviews, reviews, your CV",
    f: "you start with every skill at 0\na happy past client posts 30% of openings; one in another country hires where it is (#116): on site there, or remote as often as remote roles appear that year, at its market's pay (×0.8 remote)\nfamily of an opening ∝ (skill + 5)²: Code → developer, Design → designer, Ops → sysadmin/DevOps, Sales → account roles\nlevel = your level in that skill ± N(0, 0.6); below the Junior bar (15) → internship (half a junior wage, no bar)\nopenings a week ~ Poisson((0.6, 1.2 with no experience) × demand × (1 + rep/100)); 30% come from happy past clients\nP(hired) = logistic(0.18 × (skill − bar + rep/20 + 4·intern + referral + stack)), referral = (satisfaction − 50)/3 + 3·min(3, jobs together)\nstack = 24 × (mean proficiency in the job's technologies / 100 − 0.25), halved for interns: −6 … +18; the job then trains those technologies in turn\na day job trains its family's skill (interns ×1.25); idle days: 70% teaching yourself, 30% looking for clients\nreviews every 12 months (6 for interns): promotion when the job's skill meets the next bar\nfreelancing from zero: beginner gigs (skill 0–2) with 2.5× the usual deadline; solo, gig kinds you can't do yet come 4× less often; a founder always works at fit ≥ 5 (slowly)",
    p: [],
    ref: "Learning curve: Newell & Rosenbloom (1981). Referral hiring advantage: Burks, Cowgill, Hoffman & Housman (2015), The Value of Hiring through Employee Referrals, QJE. Logit choice: McFadden (1974).",
  },
  {
    id: "salaries",
    grp: "People",
    name: "Salaries and what employees really cost",
    drives: "Asking pay, job offers, payroll, morale vs pay",
    f: "typical pay (a month) = €950 × band[level] × 1.018^(year − 1998)\n1998: Junior €950 · Regular €1,350 · Senior €2,500 · Staff €4,500 · Senior Staff €5,450 · Principal €6,500 · Senior Principal €7,650 · Distinguished €9,000 · Fellow €11,250\nmanagement 1998: Team Lead €4,500 · Manager €6,500 · Senior Manager €7,650 · Director €9,000 · Executive €11,250\neach person asks typical × e^N(0, σ), σ = 4% Junior, 8% Regular, 20% Senior, 15–22% above\nsurprises: 5% ask +25–50% (stars), 5% ask 70–85% (bargains)\nbranches and remote hires: × local salary index (Bangalore 0.3 … London 1.8)\ncompany cost = gross × 1.30 (employer social security ≈ 30%); founders pay RETA instead",
    p: [],
    ref: "INE, Encuesta de Estructura Salarial (1995, 2002, 2006 …) and Encuesta Anual de Estructura Salarial; employer contribution rates: Seguridad Social, Régimen General (contingencias comunes 23.6%, desempleo 5.5%, FOGASA 0.2%, formación 0.6%).",
  },
  {
    id: "ladder",
    grp: "People",
    name: "Career levels: nine steps from Junior to Fellow",
    drives: "Skill bars, usual time at each level, pay bands, and how the management track differs",
    f: "individual-contributor ladder: Junior, Regular, Senior, Staff, Senior Staff, Principal, Senior Principal, Distinguished, Fellow\nskill bar for the role's craft skill (or leadership on the management track): 1, 40, 60, 80, 85, 90, 94, 97, 99\nusual time before the next step: 6, 12, 18, 24 months, then 36–60 months near the top; it is a prompt, not a gate: you can promote earlier\npay multiple of a Junior at Spain 1998 prices: ×1.00, ×1.42, ×2.63, ×4.74, ×5.75, ×6.84, ×8.05, ×9.47, ×11.84 (see salaries)\nmanagement ladder: Team Lead (3), Manager (4), Senior Manager (5), Director (6), Executive (7); leadership bar 40, 60, 70, 80, 90; time leading 30%, 70%, 80%, 90%, 95%; pay 1998 €4,500, €6,500, €7,650, €9,000, €11,250\nExecutive covers C-levels and top department heads (CTO, CFO, CMO, VP of Sales, Head of People…); one holder per top seat; an individual contributor never holds a C-level seat\nold saves: IC Principal (4) becomes Principal (5) and Distinguished (5) becomes Distinguished (7); management Director/C-level (5) becomes Executive (7); Team Lead and Manager keep their levels and pay bands",
    p: [
      ["skill bars", "1 · 40 · 60 · 80 · 85 · 90 · 94 · 97 · 99"],
      ["tenure before next step (days)", "180 · 365 · 540 · 730 · 1095 · 1095 · 1460 · 1825"],
      ["management bars / time leading", "40/30% · 60/70% · 70/80% · 80/90% · 90/95%"],
      ["management pay 1998 (Spain)", "€4,500 · €6,500 · €7,650 · €9,000 · €11,250"],
    ],
    ref: "Graded developer levels and parallel management roles follow the UK Government Digital and Data Profession Capability Framework (https://understand-digital-data-roles-skills.service.gov.uk/role/software-developer/). Management and executive categories follow BLS SOC 2018 11-0000 Management Occupations (https://www.bls.gov/soc/2018/major_groups.htm), ILO ISCO-08 Major Group 1 Managers (https://ilostat.ilo.org/methods/concepts-and-definitions/classification-occupation/) and O*NET work activities (https://www.onetonline.org/find/descriptor/result/4.A.4.b.4); the separate Executive tier follows the US OPM Senior Executive Service (https://www.opm.gov/policy-data-oversight/senior-executive-service/). Internal promotion ladders and wage bands follow Baker, Gibbs & Holmström (1994), The Internal Economics of the Firm and The Wage Policy of a Firm, QJE; Lazear & Rosen (1981), Rank-Order Tournaments, JPE. Promotion timing and pay spreads follow Gibbs, M. & Hendricks, W. (2004), Do formal salary systems really matter? ILR Review 57(1); pay multiples follow Spain's INE Encuesta de Estructura Salarial (see salaries). Industry level guides such as Radford and Mercer and public salary levels on Levels.fyi are trade references, not official standards.",
  },
  {
    id: "techskill",
    grp: "People",
    name: "Languages and tools: proficiency from practice",
    drives: "Speed on tasks that use a technology; what people learn on the job",
    f: "tech multiplier = 0.45 + 0.65 × √(proficiency / 100)   (0.45 knowing nothing, ≈0.95 at 60, 1.1 for an expert)\nproficiency uses the tech's own level, or half of its base language (Laravel ← PHP)\nper day of use: proficiency += 0.0115 × learning speed × share of the day × (100 − proficiency)\na tech is added to someone's list the first time they reach 5",
    p: [],
    ref: "Newell, A. & Rosenbloom, P. S. (1981). Mechanisms of skill acquisition and the law of practice. Transfer between related languages: Singley & Anderson (1989), The Transfer of Cognitive Skill.",
  },
  {
    id: "offices",
    grp: "Money",
    name: "Office market: rent, buy, branches, renovation, subletting",
    drives: "Workplace cost, capacity, morale, hiring abroad",
    f: "rent = m² × city rent per m² × market cycle(year) × condition factor (0.75 needs work … 1.35 prime)\ndesks = m² / 10; coworking priced per desk\nlease: 2-month deposit, returned when you leave\nbuy: ≥ 40% down + 10% taxes; loan payment ≤ 40% of monthly revenue; annuity over 5–20 years\nrenovation: €/m² × CPI; half the desks for 21–60 days; condition → 75 / 95; owned value += 70% of the cost\nmorale: coworking +2, office +4, ± (condition − 60) / 10\ntenants arrive as a Poisson process when ≥ 4 desks are spare, paying 55–85% of a desk's market rate\nbranch hiring: ≈85% local candidates, asking local pay (city salary index)",
    p: [],
    ref: "Office rents and prices: CBRE, JLL and Cushman & Wakefield market reports (2019 B-grade). Space planning: 8–12 m² per workstation (BCO Guide to Specification). Spain's commercial leases: Ley de Arrendamientos Urbanos art. 36.",
  },
  {
    id: "life",
    grp: "Money",
    name: "Your private finances: home, car, savings",
    drives: "Your account, living costs, founder morale",
    f: "living = day to day (€150 at your parents', €330 on your own; INE EPF 1998) + utilities (€40 + €0.4/m², shared in a flat-share) × CPI 1.025^(year − 1998)\njob salary paid net: gross − 6.35% social security − IRPF; IRPF base = gross × 0.9365 − €6,000 allowances, marginal brackets 19% to €12,450, 24% to €20,200, 30% to €35,200, 37% to €60,000, then 45%\nsalaries are stated as gross a year, as in Spanish offers\naccount += (pay from the business + job salary − living − housing − car) each day\nrent = m² × Spanish average rent per m² that year (room: 40% of a 55 m² flat; parents: free, groceries only)\nprice = m² × average €/m² that year (2007 peak ≈ 2,085, 2013 ≈ 1,460)\nmortgage: 80% loan-to-value, 30 years, annuity payment P·r / (1 − (1 + r)^−n); the bank requires payment ≤ 35% of income; buying costs ≈ 10%\ncar value = price × 0.85^years (declining balance); running cost ≈ fuel/charging + insurance + 0.2% of price a month\nmorale += home comfort (−4 to +6) + owning (+1) + car (0 to +6)",
    p: [],
    ref: "Annuity formula (any corporate finance text, e.g. Brealey, Myers & Allen). Rents: idealista / INE rental price index. Prices: Ministerio de Vivienda (MITMA) free-market €/m² series. Rates: Banco de España average new-mortgage rates. Effort ratio: Banco de España responsible-lending guidance.",
  },
  {
    id: "tax",
    grp: "Money",
    name: "Self-employment, social security and the informal limit",
    drives: "When you must register, monthly RETA, inspections",
    f: "limit where you live (#119): Spain one year of minimum wage; Poland none before 30 Apr 2018, then 50% of the monthly minimum wage a month (75% from 2024); United Kingdom none before the £1,000 trading allowance (2017); elsewhere Spain's limit × local prices (approximate)\ncounts: client invoices, and your products' subscriptions, licence sales and sponsorships while unregistered\nreported to Hacienda: business clients over €3,005 (Modelo 347), sponsors likewise; consumer sales only via platforms from 2023 (DAC7, > €2,000)\nunregistered income is legal up to one year of minimum wage (SMI × 14): courts don't consider it habitual\nabove it, each month unregistered adds one month of RETA owed\ninspection hazard λ = 0.10 + 0.45 × (clients who paid you > €3,005.06 this year, as they report you on Modelo 347) per year\ncaught: back RETA + 20%, income tax 20% of the excess + 50% penalty, registered ex officio, no flat rate\ncome forward: back RETA and tax + 10%, no penalty\nRETA = minimum base × rate (26.5% → 31.2%); flat rate for new registrants from 2013 (€50–80 for 6–12 months)\nbig clients need a proper invoice and a business bank account: no big-client gigs unregistered or without the account",
    p: [],
    ref: "Ley General de la Seguridad Social art. 30 (surcharges); Ley General Tributaria art. 27 and 191; Ley 11/2013, Ley 6/2017, RDL 13/2022 (flat rate); SMI royal decrees 1998–2025; Modelo 347 (Agencia Tributaria).",
  },
  {
    id: "deadlines",
    grp: "Clients",
    name: "Deadlines, parallel work and penalty clauses",
    drives: "Time estimates, late penalties, cancellations",
    f: "each day a person's hours split by the team's shares (normalised): two jobs at 50% both run at half speed\nprojected days left = work left ÷ (observed pace per unit of share × share)\nlate penalty = 1%/day (2% for big clients), capped at 25%\nlate by more than max(10 days, half the deadline): the client cancels and pays 50% of the work done, reputation −3",
    p: [],
    ref: "Liquidated damages clauses, as in standard service contracts. Pace from the observed rate, as in earned-value management (PMI).",
  },
  {
    id: "press",
    grp: "Products",
    name: "Press reviews",
    drives: "A review at launch and at major versions",
    f: "score = 2 × today's rating + 2.5 × min(1.3, value ÷ expectations) + N(0, 0.9), 1–10\nnew-user rate × (1 + (score − 5.5) × 0.12), fading over 30 days\nscore < 5 also adds ten one-star ratings\nlaunch readiness: active beta, rules met, no outage, feature value ≥ expectations, and projected press score (before noise) ≥ 6.5 (Solid)",
    p: [],
    ref: "Chevalier, J. A. & Mayzlin, D. (2006). The effect of word of mouth on sales: online book reviews. J. Marketing Research 43(3).",
  },
  {
    id: "meeting",
    grp: "People",
    name: "The all-hands on stage",
    drives: "Company → All hands → Hold the all-hands; the Events and Promises lines in each person's morale",
    f: "trust starts at 20 + 0.4 × the staff's average morale, and moves like a launch night's audience: each good moment adds less the closer it is to 100\nbad news (job cuts, a loss, people leaving, sales down 10%): told straight +10 (+14 for job cuts), dressed up −6, left out +5, or −18 if somebody brings it up (65% with an open microphone, 45% written, 25% without questions)\nquestions come from the staff's real state: a broken promise, job cuts, people leaving, a loss, pay 10% under the market, tiredness over 55, 60 days waiting for a promotion\nhonest +5 (+9 on the hardest), and whoever asked −3 morale · a promise +12, whoever asked +4, and you have to keep it · around it −10 (−15), whoever asked −5; written questions count 70%\nmorale for everyone = (what they remember − 50) ÷ 10, from −4 to +3, where they remember (their best moment + the last one) ÷ 2\na promise is checked after 85 days: broken −3 morale for everyone, fading over 180 days, and somebody asks about it next time; kept +1, fading over 90 days; total from −8 to +3",
    p: [
      ["table", "coffee ×0.4 · pizza ×1 · party ×4 the usual cost; dinner at the end €30 a head (1998)"],
      ["on stage", "how much each choice moves trust is a game setting"],
    ],
    ref: "Greenberg, J. (1990). Employee theft as a reaction to underpayment inequity: the hidden cost of pay cuts. J. Applied Psychology 75(5). Robinson, S. L. (1996). Trust and breach of the psychological contract. Administrative Science Quarterly 41(4). Bradler, C., Dur, R., Neckermann, S. & Non, A. (2016). Employee recognition and performance: a field experiment. Management Science 62(11). Kahneman, D. et al. (1993). When more pain is preferred to less. Psychological Science 4(6).",
  },
  {
    id: "showtime",
    grp: "Products",
    name: "Launch night",
    drives: "Products → Launch night: who comes, whether the live demo works, and what the night leaves",
    f: "who would come = 30 + 40,000 × (reputation ÷ 100)³ + 5% of all your users, up to the seats\nP(live demo works) = e^(−(0.05 + 0.1 × bug density × (1 + the team's tiredness))), from 10% to 97%; after a restart 35% + half of that; both settled when you go on stage\naudience: starts at 38 out of 100, and each good moment adds less the closer it is to 100; an empty hall, a crash or a high price takes away\nwhat they remember = (their best moment + the last one) ÷ 2; q = (that − 60) ÷ 40\nsign-ups = people there × 35% × (what they remember over 30 ÷ 70)² × the share willing to pay the price\nnew-user rate × (1 + q × reach × share of seats taken), fading over 30 days; press effect × (1 + 0.3q); reputation + 3q\n“One more thing”: unless two new features ship, users expect 1.5 points more value from day 90 to day 730\nskipped or left halfway: the rest of the night goes by without your choices, and its good moments are worth 35%",
    p: [
      ["halls (1998 prices, +2.5% a year)", "computer club 60 seats €250 · theatre 500 seats €9,000 · arena 6,000 seats €200,000"],
      ["reach", "0.25 · 0.4 · 0.6 (game settings)"],
      ["on stage", "how much each choice moves the audience is a game setting"],
    ],
    ref: "Kahneman, D., Fredrickson, B. L., Schreiber, C. A. & Redelmeier, D. A. (1993). When more pain is preferred to less: adding a better end. Psychological Science 4(6). Musa, J. D. (1975). A theory of software reliability and its application. IEEE Trans. Software Engineering SE-1(3). Oliver, R. L. (1980). A cognitive model of the antecedents and consequences of satisfaction decisions. J. Marketing Research 17(4).",
  },
  {
    id: "holt",
    grp: "Money",
    name: "Cash forecast: Holt's linear smoothing",
    drives: "Month-end estimate and the 12-month projection on Finance",
    f: "level  Lₜ = α·xₜ + (1−α)(Lₜ₋₁ + Tₜ₋₁)\ntrend  Tₜ = β(Lₜ − Lₜ₋₁) + (1−β)Tₜ₋₁\nsubscriptions in k months = L + T·(φ + φ² + … + φᵏ), damped trend φ = 0.9 (Gardner & McKenzie 1985): growth fades rather than running on forever\nJanuary in the projection: + corporate tax = rate × (this year's profit so far + projected rest − losses carried forward) [M71]; payroll × (1 + 85% of the suggested merit budget) from then on, unless the review is done [M85]\ncash = cash + subs + invoices (due + client's usual delay) + contracts − salaries − rent − hosting − loans\n80% band (accountant) = ±1.28 σ √k",
    p: [
      ["α, β", "0.5, 0.3"],
      ["σ", "sd of the last 12 monthly results"],
    ],
    ref: "Holt, C. C. (1957, repr. 2004). Forecasting seasonals and trends by exponentially weighted moving averages. Int. J. Forecasting 20(1). Gardner, E. S. & McKenzie, E. (1985). Forecasting trends in time series. Management Science 31(10); damped trend did best in the M3 competition (Makridakis & Hibon 2000).",
    live: (s) => {
      const { month: m, ahead: p } = forecast(s);
      const values = { net: (m.net >= 0 ? "+" : "") + Math.round(m.net), trend: p.trend.toFixed(0) };
      return p.outDate
        ? tr("this month {{net}} · subs trend {{trend}}/mo · runs out {{date}}", { ...values, date: p.outDate })
        : tr("this month {{net}} · subs trend {{trend}}/mo", values);
    },
  },
  {
    id: "ltv",
    grp: "Money",
    name: "Unit economics (CFO)",
    drives: "Lifetime value vs acquisition cost advice",
    f: "LTV = ARPU × gross margin ÷ monthly churn\nCAC = marketing + sales salaries on the product ÷ new paying customers a month\npayback = CAC ÷ (ARPU × margin) months",
    p: [["rule of thumb", "LTV/CAC ≥ 3 is healthy, < 1 loses money"]],
    ref: "Gupta, S. & Lehmann, D. R. (2003). Customers as assets. Journal of Interactive Marketing 17(1).",
    live: (s) => ["no finance staff", "accountant: band, collections, advice", "CFO: unit economics"][financeTier(s)],
  },
  {
    id: "bass",
    grp: "Products",
    name: "Bass diffusion with churn",
    drives: "Users gained and lost every day",
    f: "N ← N + (p′ + q′N/M)(M − N)/365 − N·(1 − (1 − c′)^(1/30))\np′ = p·h·(marketing response);  q′ = q·h·rating/4\nc′ = churn × support response × (1 + ½(3 − rating) if rating < 3)",
    p: [
      ["p, q", "per category, e.g. business apps 0.02 / 0.4"],
      ["h", "hype factor 0.5 + H/100"],
    ],
    ref: "Bass, F. M. (1969). A new product growth model for consumer durables. Management Science 15(5).",
    live: (s) => {
      const p = first(s);
      return p
        ? `${p.name}: N = ${Math.round(p.users)}, marketing ×${f2(p.fx.p)}, churn ×${f2(p.fx.churn)}`
        : "no product on the market yet";
    },
  },
  {
    id: "adbudg",
    grp: "Products",
    name: "ADBUDG response curves",
    drives: "What marketing and sales effort buys, with diminishing returns",
    f: "R(x) = lo + (hi − lo)·x^c / (d + x^c)\nx = effort carried over: x ← x + (today − x)/10 on working days (adstock)\npaying subscribers move 1/10 of the way to users × conversion each day\nmarketing: p multiplier 1 + R(x; 0, 4, 1.4, 0.6)\nsales: conversion 1 + R(x; 0, 1.5 B2B or 0.4 consumer, 1.2, 0.8)\nnew business: offer rate 1 + R(x; 0, 1.5, 1.2, 0.6)",
    p: [["x", "skill-weighted person-days per day"]],
    ref: "Little, J. D. C. (1970). Models and managers: the concept of a decision calculus. Management Science 16(8). Broadbent, S. (1979). One way TV advertisements work. J. Market Research Society 21(3).",
    live: (s) => {
      const p = first(s);
      return p ? `${p.name}: marketing ${f2(p.gtm.marketing)}, sales ${f2(p.gtm.sales)} person-days today` : "—";
    },
  },
  {
    id: "deals",
    grp: "Products",
    name: "Sales deals",
    drives: "Enterprise contracts (B2B) and sponsorships (consumer)",
    f: "Daily deal chance = min(50%, rate × sales effort × rating / 4 × pace)\nRate = 12% for businesses or 6% for consumers. An unrated product uses 3.\nPace (businesses only; 1 for consumers) = min(1, quota ÷ (24 × contract)) × max(0, 1 − seats sold ÷ seats in the market)\nQuota = 4.6 × a salesperson's full pay a year (2 × 12 × the market pay of a Regular). Contract = 25 seats × 80% of list price × 12.\nSeats in the market = category market × industry share × hype × device reach × 25. Seats sold = users of all your products of that category and industry.\nBusiness deals also require a budget check.\nSeats = round(Lognormal(25, 0.6)) at 80% of list price.\nConsumer sponsorship = round(Lognormal(1500, 0.5) × (1 + users / 50000)) in euros.\nPaid once on the deal date. No expiry or renewal.",
    p: [],
    ref: "Poisson arrivals thinned by win rate; lognormal deal sizes: Mitzenmacher, M. (2004). Internet Mathematics 1(2). Quota: The Bridge Group (2026), AE Models, Motions and Metrics (median quota 4.6 times on-target earnings). Saturation: Vidale, M. L. & Wolfe, H. B. (1957), An Operations-Research Study of Sales Response to Advertising, Operations Research 5(3).",
  },
  {
    id: "support",
    grp: "Products",
    name: "Support queue with abandonment (Erlang-A)",
    drives: "Ticket backlog, wait times, churn and rating",
    f: "λ = users/400 × (1 + bugs/25) tickets/day;  μ = 30 × support effort\nserved = min(L + λ, μ);  abandoned = θ·(L + λ − served)\nW = L/λ (Little's law);  churn × (0.75 + 0.6(1 − e^(−W/5)))",
    p: [["θ", "0.12 of waiting customers give up per day"]],
    ref: "Palm, C. (1943), Erlang-A queue; Garnett, Mandelbaum & Reiman (2002), M&SOM 4(3). Little, J. D. C. (1961). Operations Research 9(3).",
    live: (s) => {
      const p = first(s);
      return p
        ? `${p.name}: λ = ${f2(product(s, p).tickets)}/day, backlog ${Math.round(p.fx.backlog)}, wait ${f2(p.fx.backlog / Math.max(0.1, product(s, p).tickets))} days`
        : "—";
    },
  },
  {
    id: "defects",
    grp: "Products",
    name: "Latent defects (Goel–Okumoto)",
    drives: "Bugs keep surfacing after release, faster with more users",
    f: "on release: latent += Poisson(0.35 × points × (1 − QA coverage))\nfound/day = latent × (1 − e^(−b)),  b = 0.004 × (1 + log₁₀(1 + users/100))",
    p: [["QA", "QA tasks remove latent defects before release"]],
    ref: "Goel, A. L. & Okumoto, K. (1979). Time-dependent error-detection rate model for software reliability. IEEE Trans. Reliability R-28(3).",
    live: (s) => {
      const p = first(s);
      return p ? `${p.name}: ${Math.round(p.latent)} latent, ${Math.round(p.bugs)} open` : "—";
    },
  },
  {
    id: "kano",
    grp: "Products",
    name: "Kano decay and rising expectations",
    drives: "A product that stops shipping slowly loses its rating",
    f: "value = Σ shipped (1 + 0.8 × 0.5^(age/540 days))\nexpected = 3 + 0.35 × category age + 1.2 × years on market\nr̂ = 1 + 4σ(0.35(value − expected) + 0.04(quality − 55) − 0.12·bug density − 1.2·support wait − outage)",
    p: [["delight half-life", "540 days"]],
    ref: "Kano, N. et al. (1984). Attractive quality and must-be quality. J. Japanese Society for Quality Control 14(2).",
    live: (s) => {
      const p = first(s);
      return p ? `${p.name}: value ${f2(product(s, p).value)} vs expected ${f2(product(s, p).expected)} → r̂ ${f2(product(s, p).now)}` : "—";
    },
  },
  {
    id: "rating",
    grp: "Products",
    name: "Bayesian rating with decaying votes",
    drives: "Star rating, which drives word of mouth",
    f: "v ← v·0.5^(1/180) + 0.0004·users;  Σr ← Σr·0.5^(1/180) + new votes·r̂\nR = (Σr + m·C)/(v + m)",
    p: [
      ["C", "3.5"],
      ["m", "30"],
    ],
    ref: "Bayesian average (empirical-Bayes shrinkage). Miller, E. (2009). How Not To Sort By Average Rating.",
  },
  {
    id: "outage",
    grp: "Products",
    name: "Outages under load",
    drives: "Downtime risk grows as users outgrow your operations",
    f: "ρ = min(0.95, (users/15000 + 0.05) / (0.25 + ops effort + reliability/20))\nP(outage today) = 0.002 × (1 + ρ/(1 − ρ)) × (1 + debt/200) × (1.5 if a feature shipped in the last 3 days)",
    p: [
      ["L = ρ/(1 − ρ)", "M/M/1 mean queue length as a stress index"],
      ["×1.5 after a release", "change failure rate (DORA)"],
    ],
    ref: "Kleinrock, L. (1975). Queueing Systems, Vol. 1. Wiley. Forsgren, Humble & Kim (2018), Accelerate (change failure rate).",
  },
  {
    id: "reliability",
    grp: "Products",
    name: "Reliability: incidents, uptime, SLA",
    drives:
      "Product → Reliability: hours down, uptime, MTTR/MTBF, error budget, SLA credits; angry reviews; reputation only for outages people notice",
    f: "on-call coverage c = min(1, ops effort averaged over working days ÷ (0.2 + 0.15·log10(1 + users/2000))): about one ops engineer per product covers it\nhours down ~ lognormal(median = 0.6 + 8.5·(1 − c)^1.5 h, σ 0.8), max 72 h\nusers lost = min(5%, 0.2% × hours); angry reviews = users × 0.0004 × min(12, 1 + hours) × 1.5 at 1.3★\nreputation −min(1, users/20000) × min(3, hours/4) × (0.5 B2B, 0.3 consumer), only if ≥ 0.05\navailability = 1 − hours down ÷ hours; error budget = (1 − SLO) × 30 days\nmonthly SLA miss → service credits: 10% of MRR (25% under 99%, 50% under 95%)\nneeds ops when on-call coverage < 70% and: an SLA miss in 90 days, the error budget spent, ≥ 4 h down in 30 days, or > 5k users with coverage < 40%; an outage of ≥ 2 h (or ≥ 2k users) then brings a request to post an ops job (every 60 days at most, none while one is open), team leads ask for it too\nB2B paid conversion × (1 + 8% per SLA step), × 0.9 with no SLA",
    ref: "Beyer, Jones, Petoff & Murphy (2016). Site Reliability Engineering (Google), ch. 3–4: SLOs and error budgets. Lognormal repair times: Kececioglu (1995), Maintainability Engineering. Credit tiers modelled on public cloud SLAs.",
    p: [],
    links: [
      ["Banco de España DO 2432: gross rental yield (annex A.4)", "https://repositorio.bde.es/bitstream/123456789/37872/1/do2432.pdf"],
      ["SRE book: SLOs", "https://sre.google/sre-book/service-level-objectives/"],
      ["Embracing risk (error budgets)", "https://sre.google/sre-book/embracing-risk/"],
    ],
    live: (s) =>
      s.products
        .filter((p) => p.stage !== "dev")
        .map((p) => `${p.name} ${(p.uptime * 100).toFixed(2)}%`)
        .join(" · ") || "no live products",
  },
  {
    id: "ranking",
    grp: "Company",
    name: "World ranking and company stages",
    drives: "Ranking screen: your stage, your world rank, the giants, the race for #1",
    get f() {
      return (
        "world industry W(year): software + IT services, €330B (1998) → €750B (2008) → €1.6T (2024)\ngiants: revenue = arc(year) × e^f, f ← 0.97·f + N(0, 0.012) (+0.8%/month while fighting you); arcs follow real archetypes, names invented\nbelow them, Zipf: the k-th firm makes A·k^−1.05, A = 3.5% of W; your rank in the tail = (A ÷ revenue)^(1/1.05)\n260 large firms: log-rank random walk (Gibrat) with momentum drift ← 0.9·drift + N(0, 0.006), σ larger for smaller firms, a 1%/month pull to the curve; below #420 they drop out and risers replace them\ngiants enter game markets at historical dates as rivals (brand 1.2–3, at most two per market)\nfight back: a firm you reach 85% of may push for a year\nstages: Startup (registered) → Scale-up → Mid-size → Corporation → Multinational (1,000 or €500M, 3+ countries) → Megacorp (€10B or 10,000, top 25) → World #1\nmarket value = revenue × EV/Sales(era) × clamp(1 + 2.5·growth, 0.5, 3); Unicorn ≥ €1B\nthe tail ends at the number of software firms in the world (≈0.6M in 1998 → ≈2M in 2024; Eurostat SBS, US Census SUSB): no rank below last" +
        "\n" +
        tr(
          "Scale-up requires 10 employees at the start and annualized growth above 20% in employment or revenue. Growth = (end / start)^(1/3) − 1. Compare staff counts 36 months apart or two full revenue years ending 36 months apart. Size uses current staff, trailing revenue and current assets. Reach 50 or 250 staff, or exceed both financial limits. Revenue/assets in millions before 2005 are 7/5 and 40/27. From 2005 they are 10/10 and 50/43. These are game milestones using EU thresholds, not legal eligibility tests.",
        )
      );
    },
    ref: "Axtell, R. (2001). Zipf distribution of U.S. firm sizes. Science 293. Gibrat, R. (1931). Les inégalités économiques. Stanley, M. et al. (1996). Scaling behaviour in the growth of companies. Nature 379. EU Recommendations 96/280/EC and 2003/361/EC (SME definition). OECD-Eurostat (2007). Manual on Business Demography Statistics: high-growth enterprises. Gartner IT spending forecasts. Damodaran, A. EV/Sales by industry (NYU Stern).",
    p: [],

    live: (s) => {
      if (!s.world) return "no ranking yet";
      const r = ranking(s),
        m = r.find((x) => x.me);
      return `#1 ${r[0]?.name} ${fmtRev(r[0]?.rev ?? 0)}${m ? ` · you ${fmtRank(m.rank)} ${fmtRev(m.rev)} · ${stageOf(s).l}` : ""}`;
    },
  },
  {
    id: "advice",
    grp: "Products",
    name: "Market advice with actions",
    drives: "Products → Market & rivals: what your marketing lead recommends, and the buttons to do it",
    f: "the advisor (best marketing manager/CMO, or you in the CMO seat) sees each cause of lost users through noise: seen = true · e^(σ·z), σ = 0.8·(1 − skill/100), z ~ N(0,1) fixed per product and month\nadvice fires when a seen cause is over 20% of leavers: support → hire support; ads → ad rate at the lifetime optimum; rivals → match price, features first; rating → bugs first, QA; marketing reach (ADBUDG) → another marketer; full market → new product or acquisition; past peak → freeze\nsuggested numbers are off by e^(0.3·(1 − skill/100)·z); confidence: ≥75 confident, ≥50 fairly sure, else a hunch",
    ref: "Green, D. M. & Swets, J. A. (1966). Signal Detection Theory and Psychophysics. Little, J. D. C. (1970). Models and managers: the concept of a decision calculus.",
    p: [
      ["σ reading", "0.8·(1−k)"],
      ["σ numbers", "0.3·(1−k)"],
    ],
    links: [
      ["Signal detection theory", "https://en.wikipedia.org/wiki/Detection_theory"],
      ["ADBUDG (Little 1970)", "https://en.wikipedia.org/wiki/Advertising_response_model"],
    ],
  },
  {
    id: "gtmhire",
    grp: "Products",
    name: "Next hire for growth: marketer or salesperson",
    drives: "Products → Sales & marketing: which hire adds more revenue, read by your marketing lead (or you)",
    f: "each option is valued as the monthly revenue it adds after H = 6 months, set against its monthly cost (market pay + employer social security): the marginal revenue product of labour; the next hire goes where it is largest (equimarginal principle)\nmarketer: Δusers/month = innovators · (pMul(m + e)/pMul(m) − 1), pMul = 1 + ADBUDG(m; 0, 4, 1.4, 0.6); kept for H months at monthly churn c: Σ (1−c)^t = (1 − (1−c)^H)/c; × revenue per user (MRR / users)\nsalesperson: paying · price · (conv(sa + e)/conv(sa) − 1), conv = 1 + ADBUDG(sa; 0, 1.5 B2B or 0.4, 1.2, 0.8); + business deals: Δdeals/month · 25 seats · 80% of price, kept as above (consumer: one-off sponsorships)\ne = one person's effort on the product today (else 0.8 person-days)\nsupport first when tickets outrun square-root staffing and customers wait over a day\nthe reader sees each estimate through noise e^(σ·z), σ = 0.8·(1 − skill/100), as in the market advice",
    ref: "Hicks, J. R. (1932). The Theory of Wages (marginal revenue product of labour). Little, J. D. C. (1970). Models and managers: the concept of a decision calculus (ADBUDG). Bass, F. M. (1969). A new product growth model for consumer durables. Halfin, S. & Whitt, W. (1981). Heavy-traffic limits for queues with many exponential servers (square-root staffing).",
    p: [
      ["horizon H", "6 months"],
      ["deal size", "25 seats · 80% of price"],
      ["σ reading", "0.8·(1−k)"],
    ],
    links: [
      ["Marginal revenue productivity theory of wages", "https://en.wikipedia.org/wiki/Marginal_revenue_productivity_theory_of_wages"],
      ["Equimarginal principle", "https://en.wikipedia.org/wiki/Equimarginal_principle"],
      ["Bass diffusion model", "https://en.wikipedia.org/wiki/Bass_diffusion_model"],
      ["ADBUDG (Little 1970)", "https://en.wikipedia.org/wiki/Advertising_response_model"],
    ],
  },
  {
    id: "okr",
    grp: "People",
    name: "Executive meetings and OKRs",
    drives: "Company → Leadership: quarterly proposals from your C-levels, the plan you approve, its score",
    f: "[M120] a profitable month = revenue − costs before the yearly corporate tax (IAS 1 profit before tax); ‘in a row’ counts back from the last closed month until a loss; the yearly tax itself is computed on pre-tax profit\n[M120] a headcount goal's gap is filled first by what team leads ask for, each need with its own count (support: square-root staffing need − effective support capacity; accountants: staff/40 − capacity; recruiters: to 80% HR cover at 1 per 60; builders: up to 6 per product by waiting requests, only on products with market headroom below the 4.3★ saturation guard), most urgent first; below 50 people the rest follows the company's current mix of product roles (largest remainder, skipping overstaffed support roles), while at 50+ people the plan only hires for measured work needs, so back-office roles only come from a real need\nthe plan is fixed for the quarter once agreed (Doerr: OKRs are set quarterly and not rewritten mid-quarter): new ideas are counted and join only on Re-plan; a step that came true stays ticked for the quarter; deal-backed steps (look at buying, due diligence, buy) follow the live market monthly: their company and figures refresh, and a step for a deal that is gone is removed\n[#272] seats: CEO, CTO, CMO, VP of Sales, CFO, General Counsel, CPO, CISO, COO, Head of People; a hired CEO covers every seat nobody holds (including legal), and you speak for your own seat\nevery seat has a live effect (or, with no department staff yet, works through its goals and tools): the CEO management boost = 1 + 6% × skill/100 (half without an approved plan) multiplies delivery, marketing/sales effort and back-office capacity; each department head adds +4% × leadership/100 to delivery, marketing/sales effort and that department's capacity (finance, people, legal); the CPO tests the backlog across all products (prioritising uncovered ones) and advises another product manager when untested backlog ideas exceed the quarterly capacity of 3 ideas per PM/CPO; the CMO reads the market; the VP of Sales is the lead salesperson for offers; the General Counsel, CFO and Head of People count as their department's capacity and unlock that department's tools; the COO carries out empty-seat plan steps and proposes operations goals; the CISO boosts security engineers' work and proposes the security hire\neach quarter: proposals with a measurable target from the company's numbers (bugs ×0.4, coverage 70%, users +25% or at least 100, operating revenue over the last 12 closed months excluding one-off asset sales +15%, MRR +20%, runway 12 months, 3 profitable months, client work ×1.3 last quarter, headcount to the next size band or task demand, morale 75, rating +0.2, product launch 1.0, features +2, legal coverage 60%, zero at-risk contractors, contracts on the current template, pay ≥92% of market, 3 ideas tested per PM/CPO, security maturity +30 points under 100%)\nyou pick up to 5; score = progress from start to target, clamped 0–1 (0.7 = good)\nreview: an exec's goal ≥ 0.7 → +3 morale, below → −1; a meeting you never held → −2 to every exec\n[M115] a hired CEO: picks one focus each quarter (runway < 6 mo → survive; bugs > 25 or coverage < 40% → foundations; a growing market worth > half your revenue → enter; an affordable deal → buy growth; runway < 12 → profitable growth; before mid-size → grow the best product; else scale), pre-picks goals that fit it, covers seats nobody holds, and can approve and act on the plan\nmanagement boost on everyone's output = 1 + 6% × CEO skill/100 (half without an approved plan); CEO skill = 0.6·sales + 0.4·ops\n[M116] C-levels (the CEO, Executive-level managers at level 7) sit in Leadership, not in a team: no project work; each lifts their own discipline's output by 1 + 4% × leadership/100 (engineering, ops and QA count as one)\n[M117] action plan per goal: concrete steps (priorities, price toward the reference price, ad rate at the lifetime optimum, hires from team needs, autopilot, raises for the most underpaid, cost cuts sorted by €/month saved: half-empty offices, perks, products whose hosting exceeds their revenue, loss-making subsidiaries); a step is done when the state says so\nCEO judgement (bounded rationality, random-utility choice): each focus gets an urgency u from the numbers; the CEO sees u + σ·z, z ~ N(0,1), σ = 3·(1 − skill/100), and picks the highest; when that differs from the true best, the review says so in hindsight\nCEO execution: each step fails with p = 0.05 + 0.30·(1 − skill/100) (deterministic draw: FNV-1a hash → Box–Muller; threshold Φ⁻¹(1−p) by Acklam's approximation); buying a company is never delegated\nyou can hold any seat: as CTO/CMO/CFO… you propose that domain's goals and your leadership lifts its department (+4%·lead/100) like a hired C-level; a hire in that seat takes it over\n[M118] each leader carries out the steps of their own seat (CMO: marketing and prices; VP Sales: autopilot, sales hires; CTO: priorities, QA/ops/design hires; CFO: cuts, due diligence; Head of People: raises, hiring); steps of empty seats go to a CEO you delegated to, else to you; leader skill = ½·leadership + ½·craft, failure p = 0.05 + 0.30·(1 − skill/100)\n[#35] seats added: Chief Product Officer (an Executive-level product manager, usual from 25 staff: hire a PM, test 3 ideas per PM a quarter, launch products, ship features) and COO (a hired role, usual from 40: carries out the steps of empty seats, proposes cover/productivity/runway goals; skill = 0.6·sales + 0.4·ops)\n[#272] every seat shows its live effect in Leadership: boost %, staff covered, and the numbers its seat moves (legal coverage, at-risk contractors, PMs and ideas tested, open bugs, coverage, security maturity, COO steps; etc.)\n[#35] a hired exec's read of their domain: each goal they should propose is missed with the same p = 0.05 + 0.30·(1 − skill/100) (hash draw per quarter, exec and goal)\n[advisor] what the strategist (CSO) or a bought review saw, and what anyone would notice: its priority actions that no other goal answers enter the quarterly meeting as one goal: each action is a step (done when the state shows it or the player ticks it), one-click steps are executed by the area's chief, else the CSO, with the same leadership failure chance as any plan step; Company → Advisor → Add to quarterly goals adopts or refreshes that goal as CSO, else founder (if the quarter already has five goals, a headcount goal is replaced first, else the last picked goal)\n[guardrails] headcount goals past 50 people build steps only from measured needs (no stale current-mix fallback); delegated plan steps skip support roles while company support capacity covers demand, skip build roles while no product has market headroom, and cap each role at today's measured demand\n[#352] the recommended plan: each goal is worth the advisor's problems it answers (critical 3, watch 1), its fit with the focus (main aim 2, others 1) and a say for its owner (1); what a chosen goal already covers counts once; goals are added best first (greedy maximum coverage, at least 1 − 1/e of the best possible) until nothing adds 1 or the plan is full: five goals, three with under six months of money or after two quarters averaging under 55%\n[#352] with under six months of money: survival comes ahead of every other focus, goals that add spending aren't recommended, income goals drop their hiring steps, and no chief opens a post whose salary (×1.3) would leave less than six months\n[#352] no chief overlooks a goal the focus asks for or one that answers a critical problem; what no chief brings becomes the advisor's goal, owned by the CSO or else the CEO\n[#352] without a hired CEO you choose the focus until the plan is approved\n[#352] on pace = score ≥ 70% × share of the quarter gone by\n[#352] a chief who brings goals two quarters running and gets none into the plan: −3 morale\n[#352] cost gap = net burn − cash ÷ 12 − savings listed; salaries to find = gap ÷ average salary cost\n[#357] every week each open step is tried by its owner: the seat's chief, else the director of that department's organization, else (hiring) the Head of People, else a CEO you delegated to, else the COO; when the owner fails, the next in line tries the same week: chance done = 1 − p₁·p₂ (two independent units in parallel). A step nobody may start yet says why\n[#357] entering a market: the CPO or CMO drafts and starts the product once a team can give each product 3 engineers and there are six months of money; a beta is launched when launch advice says it is ready; buying companies or offices always waits for you\n[#357] under 50 people the headcount goal is what team leads ask for (at most 8 a quarter); under 10 people it is 10\n[#357] a COO lifts departments without a chief by 2% × leadership/100, half a chief's effect",
    ref: "Grove, A. (1983). High Output Management. Doerr, J. (2018). Measure What Matters. Google re:Work, Guide: Set goals with OKRs. IFRS 5, Non-current Assets Held for Sale and Discontinued Operations (IASB). Simon, H. A. (1955). A behavioral model of rational choice. QJE 69(1). McFadden, D. (1974). Conditional logit analysis of qualitative choice behavior. Wagner, J. A. (1994). Participation's effects on performance and satisfaction. Academy of Management Review 19. Bloom, N. & Van Reenen, J. (2007). Measuring and explaining management practices across firms and countries. QJE 122. Bandiera, O., Hansen, S., Prat, A. & Sadun, R. (2020). CEO behavior and firm performance. JPE 128. Bennett, N. & Miles, S.A. (2006). Second in Command: The Misunderstood Role of the Chief Operating Officer. Harvard Business Review 84(5):70–78 (the COO as executor, among seven types). Nemhauser, G. L., Wolsey, L. A. & Fisher, M. L. (1978). An analysis of approximations for maximizing submodular set functions—I. Mathematical Programming 14, 265–294. Korsgaard, M. A., Schweiger, D. M. & Sapienza, H. J. (1995). Building commitment, attachment, and trust in strategic decision-making teams: the role of procedural justice. Academy of Management Journal 38(1), 60–84. The weights and the six months are set for play. Barlow, R. E. & Proschan, F. (1975). Statistical Theory of Reliability and Life Testing (parallel systems).",
    p: [],
    links: [
      ["Signal detection theory", "https://en.wikipedia.org/wiki/Detection_theory"],
      ["Bounded rationality (Simon 1955)", "https://en.wikipedia.org/wiki/Bounded_rationality"],
      ["Random utility / discrete choice (McFadden 1974)", "https://en.wikipedia.org/wiki/Discrete_choice"],
      ["Box–Muller transform", "https://en.wikipedia.org/wiki/Box%E2%80%93Muller_transform"],
      ["Acklam: inverse normal CDF", "https://web.archive.org/web/20151030215612/http://home.online.no/~pjacklam/notes/invnorm/"],
      ["Fowler–Noll–Vo hash", "https://en.wikipedia.org/wiki/Fowler%E2%80%93Noll%E2%80%93Vo_hash_function"],
      ["OKR", "https://en.wikipedia.org/wiki/Objectives_and_key_results"],
      ["re:Work guide to OKRs", "https://rework.withgoogle.com/guides/set-goals-with-okrs/steps/introduction/"],
      [
        "IFRS 5 (discontinued operations)",
        "https://www.ifrs.org/issued-standards/list-of-standards/ifrs-5-non-current-assets-held-for-sale-and-discontinued-operations/",
      ],
      ["High Output Management", "https://en.wikipedia.org/wiki/Andrew_Grove"],
      ["Greedy maximum coverage (Nemhauser et al. 1978)", "https://doi.org/10.1007/BF01588971"],
      ["Having a say in decisions (Korsgaard et al. 1995)", "https://doi.org/10.5465/256728"],
    ],
    live: (s) =>
      s.exec
        ? `${s.exec.q}: ${s.exec.held ? `${s.exec.picked.length} goals approved` : `${s.exec.props.length} proposals waiting`}${s.exec.hist[0] ? ` · last quarter ${Math.round(s.exec.hist[0].avg * 100)}%` : ""}`
        : "no executive meetings yet",
  },
  {
    id: "acquisitions",
    grp: "Company",
    name: "Buying companies",
    drives: "Ranking → Buy companies: prices, due diligence, subsidiaries' results",
    f: "for sale: 4–5 companies a month, revenue ≈ yours × lognormal(median 0.4, σ 0.9); margin ~ N(8%, 14%), growth ~ N(10%, 18%)\nworth = revenue × EV/Sales(era) × clamp(1 + 2.5·growth, 0.5, 3) × clamp(0.6 + 2·margin, 0.3, 1.4)\nprice = worth (at the reported margin) × 1.3 (control premium)\nreported margin: a range around the truth, not centred; due diligence (1% of price, ≥ €5k) reveals it\neach month: revenue/12 in, revenue/12 × (1 − margin) out; first year −6 pts margin and −3% growth (integration)\ngrowth g ← 0.92·g + 0.08·8% + N(0, 3%); revenue × e^(g/12 + N(0, 3%))\nselling: 90% of worth; goodwill amortised over 10 years\n[M118] merge in (up to 60 people): the firm's products go live with ≈85% of its revenue as product revenue (services end with the deal), its people join in a team of their own at market pay, morale 62, and leave twice as often for two years (Ranft & Lord 2000; Kapoor & Lim 2007); [#277] the product records inspected in due diligence become the real products (names, category, model, stack, users, MRR, rating, bugs, debt, features, weekly history and changelog preserved)\n[#81] merged people keep their years of service (transfer of undertaking, EU Directive 2001/23/EC; Spain ET art. 44): no probation, severance by the law where they work; you review who stays\n[#81] its office becomes yours: leased, ≈10 m² per desk (BCO occupier density 2018), 1–4 years of lease left; leaving earlier costs 3 months' rent; the bought firm is your local entity\n[#81] cutting a subsidiary's staff: kept share k; revenue × k^0.75 (Cobb-Douglas, labour elasticity 0.75); costs = staff part (70%) × k + the rest × the revenue change; severance per person at the firm's average pay and 3 years' tenure\n[#276] permanent M&A record (Company → Mergers & acquisitions): maHistory events for bought, merged, sold, closed with target name/country/city/founded, buyer, what, price, revenue, heads, products, rationale (growth/market/turnaround/products/expansion), product ids/names, employee ids, team and office; status subsidiary / integrated / sold / closed; old saves derive minimal records from current subsidiaries, acquired products and acquired people; employee cards and careers show the source company and acquisition date; the next all-hands gets a celebration hero, a headline, products/people, rationale, leadership note and before/after metrics",
    ref: "Akerlof, G. (1970). The market for lemons. QJE 84. Christensen, C., Alton, R., Rising, C., Waldeck, A. (2011). The new M&A playbook. HBR. Damodaran, A. (2005). The value of control. Mergerstat control premium studies. Spain: Real Decreto 602/2016 (goodwill amortised over 10 years).",
    p: [],
    links: [
      ["Acqui-hiring", "https://en.wikipedia.org/wiki/Acqui-hiring"],
      ["Market for lemons", "https://en.wikipedia.org/wiki/The_Market_for_Lemons"],
      ["Control premium", "https://en.wikipedia.org/wiki/Control_premium"],
      ["Due diligence", "https://en.wikipedia.org/wiki/Due_diligence"],
    ],
    live: (s) => {
      const bought = (s.subs ?? []).filter((x) => x.kind !== "outsourcing");
      return `${(s.world?.deals ?? []).length} for sale · you own ${bought.length}${bought.length ? ` (${fmtRev(bought.reduce((a, x) => a + x.rev, 0))} a year)` : ""}`;
    },
  },
  {
    id: "staffcuts",
    grp: "Leadership",
    name: "Staff cuts: who goes, what it costs, what it does to the rest",
    drives: "Company → Leadership → Staff cuts, everyone's morale, who quits, severance and the wait the law asks for",
    f: "who, in order: lowest (value lost + severance) ÷ monthly cost saved (greedy knapsack); value lost = the cost of replacing them, × 3 for the only one in a role; never you, C-levels, or anyone leaving or in service\nsize suggested: the smallest that gives 12 months of money after the other cuts, at most half the staff; if none does, the one that makes the money last longest, and none when that buys under 3 months; the CFO raises it under 6 months of money, at most once a quarter, and never carries it out alone\nhit H = min(35, 8 + 90 × share of staff let go), × 0.67 when each is told in person and paid an extra month (sizes and care factor are game settings; direction from the cited studies)\nday one: −0.6·H on everyone's morale, −5 more for team-mates; the morale target then carries −H, fading evenly to 0 over 365 days; rounds add up (at most −45); −15 while cuts are announced and pending\nwork slows through the usual output formula\nextra voluntary turnover: 12-month rate among survivors, Trevor & Nyberg (2008): 13.0% after downsizing 0.5% of staff, 14.1% at 2%, 14.9% at 5%, 15.5% at 10%, against 10.4% for non-downsizers; excess Δ = max(0, 13.0% × (share ÷ 0.005)^0.058 − 10.4%), × 0.67 with care (game setting); monthly quit hazard h = 1 − max(0, (1 − h0)^12 − Δ)^(1/12) for 365 days after the round (h0 is the usual hazard with the HR, remote-work and acquisition multipliers; the 12-month rate rises by Δ); rounds combine as Δ = 1 − ∏(1 − Δi); the morale hit is excluded from h0 so quits follow the published rate, not twice\nafterwards: every open post closes and leads open none for 90 days; the jobs aren't listed for replacement\nSpain, economic reasons: 20 days' pay per year, up to 12 months, plus 15 days' notice (30 before 19 Sep 2010; Ley 35/2010, BOE 18 Sep 2010, in force 19 Sep 2010)\ncollective dismissal wait: EU (Directive 98/59/EC): within 30 days, 10 people in a staff of 21–99, 10% at 100–299, 30 from 300, after EEA accession; Spain counts 90 days and also applies under 20 staff (ET art. 51); UK (TULRCA 1992 s.188): 20 people in 90 days, 30 days for 20–99, 90 days for 100+ before 6 Apr 2013 and 45 days after (SI 2013/763); US (WARN Act): staff 100+, 50 people who are a third of the staff or 500, 60 days; China: 30 days, any economic layoff under Labor Law art. 27 from 1 Jan 1995, then 20 people or 10% of staff under Labor Contract Law art. 41 from 1 Jan 2008; India: 3 months' notice and prior permission for retrenchment in industrial establishments with 300+ workers from 5 Mar 1976, 100+ from 21 Aug 1984 (IDA 1947 s.25-N), 300+ factory/mine/plantation from 21 Nov 2025 (IR Code 2020 s.79); South Korea: 50 days' notice to and consultation with the worker representative for any dismissal for managerial reasons from 20 Feb 1998 (LSA art. 24); Russia: 3 months' notice to the union and employment service (2 months to each worker) for mass layoffs of 50 in 30 days, 200 in 60 days or 500 in 90 days from 1 Feb 2002 (Labour Code arts. 82/180; Resolution No. 99 of 5 Feb 1993). The game counts redundancies and staff by country, not by establishment.",
    p: [
      ["base hit", "8 points"],
      ["per 1% of staff", "0.9 points"],
      ["memory", "365 days"],
    ],
    ref: "Trevor, C. O. & Nyberg, A. J. (2008). Keeping your headcount when all about you are losing theirs: downsizing, voluntary turnover rates, and the moderating role of HR practices. Academy of Management Journal 51(2), 259–276. They report 12-month voluntary turnover rates of 13.0% after a 0.5% layoff, 14.1% at 2%, 14.9% at 5% and 15.5% at 10%, against 10.4% for non-downsizers (log-log elasticity 0.058). Datta, D. K. et al. (2010). Causes and effects of employee downsizing. Journal of Management 36(1), 281–348. van Dierendonck, D. & Jacobs, G. (2012). Survivors and victims, a meta-analytical review of fairness and organizational commitment after downsizing. British Journal of Management 23(1), 96–109 (overall fairness–commitment ρ = 0.40; procedural justice matters more for survivors). Dantzig, G. (1957), Discrete-variable extremum problems. Directive 98/59/EC; Estatuto de los Trabajadores arts. 51 and 53; Ley 35/2010 (BOE 18 Sep 2010); UK Trade Union and Labour Relations (Consolidation) Act 1992 s.188 and s.188(1A), as amended by SI 2013/763; US WARN Act (29 USC 2101); PRC Labor Law (1994) art. 27 and Labor Contract Law (2007) art. 41; India Industrial Disputes Act 1947 Ch. V-B ss.25-K/25-N (Act 32 of 1976, in force 5 Mar 1976; 100+ from Act 46 of 1982 on 21 Aug 1984), Industrial Relations Code 2020 ss.77/79 (in force 21 Nov 2025); Korea Labor Standards Act art. 24 (Act No. 5510, 20 Feb 1998); Russian Labour Code arts. 82/180 (in force 1 Feb 2002) and Government Resolution No. 99 (5 Feb 1993). The papers give the direction and turnover rates; the morale-hit sizes, care factor and 365-day fade are set for play.",
    links: [
      ["Trevor & Nyberg 2008", "https://doi.org/10.5465/amj.2008.31767250"],
      ["Datta et al. 2010", "https://doi.org/10.1177/0149206309346735"],
      ["van Dierendonck & Jacobs 2012", "https://doi.org/10.1111/j.1467-8551.2010.00724.x"],
      ["Directive 98/59/EC", "https://www.legislation.gov.uk/eudr/1998/59"],
      ["Estatuto de los Trabajadores", "https://www.boe.es/buscar/act.php?id=BOE-A-2015-11430"],
      ["Ley 35/2010", "https://www.boe.es/buscar/act.php?id=BOE-A-2010-14357"],
      ["TULRCA 1992 s.188", "https://www.legislation.gov.uk/ukpga/1992/52/section/188"],
      ["SI 2013/763", "https://www.legislation.gov.uk/uksi/2013/763/contents/made"],
      ["WARN Act", "https://www.law.cornell.edu/uscode/text/29/2101"],
      ["China Labor Law 1994", "https://english.mofcom.gov.cn/Policies/GeneralPolicies/art/2007/art_50931311cbf44ca1af6fd192aec75726.html"],
      ["China Labor Contract Law", "https://english.court.gov.cn/2015-08/17/c_761484_6.htm"],
      ["India Industrial Disputes Act", "https://labour.gov.in/static/uploads/2025/06/cb8f0f7945404bf95ecb48a22fa339e0.pdf"],
      ["India Industrial Relations Code", "https://labour.gov.in/static/uploads/2025/06/6ff01e55e0436173baa05bd2f36155fd.pdf"],
      ["Korea Labor Standards Act", "https://elaw.klri.re.kr/eng_mobile/viewer.do?hseq=59932&key=6&type=sogan"],
      ["Russia Labour Code", "https://www.ilo.org/dyn/natlex/docs/WEBTEXT/60535/65252/E01RUS01.htm"],
      ["Russia Resolution No. 99", "https://base.garant.ru/100271/"],
    ],
  },
  {
    id: "outsourcing",
    grp: "Company",
    name: "Outsourcing companies",
    drives: "Client work → Outsourcing and each company's own screen: prices, requests, agreements, time billed, reputation and accounts",
    f: "founding = entity set-up cost of the country; a country without your own entity waits for the registration; the entity's yearly upkeep is paid monthly\nonly client teams can become a company (no founder, C-level or product work)\n[#350] day price = (½·cost here + ½·cost at HQ) ÷ (1 − 25.5%) ÷ 21 × price level; cost = market salary for the level asked (interpolated) × (1 + employer social security); price level: low 0.9, market 1, premium 1.15\nrequests per working day ~ Poisson(demand × (0.01 + reputation/1500 + ADBUDG(sales) + 0.003 × happy clients) × level^−2)\nsales = output of its own people looking for clients + half of the director's time × (½·leadership + ½·business)\nwho can go: their skill in the role ≥ 90% of the level asked; the company itself never sends someone a running project needs\nclient satisfaction each month: S ← S + 0.35·(62 + performance − level asked − S); an empty seat scores 20; the client cancels it after 30 days\nrenewal at the end of the term: P = 1 ÷ (1 + e^(−0.08·(S − 52))); reputation moves 15% of the way to S when an agreement ends (never up below 50)\ninvoice on the 1st: days worked × day price, due in 30 days\ntime billed = billable days ÷ available days over the last three months\nprojects by itself: at most one a day per company, only if it fits the team, pays 0.75 × the local day rate, finishes with a quarter of the deadline to spare and doesn't make another job late\nprofit/month = received ÷ months (up to 12) − average monthly cost; cost = salaries + social security + office share by desks + entity upkeep\nvalue = sales × 1.48, scaled by growth (within ±20%) and margin\n[#356] selling it: price = its value × 0.9 (no control premium for you); people and teams go with it on the contracts they have (transfer of undertakings), so there is no severance; agreements and unfinished work go too; invoices already sent are still paid to you; these exits don't count as turnover",
    p: [
      ["gross margin", "25.5% (Kforce, staffing business, 2024)"],
      ["price elasticity", "−2"],
      ["time billed, healthy", "75% (SPI Research; 66% average in 2025)"],
      ["working days", "21 a month"],
      ["sales multiple", "EV/Sales 1.48 (Damodaran, Computer Services)"],
      ["cost allocation", "activity-based costing by occupied desk (Cooper & Kaplan 1988)"],
    ],
    ref: "Little (1970), Models and Managers: The Concept of a Decision Calculus (ADBUDG); Marshall (1890), constant price elasticity; Oliver (1980), expectancy disconfirmation; Brown (1959), exponential smoothing; McFadden (1974), logit choice; Cooper & Kaplan (1988), Measure Costs Right, HBR 66(5). The elasticity and the request rate's scale are set for play, not measured. Council Directive 2001/23/EC on transfers of undertakings (contracts pass to the buyer).",
    links: [
      [
        "Kforce 2024 results",
        "https://investor.kforce.com/news-and-events/news/news-details/2025/Kforce-Reports-Fourth-Quarter-2024-Revenue-of-343.8-Million-Full-Year-2024-EPS-of-2.68-Per-Share-Board-of-Directors-Approves-Increase-in-Quarterly-Dividend-for-Sixth-Consecutive-Year/default.aspx",
      ],
      [
        "Utilization in services firms (SPI, Deltek)",
        "https://www.deltek.com/resources/articles/professional-services-billable-utilization-historic-low/",
      ],
      ["Price-to-sales by industry (Damodaran)", "https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/psdata.html"],
      ["Expectancy disconfirmation", "https://doi.org/10.1177/002224378001700405"],
      ["Activity-based costing", "https://en.wikipedia.org/wiki/Activity-based_costing"],
    ],
    live: (s) => {
      const out = (s.subs ?? []).filter((x) => x.kind === "outsourcing");
      return out.length ? out.map((x) => `${x.name}: ${fmtRev(x.rev)} / 12m`).join(" · ") : tr("no outsourcing subsidiaries yet");
    },
  },
  {
    id: "runway",
    grp: "Company",
    name: "Runway",
    drives: "Top bar, HQ, Finance, the advisor, the board, funding advice, delegated hiring and the leadership's goals",
    f: "[#352] runway = cash ÷ net burn; no end when net burn ≤ 0\nnet burn = (salaries, offices, servers, perks, fees) + loan payments − subscriptions and ads − other earned income\nsubscriptions, ads and running costs are today's; client work, sponsorships, licences, subsidiaries, platform fees, bank and accountant are the average of the last three closed months\nleft out as one-offs: asset sales, funding, returned deposits, purchases\nbefore you register a company it uses your own account",
    p: [
      ["safe", "6 months"],
      ["comfortable", "12 months"],
    ],
    ref: "Net burn and runway as investors define them (cash ÷ monthly net burn). The 6 and 12 months are set for play.",
    links: [["Burn rate", "https://en.wikipedia.org/wiki/Burn_rate"]],
  },
  {
    id: "advisor",
    grp: "Company",
    name: "Company advisor",
    drives: "Company → Advisor: every problem there is, by area, its fixes and the goal they become. Who sees which is the next entry",
    f: "[#351] each finding compares one measure of the simulation with a limit; nothing is random\nmonths of cash = runway (its own entry); under 6 critical, under 12 watch\noverdue invoices > half a month of costs; services firm with < 65% of time billed\nsupport: capacity ÷ tickets over 1.5 or under 0.8\nfull market: users ≥ the product's market at your share (Bass ceiling); marketing isn't advised there\nprice under 75% of the market price; technical debt ≥ 50; more than 15 bugs and a rating under 3.8★; operations cover < 50% from 1,000 users; security < 25% from 5,000 users\npeople close to leaving: yearly quit risk ≥ 30%\ngrowth compares the last six months with the six before, once there are twelve\neach area belongs to a seat: money CFO, products CPO, technology CTO, people Head of People, client services COO; an empty seat falls to the CSO, else you\na step is done when its problem is gone, however you solved it",
    p: [
      ["cash", "6 and 12 months"],
      ["support", "0.8–1.5× tickets"],
      ["steps in a goal", "6 at most"],
    ],
    ref: "Management by exception (Taylor 1903, Shop Management); every measure uses the model listed for it on this screen. The limits are set for play.",
    links: [["Management by exception", "https://en.wikipedia.org/wiki/Management_by_exception"]],
  },
  {
    id: "strategist",
    grp: "Company",
    name: "Strategic advisor (CSO) and strategy reviews",
    drives: "Which of the advisor's findings reach you: Company → Advisor, the quarterly meeting and the leadership's plan",
    f: "[#374] five problems need nobody: cash running out, no income, unpaid invoices, support that can't cope, a product full of bugs\nany other is seen with chance 1 / (1 + e^(−(skill − difficulty) / 8)): a problem is an item of a test, its solver has an ability (Rasch model)\ndifficulty 25 (idle posts, prices, debt), 50 or 75 (full markets, stalled growth, subsidiaries), 10 less when critical; one draw per person, problem and quarter\nCSO's skill = 0.6 × business + 0.4 × operations − 25 × (1 − days in the company ÷ 90) for someone from outside + 15 in the area they come from\na review: a consultant of skill 40, 65 or 85 looks once; what they found stays good for 91 days\nfee = 3 × what the consultant earns in those days (level 1, 3 or 5 at the market pay of the year and place); 3 days, plus one per ten people, 20 at most\npromoting a leader gives +12 morale, taking it back −12\n\ntheir range for a number in three months: its middle is the forecast (Holt's damped trend for subscriptions and users, the cash forecast for money) misread by e^(0.3 × (1 − skill/100) × z); its width is meant to hold 80% of the times, but holds from 50% (skill 0) to 80% (skill 100): people are too sure of their ranges\na followed piece of advice is checked 90 days later: right when the number is inside the range\nearly warnings: the same forecasts one, two or three months ahead, with difficulty 55, 70 and 85\nmorale +1 for each piece of advice you follow (3 a week at most), −3 after a quarter with advice waiting over 60 days and none followed\ngoals that pull in opposite directions: saving against spending (they keep saving under 12 months of cash, or when the lack of it is critical) and a product's bugs against its features (bugs over 15), both read with the same misreading; the recommended plan leaves out the other one\nevery Monday they write to you when their most important point has changed",
    p: [
      ["skill 40", "sees 87% / 22% / 1% (easy / medium / hard)"],
      ["skill 65", "99% / 87% / 22%"],
      ["skill 85", "100% / 99% / 78%"],
    ],
    ref: "Rasch, G. (1960). Probabilistic Models for Some Intelligence and Attainment Tests. Maister, D. (1993). Managing the Professional Service Firm (the rule of three). Menz, M. & Scheef, C. (2014). Chief strategy officers: contingency analysis of their presence in top management teams. Strategic Management Journal 35(3). Bruhn, M., Karlan, D. & Schoar, A. (2018). The impact of consulting services on small and medium enterprises. Journal of Political Economy 126(2). Holt, C. C. (1957), damped as in Gardner, E. S. & McKenzie, E. (1985). Forecasting trends in time series. Management Science 31(10). Soll, J. B. & Klayman, J. (2004). Overconfidence in interval estimates. Journal of Experimental Psychology: Learning, Memory, and Cognition 30(2). Korsgaard, M. A., Schweiger, D. M. & Sapienza, H. J. (1995). Building commitment, attachment, and trust in strategic decision-making teams. Academy of Management Journal 38(1). Difficulties, morale, skills and days are set for play.",
    links: [
      ["Rasch model", "https://en.wikipedia.org/wiki/Rasch_model"],
      ["Chief strategy officer", "https://en.wikipedia.org/wiki/Chief_strategy_officer"],
    ],
    live: (s) => {
      const { strategist: p, review: v } = advisor(s);
      return p ? `CSO, skill ${Math.round(p.skill)}` : v ? `last review ${s.day - v.day} days ago` : "nobody";
    },
  },
  {
    id: "industry",
    grp: "Products",
    get name() {
      return tr("Industry demand");
    },
    get drives() {
      return tr(
        "Web demand follows the dot-com cycle in 1999–2002. The 2008–09 crisis affects all products. Cloud hosting, mobile clients and FastAPI use the strongest matching business app, mobile or AI hype pulse. Only live products influence funding.",
      );
    },
    f: "x(t) = cycle × max(1 + A/100 · exp(−(t − peak)²/(2σ²)))\nΔN = x(t) × Bass · Δt",
    p: [],
    ref: "Bass, Krishnan & Jain (1994), Marketing Science 13(3), 203–223. M29, M52, M70.",
    live: (s) => s.products.map((p) => eraReadout(s, p.stack)).join(" · "),
  },
  {
    id: "hype",
    grp: "Products",
    name: "Hype cycle",
    drives: "Market size and diffusion speed per category, by real year",
    f: "H(t) = A·e^(−(t − t_peak)²/2s²) + B·σ(k(t − t₀));  h = 0.5 + H/100",
    p: [],
    ref: "Fenn, J. (1995). The hype cycle (Gartner). Verhulst, P.-F. (1838).",
    live: (s) =>
      openings(s)
        .markets.slice(0, 5)
        .map((o) => `${CATS[o.cat].l} ×${f2(o.size / CATS[o.cat].M)}`)
        .join(" · "),
  },

  {
    id: "offers",
    grp: "Clients",
    name: "Offer arrivals",
    drives: "How often clients post work",
    f: "gigs: λ = min(0.9, 0.3 + rep/100) × 3 if prospecting × business-development response\nprojects: λ = 0.015 + R(sales on new business) + rep/4000 (company with 3+ people)",
    p: [["weekends", "×0.1"]],
    ref: "Poisson process (Knuth's sampler above).",
    live: (s) => {
      const { gigs, projects } = clientWork(s).arrivals;
      return `gigs λ = ${f2(gigs)}/day · projects λ = ${projects.toFixed(3)}/day`;
    },
  },
  {
    id: "pa",
    grp: "Clients",
    name: "Returning clients (preferential attachment)",
    drives: "Happy clients come back more often",
    f: "w = (1 + ln(1 + gigs)) × (sat/100)² × recency factors",
    p: [],
    ref: "Dorogovtsev, Mendes & Samukhin (2000). Structure of growing networks with preferential linking. PRL 85.",
  },
  {
    id: "neg",
    grp: "Clients",
    name: "Negotiation with a hidden reservation price",
    drives: "Asking for more money, time or better terms",
    f: "client max = pay × e^(N(premium, 0.06));  ask ≤ max → yes\nelse walk away with P = σ(12·(ask/max − 1 − 0.15)), otherwise counter at max",
    p: [],
    ref: "Raiffa, H. (1982). The Art and Science of Negotiation. Harvard University Press.",
  },
  {
    id: "late",
    grp: "Clients",
    name: "Late payments",
    drives: "When invoices actually get paid",
    f: "on time with P = reliability; else delay ~ 3 + Exponential(mean 20 days)",
    p: [],
    ref: "Exponential waiting times: Feller, W. (1968). An Introduction to Probability Theory, Vol. 1.",
  },
  {
    id: "job",
    grp: "Clients",
    name: "Full-time job offers (discrete-time hazard)",
    drives: "Rarely, a happy client asks you to join them",
    f: "per delivered contract, solo only, sat ≥ 70, 2+ jobs together:\nP = 0.035 × (2.5 if large organisation) × (sat/100)² × min(1, jobs/4)",
    p: [["salary", "day rate × 21 × 0.7 (0.85 large)"]],
    ref: "Allison, P. D. (1982). Discrete-time methods for the analysis of event histories. Sociological Methodology 13.",
  },

  {
    id: "altman",
    grp: "Money",
    name: "Altman Z''-score",
    drives: "Your credit score: loan approval and interest rate",
    f: "Z'' = 6.56·WC/TA + 3.26·RE/TA + 6.72·EBIT/TA + 1.05·Equity/Debt\nsafe > 2.6, distress < 1.1",
    p: [["rate", "base rate + spread + 1.2 × max(0, 2.6 − Z'')"]],
    ref: "Altman, E. I. (1968). J. Finance 23(4); Z'' version for private non-manufacturing firms (1983, 2000).",
    live: (s) => {
      const c = lending(s).credit;
      return `Z'' = ${c.z.toFixed(2)} (${c.zone})`;
    },
  },
  {
    id: "annuity",
    grp: "Money",
    name: "Annuity loan payments",
    drives: "Monthly loan payments",
    f: "payment = P·r / (1 − (1 + r)^−n)",
    p: [["r", "APR/12"]],
    ref: "Standard amortisation formula; see Brealey, Myers & Allen, Principles of Corporate Finance.",
  },
  {
    id: "irr",
    grp: "Money",
    name: "Effective APR (IRR by bisection)",
    drives: "The real cost of a loan including fees",
    f: "find i: P(1 − fee) = Σ payment_k/(1 + i)^k;  APR_eff = (1 + i)¹² − 1",
    p: [],
    ref: "Bisection method; EU Consumer Credit Directive 2008/48/EC (APRC).",
  },
  {
    id: "dscr",
    grp: "Money",
    name: "Debt service coverage",
    drives: "How much a bank will lend",
    f: "max payment = operating income / 1.25 − current payments;  max loan = PV of that annuity",
    p: [],
    ref: "Standard bank underwriting ratio (DSCR ≥ 1.25).",
    live: (s) => {
      return `operating income ${fmt$(lending(s).credit.income)}/mo`;
    },
  },
];

/** Further reading for each model. */
const LINKS: Record<string, [string, string][]> = {
  ranking: [
    ["Zipf's law", "https://en.wikipedia.org/wiki/Zipf%27s_law"],
    ["Gibrat's law", "https://en.wikipedia.org/wiki/Gibrat%27s_law"],
    ["Axtell 2001 (Science)", "https://www.science.org/doi/10.1126/science.1062081"],
    ["96/280/EC", "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:31996H0280"],
    ["EU SME definition", "https://single-market-economy.ec.europa.eu/smes/sme-fundamentals/sme-definition_en"],
    [
      "OECD high-growth enterprises",
      "https://www.oecd.org/en/publications/understanding-firm-growth_fc60b04c-en/full-report/component-4.html",
    ],
    ["Damodaran datasets", "https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datacurrent.html"],
  ],
  budget: [
    ["Variance analysis", "https://en.wikipedia.org/wiki/Variance_(accounting)"],
    ["Forecasting methods (Hyndman & Athanasopoulos)", "https://otexts.com/fpp3/simple-methods.html"],
    ["Incremental budgeting", "https://en.wikipedia.org/wiki/Incremental_budgeting"],
  ],
  hr: [
    ["Schmidt & Hunter (1998)", "https://doi.org/10.1037/0033-2909.124.2.262"],
    [
      "Bauer (2010), Onboarding (SHRM)",
      "https://www.shrm.org/content/dam/en/shrm/topics-tools/topics/talent-acquisition/Onboarding-New-Employees.pdf",
    ],
  ],
  propdesk: [
    ["Campbell, Giglio & Pathak (2011)", "https://doi.org/10.1257/aer.101.5.2108"],
    ["Crosby, Lavers & Murdoch (1998)", "https://doi.org/10.1080/095999198368365"],
  ],
  prng: [
    ["Xorshift (xoshiro)", "https://en.wikipedia.org/wiki/Xorshift"],
    ["Original paper (Blackman & Vigna)", "https://prng.di.unimi.it/"],
  ],
  bm: [["Box–Muller transform", "https://en.wikipedia.org/wiki/Box%E2%80%93Muller_transform"]],
  poisson: [["Poisson distribution: generating values", "https://en.wikipedia.org/wiki/Poisson_distribution#Random_variate_generation"]],
  loop: [["Fix your timestep (Glenn Fiedler)", "https://gafferongames.com/post/fix_your_timestep/"]],
  alloc: [["Time allocation (Becker 1965)", "https://en.wikipedia.org/wiki/Household_production_function"]],
  hung: [["Hungarian algorithm", "https://en.wikipedia.org/wiki/Hungarian_algorithm"]],
  brooks: [
    ["Brooks's law", "https://en.wikipedia.org/wiki/Brooks%27s_law"],
    ["Ringelmann effect", "https://en.wikipedia.org/wiki/Ringelmann_effect"],
  ],
  rate: [["Labour productivity", "https://en.wikipedia.org/wiki/Labour_productivity"]],
  fatigue: [
    ["Banister impulse-response model", "https://en.wikipedia.org/wiki/Training_effect"],
    ["Overwork and productivity", "https://en.wikipedia.org/wiki/Overwork"],
  ],
  learn: [
    ["Learning curve", "https://en.wikipedia.org/wiki/Learning_curve"],
    ["Experience curve effects", "https://en.wikipedia.org/wiki/Experience_curve_effects"],
  ],
  morale: [["Exponential smoothing (EWMA)", "https://en.wikipedia.org/wiki/Exponential_smoothing"]],
  inbound: [["Poisson point process", "https://en.wikipedia.org/wiki/Poisson_point_process"]],
  potential: [["Classical test theory", "https://en.wikipedia.org/wiki/Classical_test_theory"]],
  leadership: [
    ["Learning curve", "https://en.wikipedia.org/wiki/Learning_curve"],
    ["Team leader", "https://en.wikipedia.org/wiki/Team_leader"],
  ],
  staffing: [
    ["Erlang (unit) and staffing", "https://en.wikipedia.org/wiki/Erlang_(unit)"],
    ["Square-root staffing rule", "https://en.wikipedia.org/wiki/Erlang_(unit)#Erlang_C_formula"],
  ],
  span: [["Span of control", "https://en.wikipedia.org/wiki/Span_of_control"]],
  promo: [
    ["Standard score (z-score)", "https://en.wikipedia.org/wiki/Standard_score"],
    ["Normal distribution: CDF", "https://en.wikipedia.org/wiki/Normal_distribution#Cumulative_distribution_function"],
  ],
  quit: [
    ["Survival analysis: discrete time", "https://en.wikipedia.org/wiki/Survival_analysis"],
    ["Employee turnover", "https://en.wikipedia.org/wiki/Turnover_(employment)"],
  ],
  offer: [
    ["Logistic regression / logit", "https://en.wikipedia.org/wiki/Logistic_regression"],
    ["Discrete choice (McFadden)", "https://en.wikipedia.org/wiki/Discrete_choice"],
    ["Reservation price", "https://en.wikipedia.org/wiki/Reservation_price"],
  ],
  vacation: [
    ["Non-homogeneous Poisson process", "https://en.wikipedia.org/wiki/Poisson_point_process#Inhomogeneous_Poisson_point_process"],
    ["Annual leave in Spain", "https://en.wikipedia.org/wiki/List_of_minimum_annual_leave_by_country"],
  ],
  roleTools: [
    ["O*NET 30.2 Technology Skills", "https://www.onetcenter.org/dictionary/30.2/excel/technology_skills.html"],
    ["CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"],
    ["Dreyfus (2004)", "https://doi.org/10.1177/0270467604264992"],
  ],
  resale: [["IAS 16", "https://www.ifrs.org/issued-standards/list-of-standards/ias-16-property-plant-and-equipment/"]],
  gear: [
    ["Moore's law", "https://en.wikipedia.org/wiki/Moore%27s_law"],
    ["Response time and productivity (Doherty threshold)", "https://lawsofux.com/doherty-threshold/"],
  ],
  screens: [
    ["Multi-monitor productivity", "https://en.wikipedia.org/wiki/Multi-monitor"],
    ["Office ergonomics", "https://en.wikipedia.org/wiki/Human_factors_and_ergonomics"],
    ["Thermal comfort", "https://en.wikipedia.org/wiki/Thermal_comfort"],
  ],
  pay: [
    ["Scarcity mindset (Mullainathan & Shafir)", "https://en.wikipedia.org/wiki/Scarcity_(social_psychology)"],
    ["Human capital", "https://en.wikipedia.org/wiki/Human_capital"],
  ],
  career: [
    ["Compa-ratio", "https://en.wikipedia.org/wiki/Compa-ratio"],
    ["Logistic function", "https://en.wikipedia.org/wiki/Logistic_function"],
    ["Survival analysis", "https://en.wikipedia.org/wiki/Survival_analysis"],
  ],
  macro: [
    ["Okun's law", "https://en.wikipedia.org/wiki/Okun%27s_law"],
    ["Economy of Spain", "https://en.wikipedia.org/wiki/Economy_of_Spain"],
    ["Dot-com bubble", "https://en.wikipedia.org/wiki/Dot-com_bubble"],
    ["2008 financial crisis", "https://en.wikipedia.org/wiki/2008_financial_crisis"],
  ],
  price: [
    ["Price elasticity of demand", "https://en.wikipedia.org/wiki/Price_elasticity_of_demand"],
    ["Freemium", "https://en.wikipedia.org/wiki/Freemium"],
  ],
  extension: [
    ["Logistic regression", "https://en.wikipedia.org/wiki/Logistic_regression"],
    ["Negotiation", "https://en.wikipedia.org/wiki/Negotiation"],
  ],
  wages: [
    ["Ornstein–Uhlenbeck process", "https://en.wikipedia.org/wiki/Ornstein%E2%80%93Uhlenbeck_process"],
    ["Wage curve", "https://en.wikipedia.org/wiki/Wage_curve"],
  ],
  payrange: [
    ["Compa-ratio", "https://en.wikipedia.org/wiki/Compa-ratio"],
    ["Merit pay", "https://en.wikipedia.org/wiki/Merit_pay"],
  ],
  duties: [
    ["Team Topologies", "https://teamtopologies.com/key-concepts"],
    ["Conway's law", "https://en.wikipedia.org/wiki/Conway%27s_law"],
  ],
  holidays: [["Annual leave by country", "https://en.wikipedia.org/wiki/List_of_minimum_annual_leave_by_country"]],
  payreview: [
    ["Equity theory", "https://en.wikipedia.org/wiki/Equity_theory"],
    ["Merit pay", "https://en.wikipedia.org/wiki/Merit_pay"],
  ],
  pubhol: [["Computus", "https://en.wikipedia.org/wiki/Date_of_Easter#Anonymous_Gregorian_algorithm"]],
  poach: [["On-the-job search", "https://en.wikipedia.org/wiki/Burdett%E2%80%93Mortensen_model"]],
  reloc: [["Sjaastad 1962", "https://www.jstor.org/stable/1829105"]],
  severance: [
    ["OECD EPL", "https://www.oecd.org/employment/emp/oecdindicatorsofemploymentprotection.htm"],
    ["ILO EPLex", "https://eplex.ilo.org/"],
  ],
  staffcuts: [
    ["Trevor & Nyberg 2008", "https://doi.org/10.5465/amj.2008.31767250"],
    ["Datta et al. 2010", "https://doi.org/10.1177/0149206309346735"],
    ["van Dierendonck & Jacobs 2012", "https://doi.org/10.1111/j.1467-8551.2010.00724.x"],
    ["Directive 98/59/EC", "https://www.legislation.gov.uk/eudr/1998/59"],
    ["Estatuto de los Trabajadores", "https://www.boe.es/buscar/act.php?id=BOE-A-2015-11430"],
    ["Ley 35/2010", "https://www.boe.es/buscar/act.php?id=BOE-A-2010-14357"],
    ["TULRCA 1992 s.188", "https://www.legislation.gov.uk/ukpga/1992/52/section/188"],
    ["SI 2013/763", "https://www.legislation.gov.uk/uksi/2013/763/contents/made"],
    ["WARN Act", "https://www.law.cornell.edu/uscode/text/29/2101"],
    ["China Labor Law 1994", "https://english.mofcom.gov.cn/Policies/GeneralPolicies/art/2007/art_50931311cbf44ca1af6fd192aec75726.html"],
    ["China Labor Contract Law", "https://english.court.gov.cn/2015-08/17/c_761484_6.htm"],
    ["India Industrial Disputes Act", "https://labour.gov.in/static/uploads/2025/06/cb8f0f7945404bf95ecb48a22fa339e0.pdf"],
    ["India Industrial Relations Code", "https://labour.gov.in/static/uploads/2025/06/6ff01e55e0436173baa05bd2f36155fd.pdf"],
    ["Korea Labor Standards Act", "https://elaw.klri.re.kr/eng_mobile/viewer.do?hseq=59932&key=6&type=sogan"],
    ["Russia Labour Code", "https://www.ilo.org/dyn/natlex/docs/WEBTEXT/60535/65252/E01RUS01.htm"],
    ["Russia Resolution No. 99", "https://base.garant.ru/100271/"],
  ],
  repceil: [["Partial adjustment", "https://en.wikipedia.org/wiki/Partial_adjustment_model"]],
  homes: [["Hedonic pricing", "https://en.wikipedia.org/wiki/Hedonic_regression"]],
  sunset: [["Valuation using multiples", "https://en.wikipedia.org/wiki/Valuation_using_multiples"]],
  versions: [["Lehman's laws of software evolution", "https://en.wikipedia.org/wiki/Lehman%27s_laws_of_software_evolution"]],
  workmode: [["Bloom et al. 2024, Nature", "https://www.nature.com/articles/s41586-024-07500-2"]],
  mentoring: [
    ["Mentorship", "https://en.wikipedia.org/wiki/Mentorship"],
    ["Deliberate practice", "https://en.wikipedia.org/wiki/Practice_(learning_method)#Deliberate_practice"],
  ],
  workload: [
    ["Earliest deadline first scheduling", "https://en.wikipedia.org/wiki/Earliest_deadline_first_scheduling"],
    ["Proportional share scheduling", "https://en.wikipedia.org/wiki/Lottery_scheduling"],
  ],
  countries: [
    ["Corporate tax", "https://en.wikipedia.org/wiki/Corporate_tax"],
    ["Taxation in Estonia", "https://en.wikipedia.org/wiki/Taxation_in_Estonia"],
    ["E-residency of Estonia", "https://en.wikipedia.org/wiki/E-residency_of_Estonia"],
    ["Diia City", "https://en.wikipedia.org/wiki/Diia_City"],
  ],
  funding: [
    ["Venture capital", "https://en.wikipedia.org/wiki/Venture_capital"],
    ["Pre-money valuation", "https://en.wikipedia.org/wiki/Pre-money_valuation"],
    ["Stock dilution", "https://en.wikipedia.org/wiki/Stock_dilution"],
    ["Dot-com bubble", "https://en.wikipedia.org/wiki/Dot-com_bubble"],
  ],
  rpe: [
    ["Revenue per employee", "https://en.wikipedia.org/wiki/Revenue_per_employee"],
    ["Largest remainder method", "https://en.wikipedia.org/wiki/Largest_remainder_method"],
  ],
  care: [
    ["Employee turnover", "https://en.wikipedia.org/wiki/Turnover_(employment)"],
    ["Employee retention", "https://en.wikipedia.org/wiki/Employee_retention"],
  ],
  fundadvice: [
    ["Venture capital financing", "https://en.wikipedia.org/wiki/Venture_capital_financing"],
    ["Annual recurring revenue", "https://en.wikipedia.org/wiki/Annual_recurring_revenue"],
  ],
  orgs: [["Longest-processing-time-first scheduling", "https://en.wikipedia.org/wiki/Longest-processing-time-first_scheduling"]],
  side: [["Transfer of learning", "https://en.wikipedia.org/wiki/Transfer_of_learning"]],
  leadlearn: [
    ["Practice (learning method)", "https://en.wikipedia.org/wiki/Practice_(learning_method)"],
    ["Experiential learning", "https://en.wikipedia.org/wiki/Experiential_learning"],
  ],
  topologies: [
    ["Team Topologies", "https://teamtopologies.com/key-concepts"],
    ["Cognitive load", "https://en.wikipedia.org/wiki/Cognitive_load"],
  ],
  switching: [
    ["Context switch (human)", "https://en.wikipedia.org/wiki/Human_multitasking"],
    ["Gerald Weinberg", "https://en.wikipedia.org/wiki/Gerald_Weinberg"],
    ["Hungarian algorithm", "https://en.wikipedia.org/wiki/Hungarian_algorithm"],
  ],
  migration: [
    ["Strangler fig pattern", "https://en.wikipedia.org/wiki/Strangler_fig_pattern"],
    ["Rewrite (programming)", "https://en.wikipedia.org/wiki/Rewrite_(programming)"],
    ["Technical debt", "https://en.wikipedia.org/wiki/Technical_debt"],
  ],
  collections: [
    ["Dunning (process)", "https://en.wikipedia.org/wiki/Dunning_(process)"],
    ["Debt collection agency", "https://en.wikipedia.org/wiki/Debt_collection_agency"],
    ["Retention of title clause", "https://en.wikipedia.org/wiki/Retention_of_title_clause"],
    ["Late Payment Directive", "https://en.wikipedia.org/wiki/Late_Payment_Directive"],
  ],
  dunning: [
    ["Dunning (process)", "https://en.wikipedia.org/wiki/Dunning_(process)"],
    ["Accounts receivable", "https://en.wikipedia.org/wiki/Accounts_receivable"],
  ],
  property: [
    ["Buy to let", "https://en.wikipedia.org/wiki/Buy_to_let"],
    ["Rental yield", "https://en.wikipedia.org/wiki/Rental_yield"],
    ["Spanish property bubble", "https://en.wikipedia.org/wiki/Spanish_property_bubble"],
  ],
  jobholidays: [
    ["Annual leave", "https://en.wikipedia.org/wiki/Annual_leave"],
    ["Vacation", "https://en.wikipedia.org/wiki/Vacation"],
  ],
  mycareer: [
    ["Employee referral", "https://en.wikipedia.org/wiki/Employee_referral"],
    ["Internship", "https://en.wikipedia.org/wiki/Internship"],
    ["Learning curve", "https://en.wikipedia.org/wiki/Learning_curve"],
  ],
  salaries: [
    ["Salary (Wikipedia)", "https://en.wikipedia.org/wiki/Salary"],
    ["Payroll tax", "https://en.wikipedia.org/wiki/Payroll_tax"],
  ],
  techskill: [
    ["Power law of practice", "https://en.wikipedia.org/wiki/Power_law_of_practice"],
    ["Transfer of learning", "https://en.wikipedia.org/wiki/Transfer_of_learning"],
  ],
  offices: [
    ["Commercial property", "https://en.wikipedia.org/wiki/Commercial_property"],
    ["Sublease", "https://en.wikipedia.org/wiki/Sublease"],
  ],
  life: [
    ["Annuity (finance)", "https://en.wikipedia.org/wiki/Annuity"],
    ["Mortgage loan", "https://en.wikipedia.org/wiki/Mortgage_loan"],
    ["Spanish property bubble", "https://en.wikipedia.org/wiki/Spanish_property_bubble"],
    ["Depreciation", "https://en.wikipedia.org/wiki/Depreciation"],
  ],
  tax: [
    ["Self-employment", "https://en.wikipedia.org/wiki/Self-employment"],
    ["Informal economy", "https://en.wikipedia.org/wiki/Informal_economy"],
    ["Minimum wage (Spain, SMI)", "https://es.wikipedia.org/wiki/Salario_m%C3%ADnimo_interprofesional"],
  ],
  deadlines: [
    ["Liquidated damages", "https://en.wikipedia.org/wiki/Liquidated_damages"],
    ["Earned value management", "https://en.wikipedia.org/wiki/Earned_value_management"],
  ],
  meeting: [
    ["Psychological contract", "https://en.wikipedia.org/wiki/Psychological_contract"],
    ["Peak–end rule", "https://en.wikipedia.org/wiki/Peak%E2%80%93end_rule"],
  ],
  showtime: [
    ["Peak–end rule", "https://en.wikipedia.org/wiki/Peak%E2%80%93end_rule"],
    ["Expectation confirmation", "https://en.wikipedia.org/wiki/Expectation_confirmation_theory"],
  ],
  press: [
    ["Word-of-mouth marketing", "https://en.wikipedia.org/wiki/Word-of-mouth_marketing"],
    ["Online review effects", "https://en.wikipedia.org/wiki/Online_review"],
  ],
  holt: [["Holt's linear trend", "https://en.wikipedia.org/wiki/Exponential_smoothing#Double_exponential_smoothing_(Holt_linear)"]],
  ltv: [
    ["Customer lifetime value", "https://en.wikipedia.org/wiki/Customer_lifetime_value"],
    ["Customer acquisition cost", "https://en.wikipedia.org/wiki/Customer_acquisition_cost"],
  ],
  bass: [["Bass diffusion model", "https://en.wikipedia.org/wiki/Bass_diffusion_model"]],
  adbudg: [
    ["ADBUDG and advertising response", "https://en.wikipedia.org/wiki/Advertising_elasticity_of_demand"],
    ["Little's decision calculus (1970)", "https://pubsonline.informs.org/doi/10.1287/mnsc.16.8.B466"],
  ],
  deals: [
    ["Bridge Group: AE quotas (2026)", "https://www.bridgegroupinc.com/research/2026-ae-models-motions-metrics"],
    ["Vidale & Wolfe (1957)", "https://doi.org/10.1287/opre.5.3.370"],
    ["Sales funnel", "https://en.wikipedia.org/wiki/Purchase_funnel"],
  ],
  support: [
    ["Erlang (queues)", "https://en.wikipedia.org/wiki/Erlang_(unit)"],
    ["Little's law", "https://en.wikipedia.org/wiki/Little%27s_law"],
    ["Queueing theory", "https://en.wikipedia.org/wiki/Queueing_theory"],
  ],
  defects: [["Software reliability growth (Goel–Okumoto)", "https://en.wikipedia.org/wiki/Software_reliability_testing"]],
  kano: [["Kano model", "https://en.wikipedia.org/wiki/Kano_model"]],
  rating: [["Bayesian average", "https://en.wikipedia.org/wiki/Bayesian_average"]],
  outage: [["M/M/1 queue", "https://en.wikipedia.org/wiki/M/M/1_queue"]],
  industry: [
    ["Generalized Bass", "https://doi.org/10.1287/mksc.13.3.203"],
    ["Amazon EC2", "https://aws.amazon.com/blogs/aws/amazon_ec2_beta/"],
    ["iPhone", "https://www.apple.com/newsroom/2007/06/28iPhone-Premieres-This-Friday-Night-at-Apple-Retail-Stores/"],
    ["ChatGPT", "https://openai.com/index/chatgpt/"],
  ],
  hype: [
    ["Gartner hype cycle", "https://en.wikipedia.org/wiki/Gartner_hype_cycle"],
    ["Logistic function", "https://en.wikipedia.org/wiki/Logistic_function"],
  ],
  offers: [["Poisson point process", "https://en.wikipedia.org/wiki/Poisson_point_process"]],
  pa: [["Preferential attachment", "https://en.wikipedia.org/wiki/Preferential_attachment"]],
  neg: [
    ["Reservation price", "https://en.wikipedia.org/wiki/Reservation_price"],
    ["BATNA (negotiation)", "https://en.wikipedia.org/wiki/Best_alternative_to_a_negotiated_agreement"],
  ],
  late: [
    ["Exponential distribution", "https://en.wikipedia.org/wiki/Exponential_distribution"],
    ["Days sales outstanding", "https://en.wikipedia.org/wiki/Days_sales_outstanding"],
  ],
  job: [["Survival analysis", "https://en.wikipedia.org/wiki/Survival_analysis"]],
  altman: [["Altman Z-score", "https://en.wikipedia.org/wiki/Altman_Z-score"]],
  annuity: [
    ["Amortization calculator", "https://en.wikipedia.org/wiki/Amortization_calculator"],
    ["Annuity", "https://en.wikipedia.org/wiki/Annuity"],
  ],
  irr: [
    ["Internal rate of return", "https://en.wikipedia.org/wiki/Internal_rate_of_return"],
    ["Bisection method", "https://en.wikipedia.org/wiki/Bisection_method"],
  ],
  dscr: [["Debt service coverage ratio", "https://en.wikipedia.org/wiki/Debt_service_coverage_ratio"]],
};
for (const d of DOCS) d.links = LINKS[d.id];

/** The topic names (kept English: the address uses them; shown with tr(grp)), listed so the language files get them. */
export const docGroupLabels = () => [
  tr("Foundations"),
  tr("Work"),
  tr("Company"),
  tr("People"),
  tr("Leadership"),
  tr("Money"),
  tr("Life"),
  tr("Products"),
  tr("Office & gear"),
  tr("Clients"),
  tr("Property"),
];
