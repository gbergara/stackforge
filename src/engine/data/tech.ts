// Technology catalogue. Historical consistency is a hard rule: nothing exists before its real year.

export type StackGroup = "backend" | "frontend" | "client" | "db" | "host";
export interface StackOption {
  v: string;
  l: string;
  short: string;
  yr: number;
  /** 1–10: dev speed, performance, reliability, hiring pool, hosting cost weight */
  sp: number;
  pf: number;
  rl: number;
  pool: number;
  cost: number;
  lang: string | null;
  note: string;
  skill: string;
}
const O = (
  v: string,
  l: string,
  short: string,
  yr: number,
  sp: number,
  pf: number,
  rl: number,
  pool: number,
  cost: number,
  lang: string | null,
  note: string,
  skill: string,
): StackOption => ({ v, l, short, yr, sp, pf, rl, pool, cost, lang, note, skill });

export const STACKS: Record<StackGroup, StackOption[]> = {
  backend: [
    O(
      "php",
      "PHP (plain)",
      "PHP",
      1995,
      8,
      4,
      3,
      10,
      1,
      "PHP",
      "Runs on any cheap host. Without a framework, the code turns to spaghetti.",
      "PHP",
    ),
    O("laravel", "PHP · Laravel", "Laravel", 2011, 9, 5, 6, 9, 2, "PHP", "Huge hiring pool and cheap hosting.", "Laravel"),
    O("perl", "Perl CGI", "Perl", 1995, 6, 4, 4, 6, 1, "Perl", "The duct tape of the early web. Write-only code.", "Perl"),
    O("asp", "Classic ASP", "ASP", 1997, 7, 4, 4, 7, 3, "VBScript", "Microsoft's web pages. Ties you to Windows servers.", "ASP"),
    O("django", "Python · Django", "Django", 2005, 8, 5, 7, 8, 3, "Python", "Batteries included: admin panel, auth and ORM.", "Django"),
    O(
      "fastapi",
      "Python · FastAPI",
      "FastAPI",
      2018,
      8,
      6,
      7,
      8,
      3,
      "Python",
      "Modern async Python. The natural home for AI work.",
      "FastAPI",
    ),
    O("rails", "Ruby on Rails", "Rails", 2004, 10, 4, 6, 6, 4, "Ruby", "The fastest way to an MVP. Scaling it takes effort.", "Rails"),
    O(
      "express",
      "Node.js · Express",
      "Express",
      2010,
      8,
      6,
      5,
      9,
      3,
      "JavaScript",
      "Same language as the frontend. Flexible, with footguns.",
      "Node.js",
    ),
    O("go", "Go", "Go", 2009, 6, 9, 8, 5, 1, "Go", "Simple, fast and cheap to run.", "Go"),
    O("j2ee", "Java · J2EE", "J2EE", 1999, 4, 8, 8, 8, 5, "Java", "Enterprise buyers trust it. Mountains of XML.", "J2EE"),
    O("spring", "Java · Spring", "Spring", 2004, 5, 8, 8, 8, 5, "Java", "Rock solid once running.", "Spring"),
    O("dotnet", "C# · .NET", "ASP.NET", 2002, 6, 8, 8, 7, 4, "C#", "Strong tooling. Popular in corporate IT.", "ASP.NET"),
    O("phoenix", "Elixir · Phoenix", "Phoenix", 2014, 7, 9, 9, 2, 2, "Elixir", "Millions of live connections on one box.", "Phoenix"),
    O("rust", "Rust · Axum", "Rust", 2021, 3, 10, 10, 3, 1, "Rust", "Fastest and safest. Slowest to write.", "Rust"),
    O(
      "none",
      "None (on-device only)",
      "None",
      0,
      9,
      9,
      8,
      9,
      0,
      null,
      "Runs entirely on the user's device: no server code and no backend hosting.",
      "",
    ),
  ],
  frontend: [
    O("none", "None (API or app only)", "", 0, 10, 10, 10, 10, 0, null, "No web UI to build or maintain.", ""),
    O("ssr", "Server-rendered HTML", "HTML", 1995, 8, 7, 8, 9, 0, null, "Pages built by the backend. Simple and fast.", "HTML/CSS"),
    O("flash", "Flash", "Flash", 1997, 6, 5, 4, 6, 0, "ActionScript", "Animated and flashy. Doomed, but nobody knows yet.", "Flash"),
    O("jquery", "jQuery", "jQuery", 2006, 7, 5, 4, 9, 0, "JavaScript", "Quick interactivity. A tangle in big apps.", "jQuery"),
    O("react", "React", "React", 2013, 7, 7, 6, 10, 0, "JavaScript", "The biggest ecosystem and hiring pool.", "React"),
    O("vue", "Vue", "Vue", 2014, 8, 7, 7, 7, 0, "JavaScript", "Gentle learning curve and good defaults.", "Vue"),
    O("next", "Next.js", "Next.js", 2016, 8, 8, 7, 8, 1, "JavaScript", "React with server rendering built in.", "Next.js"),
  ],
  client: [
    O("none", "Web only", "", 0, 10, 10, 10, 10, 0, null, "No installs. Works anywhere there is a browser.", ""),
    O("win32", "Windows desktop", "Win32", 1995, 4, 9, 7, 6, 0, "C++", "Native Windows software. Shipped on CD-ROM.", "Win32"),
    O("ios", "iOS (native)", "iOS", 2008, 4, 10, 8, 5, 0, "Objective-C", "The best iPhone experience.", "iOS"),
    O("android", "Android (native)", "Android", 2008, 4, 9, 8, 5, 0, "Java", "The largest global reach.", "Android"),
    O("rn", "React Native", "RN", 2015, 7, 6, 6, 7, 0, "JavaScript", "One codebase for iOS and Android.", "React Native"),
    O("flutter", "Flutter", "Flutter", 2018, 7, 7, 7, 5, 0, "Dart", "Pixel-perfect UI on every platform.", "Flutter"),
    O(
      "electron",
      "Electron desktop",
      "Electron",
      2013,
      8,
      4,
      6,
      8,
      0,
      "JavaScript",
      "Desktop apps with web tech. Heavy on memory.",
      "Electron",
    ),
    O("unity", "Unity · C#", "Unity", 2005, 7, 7, 6, 6, 0, "C#", "The go-to engine for indie games.", "Unity"),
  ],
  db: [
    O("mysql", "MySQL", "MySQL", 1995, 8, 7, 7, 9, 1, "SQL", "The classic web database.", "MySQL"),
    O("postgres", "PostgreSQL", "Postgres", 1996, 7, 8, 9, 8, 1, "SQL", "Correct, powerful, extensible.", "PostgreSQL"),
    O("oracle", "Oracle", "Oracle", 1995, 5, 9, 9, 6, 6, "SQL", "What banks use. Licence fees to match.", "Oracle"),
    O("sqlite", "SQLite", "SQLite", 2000, 10, 3, 7, 9, 0, null, "Zero setup, a single file.", "SQLite"),
    O("mongo", "MongoDB", "Mongo", 2009, 9, 6, 5, 7, 2, null, "No schema up front. Consistency is on you.", "MongoDB"),
    // [#391] last, so a new product still starts with a database
    O(
      "none",
      "None (local files)",
      "None",
      0,
      9,
      9,
      8,
      9,
      0,
      null,
      "Saves its data in files on the user's device. For products without a server.",
      "",
    ),
  ],
  host: [
    O(
      "closet",
      "Server in the office",
      "Office server",
      1995,
      6,
      2,
      3,
      9,
      1,
      null,
      "Cheap once there's a fast line to the office, until the cleaner unplugs it.",
      "Linux",
    ),
    O(
      "shared",
      "Shared web hosting",
      "Shared",
      1995,
      8,
      2,
      4,
      9,
      1,
      null,
      "A few euros a month on someone else's server. Slow and down when a neighbour gets busy.",
      "Linux",
    ),
    O(
      "dedicated",
      "Rented dedicated server",
      "Dedicated",
      1997,
      6,
      7,
      6,
      7,
      3,
      null,
      "A whole server in a data centre, looked after by the host.",
      "Linux",
    ),
    O("coloc", "Colocation rack", "Colo", 1998, 5, 6, 6, 6, 3, null, "Your hardware in a real data center.", "Linux"),
    O("vps", "Rented VPS", "VPS", 2004, 8, 5, 6, 8, 2, null, "Cheap virtual servers.", "Linux"),
    O(
      "paas",
      "App platform (PaaS)",
      "PaaS",
      2009,
      9,
      6,
      8,
      7,
      3,
      null,
      "Push your code and it runs. Dearer per user as you grow.",
      "Cloud VMs",
    ),
    O("cloud", "Cloud VMs", "Cloud", 2006, 8, 8, 8, 8, 5, null, "Scale up in minutes. The bill grows with you.", "Cloud VMs"),
    O("serverless", "Serverless functions", "Serverless", 2014, 9, 7, 8, 6, 3, null, "No servers; pay per request.", "Serverless"),
  ],
};

/** Year each skill/technology appeared, and its base language. */
export const TECH: Record<string, { y: number; lang?: string }> = {
  // First releases: Microsoft Word / Excel histories, Adobe Photoshop 25th anniversary, Git history.
  Word: { y: 1983 },
  Excel: { y: 1985 },
  Photoshop: { y: 1990 },
  Git: { y: 2005 },
  PHP: { y: 1995 },
  Python: { y: 1991 },
  Ruby: { y: 1995 },
  JavaScript: { y: 1995 },
  Java: { y: 1995 },
  "C#": { y: 2000 },
  "C++": { y: 1985 },
  Go: { y: 2009 },
  Perl: { y: 1987 },
  SQL: { y: 1974 },
  Linux: { y: 1991 },
  "HTML/CSS": { y: 1995 },
  "Objective-C": { y: 1984 },
  Dart: { y: 2011 },
  Elixir: { y: 2012 },
  Rust: { y: 2015 },
  VBScript: { y: 1996 },
  ActionScript: { y: 1998 },
};
for (const opts of Object.values(STACKS))
  for (const o of opts) if (o.skill && !TECH[o.skill]) TECH[o.skill] = { y: o.yr, lang: o.lang ?? undefined };

/** [#391] A product with a backend keeps its data in a database; one that runs on the user's device can use local files. */
export const needsDb = (stack: { backend?: string | null }) => (stack.backend ?? "none") !== "none";
/** The same stack, with a database back when a backend was chosen. */
export const withDb = <T extends { backend?: string | null; db?: string | null }>(stack: T): T =>
  needsDb(stack) && stack.db === "none" ? { ...stack, db: STACKS.db[0].v } : stack;
export const techInYear = (yr: number) => Object.keys(TECH).filter((t) => TECH[t].y <= yr);
