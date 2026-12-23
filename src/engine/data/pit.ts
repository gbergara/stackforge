// [#23] Personal income tax and employee social security by country, for a single person with no children, as an
// employee. Amounts in euros at 2024 law (non-euro countries converted at the 2024 ECB average: GBP 1.17, USD 0.924,
// PLN 0.232, UAH 0.0229); other years scale with the country's pay level (see Engine → Personal income tax).
// Rate changes carry their real dates. Sources: PwC Worldwide Tax Summaries; OECD Taxing Wages 2024; national law:
// Spain LIRPF 35/2006; Portugal CIRS art. 68; France CGI art. 197; Germany EStG §32a; Italy TUIR arts. 11 and 13;
// UK HMRC rates and allowances; Ireland Revenue tax rates, USC and PRSI; Netherlands Belastingdienst box 1; Poland
// ustawa o PIT and the Polski Ład reform (2022); Estonia Income Tax Act; US IRS Rev. Proc. 2023-34 and SSA wage base;
// Ukraine Tax Code art. 167 and the military levy (Law 1622-VII, 2014; Law 4015-IX, Dec 2024).

/** [upper bound €/yr (Infinity = no limit), rate] applied to the taxable base, in order */
export type Brackets = [number, number][];
/** employee social security: rate between two income bounds (€/yr) */
export interface SsBand {
  from: number;
  to: number;
  rate: number;
}
export interface Pit {
  /** first year this schedule applies (to the next one's year) */ from: number;
  ss: SsBand[];
  /** SS deductible from the taxable base */ ssDeduct: boolean;
  /** allowance taken off the base (personal + work expenses), €/yr */ allow: number;
  /** brackets, or a formula of the base (Germany) */ br?: Brackets;
  formula?: (base: number) => number;
  /** tax credit by gross income (Italy, Netherlands, Ireland), €/yr */ credit?: (gross: number) => number;
  /** extra levies on gross (Ireland USC, Ukraine military levy, Poland health), as brackets on gross */ levy?: Brackets;
  /** surcharge on the tax itself (Germany's solidarity surcharge) */ onTax?: number;
}
const S = (rate: number, to = Infinity, from = 0): SsBand => ({ from, to, rate });

// Germany, EStG §32a (2024) on the taxable income x
const deTax = (x: number) =>
  x <= 11604
    ? 0
    : x <= 17005
      ? (((922.98 * (x - 11604)) / 1e4 + 1400) * (x - 11604)) / 1e4
      : x <= 66760
        ? (((181.19 * (x - 17005)) / 1e4 + 2397) * (x - 17005)) / 1e4 + 1025.38
        : x <= 277825
          ? 0.42 * x - 10602.13
          : 0.45 * x - 18936.88;
// Italy, TUIR art. 13: employee credit (2024)
const itCredit = (g: number) =>
  g <= 15000 ? 1955 : g <= 28000 ? 1910 + (1190 * (28000 - g)) / 13000 : g <= 50000 ? (1910 * (50000 - g)) / 22000 : 0;
// Netherlands: general credit + labour credit (2024, simplified to their phase-outs)
const nlCredit = (g: number) =>
  Math.max(0, 3362 - Math.max(0, g - 24812) * 0.0663) + (g <= 39958 ? Math.min(5532, g * 0.14) : Math.max(0, 5532 - (g - 39958) * 0.0651));
// Estonia: basic exemption €7,848, phased out between €14,400 and €25,200 (2018–2024), as a credit at 20%
const eeCredit = (rate: number) => (g: number) => rate * (g <= 14400 ? 7848 : g >= 25200 ? 0 : (7848 * (25200 - g)) / 10800);

export const PIT: Record<string, Pit[]> = {
  ES: [
    {
      from: 1996,
      ss: [S(0.0635, 56646)],
      ssDeduct: true,
      allow: 6000,
      br: [
        [12450, 0.19],
        [20200, 0.24],
        [35200, 0.3],
        [60000, 0.37],
        [300000, 0.45],
        [Infinity, 0.47],
      ],
    },
  ],
  PT: [
    {
      from: 1996,
      ss: [S(0.11)],
      ssDeduct: false,
      allow: 4104,
      br: [
        [7703, 0.1325],
        [11623, 0.18],
        [16472, 0.23],
        [21321, 0.26],
        [27146, 0.3275],
        [39791, 0.37],
        [51997, 0.435],
        [81199, 0.45],
        [Infinity, 0.48],
      ],
    },
  ],
  FR: [
    {
      from: 1996,
      ss: [S(0.22)],
      ssDeduct: true,
      allow: 0,
      br: [
        [11294, 0],
        [28797, 0.11],
        [82341, 0.3],
        [177106, 0.41],
        [Infinity, 0.45],
      ],
    },
  ],
  DE: [
    { from: 1995, ss: [S(0.2, 90600)], ssDeduct: true, allow: 1230, formula: deTax, onTax: 0.055 },
    { from: 2021, ss: [S(0.204, 90600)], ssDeduct: true, allow: 1230, formula: deTax }, // Soli abolished for ~90% of taxpayers
  ],
  IT: [
    {
      from: 1996,
      ss: [S(0.0919)],
      ssDeduct: true,
      allow: 0,
      br: [
        [28000, 0.23],
        [50000, 0.35],
        [Infinity, 0.43],
      ],
      credit: itCredit,
      levy: [[Infinity, 0.02]],
    },
  ],
  GB: [
    {
      from: 1996,
      ss: [S(0.1, 58800, 14700)],
      ssDeduct: false,
      allow: 14700,
      br: [
        [44100, 0.2],
        [Infinity, 0.4],
      ],
    },
    {
      from: 2003,
      ss: [S(0.11, 58800, 14700), S(0.01, Infinity, 58800)],
      ssDeduct: false,
      allow: 14700,
      br: [
        [44100, 0.2],
        [Infinity, 0.4],
      ],
    },
    {
      from: 2010,
      ss: [S(0.11, 58800, 14700), S(0.01, Infinity, 58800)],
      ssDeduct: false,
      allow: 14700,
      br: [
        [44100, 0.2],
        [131700, 0.4],
        [Infinity, 0.5],
      ],
    }, // 50% additional rate (45% from 2013)
    {
      from: 2011,
      ss: [S(0.12, 58800, 14700), S(0.02, Infinity, 58800)],
      ssDeduct: false,
      allow: 14700,
      br: [
        [44100, 0.2],
        [131700, 0.4],
        [Infinity, 0.5],
      ],
    },
    {
      from: 2013,
      ss: [S(0.12, 58800, 14700), S(0.02, Infinity, 58800)],
      ssDeduct: false,
      allow: 14700,
      br: [
        [44100, 0.2],
        [131700, 0.4],
        [Infinity, 0.45],
      ],
    },
    {
      from: 2024,
      ss: [S(0.08, 58800, 14700), S(0.02, Infinity, 58800)],
      ssDeduct: false,
      allow: 14700,
      br: [
        [44100, 0.2],
        [131700, 0.4],
        [Infinity, 0.45],
      ],
    }, // NI cut to 10% Jan 2024, 8% Apr 2024
  ],
  IE: [
    {
      from: 1996,
      ss: [S(0.04)],
      ssDeduct: false,
      allow: 0,
      br: [
        [42000, 0.2],
        [Infinity, 0.4],
      ],
      credit: () => 3750,
      levy: [
        [12012, 0.005],
        [25760, 0.02],
        [70044, 0.04],
        [Infinity, 0.08],
      ],
    },
  ],
  NL: [
    {
      from: 2001,
      ss: [],
      ssDeduct: false,
      allow: 0,
      br: [
        [75518, 0.3697],
        [Infinity, 0.495],
      ],
      credit: nlCredit,
    },
  ],
  PL: [
    {
      from: 1996,
      ss: [S(0.1371)],
      ssDeduct: true,
      allow: 0,
      br: [
        [19800, 0.18],
        [Infinity, 0.32],
      ],
      credit: () => 130,
      levy: [[Infinity, 0.0108]],
    }, // health 9%, 7.75 points of it off the tax
    {
      from: 2019,
      ss: [S(0.1371)],
      ssDeduct: true,
      allow: 0,
      br: [
        [19800, 0.17],
        [Infinity, 0.32],
      ],
      credit: () => 130,
      levy: [[Infinity, 0.0108]],
    },
    {
      from: 2022,
      ss: [S(0.1371)],
      ssDeduct: true,
      allow: 6980,
      br: [
        [27900, 0.12],
        [Infinity, 0.32],
      ],
      levy: [[Infinity, 0.0777]],
    }, // Polski Ład; 9% health on the base ≈ 7.77% of gross
  ],
  EE: [
    { from: 1994, ss: [S(0.036)], ssDeduct: true, allow: 0, br: [[Infinity, 0.26]], credit: eeCredit(0.26) },
    { from: 2005, ss: [S(0.036)], ssDeduct: true, allow: 0, br: [[Infinity, 0.24]], credit: eeCredit(0.24) },
    { from: 2006, ss: [S(0.036)], ssDeduct: true, allow: 0, br: [[Infinity, 0.23]], credit: eeCredit(0.23) },
    { from: 2007, ss: [S(0.036)], ssDeduct: true, allow: 0, br: [[Infinity, 0.22]], credit: eeCredit(0.22) },
    { from: 2008, ss: [S(0.036)], ssDeduct: true, allow: 0, br: [[Infinity, 0.21]], credit: eeCredit(0.21) },
    { from: 2015, ss: [S(0.036)], ssDeduct: true, allow: 0, br: [[Infinity, 0.2]], credit: eeCredit(0.2) },
    { from: 2025, ss: [S(0.036)], ssDeduct: true, allow: 0, br: [[Infinity, 0.22]], credit: eeCredit(0.22) },
  ],
  US: [
    {
      from: 1996,
      ss: [S(0.062, 155800), S(0.0145)],
      ssDeduct: false,
      allow: 13500,
      br: [
        [10700, 0.1],
        [43500, 0.15],
        [105300, 0.25],
        [219600, 0.28],
        [477500, 0.33],
        [479400, 0.35],
        [Infinity, 0.396],
      ],
    },
    {
      from: 2018,
      ss: [S(0.062, 155800), S(0.0145)],
      ssDeduct: false,
      allow: 13500,
      br: [
        [10700, 0.1],
        [43570, 0.12],
        [92890, 0.22],
        [177360, 0.24],
        [225200, 0.32],
        [563040, 0.35],
        [Infinity, 0.37],
      ],
    }, // Tax Cuts and Jobs Act
  ],
  UA: [
    { from: 1996, ss: [S(0.01)], ssDeduct: true, allow: 0, br: [[Infinity, 0.2]] }, // progressive 10–40% on tiny brackets until 2003: ≈ 20% on a developer's pay
    { from: 2004, ss: [S(0.035)], ssDeduct: true, allow: 0, br: [[Infinity, 0.13]] },
    { from: 2007, ss: [S(0.036)], ssDeduct: true, allow: 0, br: [[Infinity, 0.15]] },
    { from: 2014, ss: [S(0.036)], ssDeduct: true, allow: 0, br: [[Infinity, 0.15]], levy: [[Infinity, 0.015]] }, // military levy from 3 Aug 2014
    { from: 2016, ss: [], ssDeduct: false, allow: 0, br: [[Infinity, 0.18]], levy: [[Infinity, 0.015]] }, // flat 18%; social contribution moved to the employer
    { from: 2025, ss: [], ssDeduct: false, allow: 0, br: [[Infinity, 0.18]], levy: [[Infinity, 0.05]] }, // military levy 5% from 1 Dec 2024
  ],
};
/** The year amounts above are set in. */
export const PIT_YEAR = 2024;
