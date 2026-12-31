import { MATRIX_OWN, MATRIX_SPEC, MATRIX_TASKS, MIN_FIT, roleMatrix, type Cell, type MatrixRow } from "../../engine/roleMatrix";
import { tr, perLang, tx } from "../../i18n";
import { useState } from "react";
import { fmt$, year, type GameState, type RoleId } from "../../engine";
import { LV, ROLES, SKILLS, TOP_MGR, marketPay } from "../../engine/data/people";
import { leadShare, LEAD_MIN, mgrTitle, titleOf } from "../../engine/people";
import { channels } from "../../engine/models";
import { backOfficeLead } from "../../engine/leadership";
import { financeTier } from "../../engine/forecast";
import { rolePay } from "../../engine/jobMarket";
import { DUTIES } from "../../engine/work";
import { Av, Pill } from "../kit";

/** What each position does in the game: its work, what it moves, when you need one, and its career ladder. */
const INFO: Record<string, { does: string[]; drives: string; when: string; duty?: string }> = perLang(() => ({
  backend: {
    does: [
      tr("Builds features' server side, fixes bugs, pays down tech debt, runs migrations"),
      tr("Helps run the servers and answer tickets when nothing is left to build"),
    ],
    drives: tr("Feature speed, bugs, tech debt"),
    when: tr("Feature requests pile up, or bugs and debt slow you down"),
    duty: "build",
  },
  frontend: {
    does: [tr("Builds what users see and click; fixes front-end bugs"), tr("Takes some design tasks")],
    drives: tr("Feature speed on the interface, quality"),
    when: tr("Your product has a web interface and features wait on it"),
    duty: "build",
  },
  fullstack: {
    does: [tr("Both server and interface work: the most flexible engineer"), tr("Ideal first hires")],
    drives: tr("Feature speed end to end"),
    when: tr("Small teams that need one person to do it all"),
    duty: "build",
  },
  mobile: {
    does: [tr("Builds iOS, Android or cross-platform apps")],
    drives: tr("Mobile features (only from 2008 on)"),
    when: tr("Your product has a mobile client"),
    duty: "build",
  },
  ops: {
    does: [tr("Runs the servers and hosting; keeps uptime"), tr("Migrations and some backend work")],
    drives: tr("Uptime and outages; users and ratings suffer when it's down"),
    when: tr("A product passes a few thousand users, or outages appear"),
    duty: "ops",
  },
  qa: {
    does: [tr("Tests releases and catches bugs before users do; fixes some")],
    drives: tr("Fewer bugs shipped, better ratings"),
    when: tr("Open bugs pile up on a live product"),
    duty: "build",
  },
  designer: {
    does: [
      tr("UX/UI design: designs features and interfaces (layout, flows, visual quality) and takes the Design tasks of products"),
      tr("Helps marketing when there is no design work (idle time)"),
    ],
    drives: tr("Product quality and ratings; design tasks of features"),
    when: tr("Design work waits on a product, or its UX/UI holds ratings back"),
    duty: "build",
  },
  sales: {
    does: [
      tr("Closes deals: turns users into paying customers; sells sponsorships on ad products"),
      tr("Finds client work (business development)"),
    ],
    drives: tr("Conversion and revenue, especially for products sold to businesses"),
    when: tr("A business (B2B) product is live and nobody sells it"),
    duty: "growth",
  },
  marketer: {
    does: [tr("Brings new users: campaigns, content, press")],
    drives: tr("User growth and brand"),
    when: tr("Users only arrive by word of mouth"),
    duty: "growth",
  },
  support: {
    does: [tr("Answers customers' tickets: about 40 a day each")],
    drives: tr("Ticket backlog, churn and ratings, reputation"),
    when: tr("Tickets wait: the backlog grows faster than you answer it"),
    duty: "support",
  },
  accountant: {
    does: [
      tr("Chases late invoices"),
      tr("Forecast range and advice (Finance → Forecast)"),
      tr("Drafts the yearly budget and flags overspending"),
      tr("Property desk: finds offices below market, suggests rents, flags empty offices"),
      tr("As Finance Manager (a CFO): unit economics and the hiring plan in the budget"),
    ],
    drives: tr("Cash coming in sooner, fewer surprises, property income"),
    when: tr("About 6 people, a loan, or several unpaid invoices"),
    duty: "finance",
  },
  security: {
    does: [
      tr("Secures the products of their team: a breach costs less and is found sooner (IBM 2023: up to 40% cheaper, 108 days shorter)"),
      tr("Comes with the skill; developers and ops can do it too, more slowly until they learn"),
    ],
    drives: tr("What a data breach costs and how long it lasts"),
    when: tr("A product has 10,000 users or more: the breach risk starts there"),
    duty: "security",
  },
  sre: {
    does: [
      tr("Engineering for reliability on their products: fewer releases that break things, and on call like ops"),
      tr("Hired with a high reliability skill; the job exists from 2003 (Google)"),
    ],
    drives: tr("Change failure rate, outages and how long they last"),
    when: tr("Outages cost you users, or the error budget keeps running out"),
    duty: "sre",
  },
  dba: {
    does: [
      tr("Database work at the pace of their database skill, far faster than developers: moving a database, database outages"),
      tr("Takes ordinary backend tasks at 80% pace and learns coding by doing them; on call like ops"),
    ],
    drives: tr("How fast a database move goes, and how long a database overload keeps a product down"),
    when: tr("You are moving a database, or database overloads take your products down"),
    duty: "ops",
  },
  pm: {
    does: [
      tr("Owns discovery and the product roadmap: decides what is worth building and in what order"),
      tr("Tests the backlog before it's built: an A/B test on products with enough users, customer interviews otherwise"),
      tr("Finds the hits (about a third of ideas) and the features nobody would use (another third)"),
      tr("With a PM on the team, the backlog builds tested hits first and skips the duds"),
    ],
    drives: tr("What each feature adds to the rating"),
    when: tr("The backlog has more ideas than the team can build"),
    duty: "build",
  },
  lawyer: {
    does: [
      tr("Contractor agreements: halves the risk of a labour inspection (and talks fines down)"),
      tr("Subsidiaries: registers them faster and cheaper (−30% time, −40% fees)"),
      tr("With employment delegated: opens a subsidiary where EOR fees outweigh one"),
      tr("One counsel covers about 150 staff"),
    ],
    drives: tr("Legal risk, the cost of expanding abroad"),
    when: tr("contractors in strict countries, or expanding into several countries"),
    duty: "legal",
  },
  recruiter: {
    does: [
      tr("Sources candidates: more applicants per job post"),
      tr("Screens: meets two and sends you the stronger (✓ screened)"),
      tr("HR: onboarding, reviews and stay interviews cut quits"),
      tr("Probation reviews and exit interviews"),
    ],
    drives: tr("Hiring speed and quality, fewer resignations"),
    when: tr("15 or more staff, or 3 or more open roles"),
    duty: "people",
  },
  ceo: {
    does: [
      tr("Sets the strategy every quarter from your numbers (survive, fix quality, enter a market, grow, buy, scale)"),
      tr("Chairs the executive meeting and covers seats you lack (finance, growth, sales, people goals)"),
      tr("Can approve and run each quarter's plan for you"),
      tr("Better management lifts everyone's output (up to +6%)"),
    ],
    drives: tr("Strategy, focus and execution; you become Founder & Chair"),
    when: tr("Around 15 people, or when you'd rather build than manage"),
  },
  founder: {
    does: [tr("Does everything at first: builds, sells, answers customers"), tr("Later leads, and still codes if you let them")],
    drives: tr("Everything, until you hire"),
    when: tr("That's you"),
  },
}));

/** Leadership: what leads, managers and directors do here (the same numbers the engine uses). */
function Leadership({ s }: { s: GameState }) {
  const y = year(s),
    leads = s.people.filter((p) => leadShare(p) > 0 && !p.founder);
  const over = (n: number, lead: number) => Math.max(0.45, 1 - ((0.1 - 0.06 * (lead / 100)) * channels(n)) / n);
  const LADDER = [
    { lv: 3, t: "Team Lead", time: 30, min: LEAD_MIN[3], does: tr("Leads one team and still does 70% of their own job.") },
    {
      lv: 4,
      t: "Manager (Engineering Manager, Sales Manager, Finance Manager…)",
      time: 70,
      min: LEAD_MIN[4],
      does: tr(
        "Mostly leads; also decides for the team leads below them. A Finance Manager unlocks the CFO-level forecast and the hiring plan in the budget.",
      ),
    },
    {
      lv: 5,
      t: "Senior Manager (Senior Engineering Manager, Senior Sales Manager, Senior Finance Manager…)",
      time: 80,
      min: LEAD_MIN[5],
      does: tr("Leads managers and senior specialists; owns a product area's delivery and staffing."),
    },
    {
      lv: 6,
      t: "Director (Engineering Director, Sales Director, Finance Director…)",
      time: 90,
      min: LEAD_MIN[6],
      does: tr(
        "Runs a department: owns its plan, staffing and team shape. Proposes splitting teams of 8 or more and giving sales, marketing or support their own team.",
      ),
    },
    {
      lv: TOP_MGR,
      t: "Executive (CTO, CFO, CMO, VP of Sales, Head of People…)",
      time: 95,
      min: LEAD_MIN[TOP_MGR],
      does: tr(
        "C-level or top department head. Almost only leads; each top title exists once per company and sits in Leadership, not in a team.",
      ),
    },
  ];
  const DEPTS: [string, string][] = [
    ["backend", tr("Engineering")],
    ["ops", tr("Infrastructure")],
    ["qa", tr("Quality")],
    ["designer", tr("Design")],
    ["pm", tr("Product")],
    ["security", tr("Security")],
    ["sre", tr("Reliability")],
    ["dba", tr("Database")],
    ["sales", tr("Sales")],
    ["marketer", tr("Marketing")],
    ["support", tr("Customer support")],
    ["accountant", tr("Finance")],
    ["recruiter", tr("People (HR)")],
    ["lawyer", tr("Legal")],
  ];
  return (
    <div className="card pad0">
      <div style={{ padding: "10px 14px", borderBottom: "1px solid var(--line)" }}>
        <b>{tr("Leadership: leads, managers and C-level")}</b>{" "}
        <span className="dim small">{tr("· a track, not a role: any role can lead")}</span>
      </div>
      <div className="grid g2" style={{ gap: 14, padding: 14 }}>
        <div className="stack small" style={{ gap: 8 }}>
          <b>{tr("What any lead does for their team")}</b>
          <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
            <li>
              <b>{tr("Less overhead.")}</b>{" "}
              {tr(
                "Without a lead, a team of 8 loses {{v0}}% of its output to coordination; with a lead at leadership 70, {{v1}}% (Brooks: channels grow with n²).",
                { v0: Math.round((1 - over(8, 0)) * 100), v1: Math.round((1 - over(8, 70)) * 100) },
              )}
            </li>
            <li>
              <b>{tr("Happier people.")}</b> {tr("Everyone on the team gets +2 to +8 morale, depending on the lead's leadership.")}
            </li>
            <li>
              <b>{tr("Asks for hires.")}</b>{" "}
              {tr(
                "Once a month the lead says what the team is missing (a support specialist when tickets pile up, ops when servers strain…). You approve, or delegate it.",
              )}
            </li>
            <li>
              <b>{tr("Decides for you, if you delegate")}</b>{" "}
              {tr(
                "(Team → Teams): holiday requests, promotions and opening jobs within the team's budget. Their call has noise that shrinks as leadership grows.",
              )}
            </li>
            <li>
              <b>{tr("Back office.")}</b>{" "}
              {tr("The lead of a Finance team can set the yearly budget, and the lead of a People team can run the annual pay review.")}
            </li>
          </ul>
          <div className="dim">
            {tr("Leading costs their own output: the time below is spent leading, not doing. Leadership grows by leading and mentoring.")}
          </div>
        </div>
        <div className="stack small" style={{ gap: 8 }}>
          <b>{tr("The ladder")}</b>
          {LADDER.map((l) => (
            <div key={l.lv} style={{ borderLeft: "3px solid var(--acc)", paddingLeft: 10 }}>
              <b>{l.t}</b>{" "}
              <span className="dim">
                {tr("· level {{lv}} · leadership ≥ {{min}} · {{time}}% of their time leading · ~{{v3}}/mo in Spain", {
                  lv: l.lv,
                  min: l.min,
                  time: l.time,
                  v3: fmt$(marketPay(l.lv, y, true)),
                })}
              </span>
              <div className="mute">{tx(l.does)}</div>
            </div>
          ))}
          <b style={{ marginTop: 6 }}>{tr("How to get one")}</b>
          <div className="mute">
            {tr(
              "Hire one: post a job with Track “Management” (Team → Hiring → New job), from Team Lead to Executive. Or grow one: a Senior with leadership ≥ {{v0}} is offered the choice between the expert and management tracks at their next promotion, and you can make them Team Lead from their card (the button shows what they still need). You can lead your own team too: open your card.",
              { v0: LEAD_MIN[3] },
            )}
          </div>
        </div>
      </div>
      <div style={{ padding: "0 14px 14px" }} className="small">
        <b>{tr("Titles by department")}</b>
        <div
          className="grid bal"
          style={{ gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", ["--min" as string]: "230px", gap: 6, marginTop: 6 }}
        >
          {DEPTS.map(([r, d]) => {
            const top = mgrTitle(r, TOP_MGR),
              holder = s.people.find((p) => p.track === "mgr" && p.level >= TOP_MGR && mgrTitle(p.role, TOP_MGR) === top);
            return (
              <div key={r} className="mute">
                <b style={{ color: "var(--ink)" }}>{d}:</b> {mgrTitle(r, 4)} → {mgrTitle(r, 5)} → {mgrTitle(r, 6)} → {top}
                {holder ? <span className="good"> · {tx(holder.name)}</span> : ""}
              </div>
            );
          })}
        </div>
        <div className="dim" style={{ marginTop: 8 }}>
          {tr("Yours today: {{v0}}{{v1}}{{v2}}{{v3}}.", {
            v0: leads.length
              ? leads.map((p) => `${tx(p.name)} (${titleOf(p)}, leadership ${Math.round(p.lead)})`).join(" · ")
              : tr("no leads yet"),
            v1: backOfficeLead(s, "finance") ? "" : tr(" · no Finance team lead"),
            v2: backOfficeLead(s, "people") ? "" : tr(" · no People team lead"),
            v3: financeTier(s) >= 2 ? tr(" · CFO-level finance on") : "",
          })}
        </div>
      </div>
    </div>
  );
}

export function Roles({ s }: { s: GameState }) {
  const [open, setOpen] = useState<string>("");
  const y = year(s),
    base = marketPay(1, y);
  const groups: [string, string[]][] = [
    [tr("Engineering"), ["eng", "ops", "qa", "security"]],
    [tr("Product"), ["product"]],
    [tr("Design"), ["design"]],
    [tr("Sales and marketing"), ["sales", "marketing"]],
    [tr("Customers"), ["support"]],
    [tr("Back office"), ["finance", "people", "legal"]],
    [tr("Leadership"), ["exec"]],
  ];
  return (
    <div className="stack" style={{ gap: 14 }}>
      <p className="mute small" style={{ margin: 0 }}>
        {tr(
          "What each position does here, what it changes in the game, and when you need one. Pay is the {{y}} Spanish market for a Regular; other countries scale it (Team → Job market). Click a role for its career ladder.",
          { y },
        )}
      </p>
      <Leadership s={s} />
      <RoleMatrix s={s} />
      {groups.map(([g, ds]) => (
        <div key={g} className="card pad0">
          <div style={{ padding: "10px 14px", borderBottom: "1px solid var(--line)" }}>
            <b>{g}</b>
          </div>
          {ROLES.filter((r) => ds.includes(r.d)).map((r) => {
            const i = INFO[r.id],
              n = s.people.filter((p) => p.role === r.id),
              jobs = s.jobs.filter((j) => j.role === r.id).length,
              on = open === r.id,
              duty = DUTIES.find((d) => d.id === i?.duty);
            const sk = r.w
              .map((w, k) => [SKILLS[k], w] as const)
              .filter(([, w]) => w > 0)
              .sort((a, b) => b[1] - a[1])
              .map(([k, w]) => `${k} ${Math.round(w * 100)}%`)
              .join(" + ");
            return (
              <div key={r.id} style={{ borderBottom: "1px solid var(--line)" }}>
                <button
                  onClick={() => setOpen(on ? "" : r.id)}
                  aria-expanded={on}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "minmax(160px, 220px) 1fr auto",
                    gap: 12,
                    width: "100%",
                    textAlign: "left",
                    padding: "10px 14px",
                    background: "transparent",
                    border: 0,
                    color: "inherit",
                    cursor: "pointer",
                    alignItems: "center",
                  }}
                >
                  <span>
                    <b>{tx(r.l)}</b>
                    <div className="dim tiny">{tx(r.verb)}</div>
                  </span>
                  <span className="small mute">{i?.does[0]}</span>
                  <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                    {n.length ? (
                      <span className="row" style={{ gap: 2 }}>
                        {n.slice(0, 5).map((p) => (
                          <Av key={p.id} p={p} plain />
                        ))}
                        {n.length > 5 && <span className="dim small">+{n.length - 5}</span>}
                      </span>
                    ) : (
                      <span className="dim small">{tr("none yet")}</span>
                    )}
                    {jobs > 0 && <Pill k="info">{tr("{{n}} open", { n: jobs })}</Pill>}
                    <span className="num small">{fmt$(base * rolePay(s, r.id, y))}</span>
                  </span>
                </button>
                {on && i && (
                  <div className="grid g2" style={{ gap: 14, padding: "0 14px 14px" }}>
                    <div className="stack small" style={{ gap: 6 }}>
                      <b>{tr("What they do")}</b>
                      <ul style={{ margin: 0, paddingLeft: 18 }}>
                        {i.does.map((d) => (
                          <li key={d}>{d}</li>
                        ))}
                      </ul>
                      <div>
                        <span className="mute">{tr("Changes in the game:")} </span>
                        {i.drives}
                      </div>
                      <div>
                        <span className="mute">{tr("You need one when:")} </span>
                        {i.when}
                      </div>
                      <div>
                        <span className="mute">{tr("Judged on:")} </span>
                        {sk}
                      </div>
                      {duty && (
                        <div>
                          <span className="mute">{tr("Team duty:")} </span>
                          {tx(duty.l)} <span className="dim">({tx(duty.tip)})</span>
                        </div>
                      )}
                    </div>
                    <div className="stack small" style={{ gap: 6 }}>
                      <b>{tr("Career ladder")}</b>
                      <div>
                        <span className="mute">{tr("Individual track:")} </span>
                        {LV.map((l) => `${l} ${tx(r.l)}`).join(" → ")}
                      </div>
                      <div>
                        <span className="mute">{tr("Management track:")} </span>
                        {tr("Team Lead · {{l}}", { l: r.l })} → {mgrTitle(r.id as RoleId, 4)} → {mgrTitle(r.id as RoleId, 5)} →{" "}
                        {mgrTitle(r.id as RoleId, 6)} → {mgrTitle(r.id as RoleId, TOP_MGR)}
                        {["CTO", "CFO", "Head of People"].includes(mgrTitle(r.id as RoleId, TOP_MGR)) ? tr(" (one per company)") : ""}
                      </div>
                      <div>
                        <span className="mute">{tr("Pay vs a backend dev:")} </span>
                        {tr("×{{v0}} in {{y}}", { v0: rolePay(s, r.id, y).toFixed(2), y })}
                      </div>
                      {n.length > 0 && (
                        <div>
                          <span className="mute">{tr("Yours:")} </span>
                          {n.map((p) => (p.founder ? "You" : p.name)).join(", ")}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** [#132] The role map: every role against every kind of work, as a heatmap. Pace is binned on one colour ramp with
 * its own steps per theme; each cell also shows its number and a symbol for how the role does it, so colour is never
 * the only cue. Arrow keys move through it (one tab stop); hovering or focusing a cell lights up its row and column and
 * explains it on the right. Click a column to sort by it. Generated from the engine (roleMatrix). */
const HOW_MARK: Record<Cell["how"], string> = { own: "●", side: "◐", orphan: "○", skill: "◆", share: "▸", idle: "◌", none: "" };
const howLabels = () => ({
  own: tr("their own work"),
  side: tr("side work"),
  orphan: tr("only if nobody hired for it is there"),
  skill: tr("at their skill in it"),
  share: tr("when you give them a share of it"),
  idle: tr("when they have nothing to build"),
  none: tr("can't"),
});
const bin = (pace: number) => (pace <= 0 ? 0 : pace < 0.4 ? 1 : pace < 0.7 ? 2 : pace < 0.9 ? 3 : 4);
function RoleMatrix({ s }: { s: GameState }) {
  const y = year(s);
  const all = roleMatrix(s, y);
  const cols: { k: string; g: string; cell: (r: MatrixRow) => Cell }[] = [
    ...MATRIX_TASKS.map((k) => ({ k: k as string, g: tr("Delivery tasks"), cell: (r: MatrixRow) => r.tasks[k] })),
    ...MATRIX_SPEC.map((k) => ({ k: k as string, g: tr("Skill-paced work"), cell: (r: MatrixRow) => r.more[k] })),
    ...MATRIX_OWN.map(([k]) => ({ k, g: tr("Their own job"), cell: (r: MatrixRow) => r.more[k] })),
  ];
  const groups = [
    [tr("Engineering"), ["eng", "ops", "qa", "security"]],
    [tr("Product"), ["product"]],
    [tr("Design"), ["design"]],
    [tr("Customers and sales"), ["support", "sales", "marketing"]],
    [tr("Back office and leadership"), ["finance", "people", "legal", "exec"]],
  ] as [string, string[]][];
  const [show, setShow] = useState(true);
  const [only, setOnly] = useState<string>("");
  const [sort, setSort] = useState<string>("");
  const [at, setAt] = useState<[number, number]>([0, 0]);
  const [hover, setHover] = useState<[number, number] | null>(null);
  let rows = all.filter((r) => !only || groups.find(([g]) => g === only)![1].includes(r.d));
  if (sort) {
    const c = cols.find((x) => x.k === sort)!;
    rows = [...rows].sort((a, b) => c.cell(b).pace - c.cell(a).pace);
  } else rows = [...rows].sort((a, b) => groups.findIndex(([, d]) => d.includes(a.d)) - groups.findIndex(([, d]) => d.includes(b.d)));
  const [ri, ci] = hover ?? at;
  const sel = rows[Math.min(ri, rows.length - 1)],
    sc = cols[ci];
  const how = howLabels();
  const key = (e: React.KeyboardEvent) => {
    const d: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const m = d[e.key];
    if (!m) return;
    e.preventDefault();
    const n: [number, number] = [
      Math.max(0, Math.min(rows.length - 1, at[0] + m[0])),
      Math.max(0, Math.min(cols.length - 1, at[1] + m[1])),
    ];
    setAt(n);
    setHover(null);
    (document.getElementById(`rm-${n[0]}-${n[1]}`) as HTMLElement | null)?.focus();
  };
  const explain = (r: MatrixRow, c: (typeof cols)[number]) => {
    const x = c.cell(r);
    const lines: string[] = [];
    if (x.how === "none") lines.push(tr("{{role}} doesn't do this work.", { role: r.l }));
    else if (c.g === tr("Delivery tasks")) {
      lines.push(tr("Pace {{v0}}% of a specialist's at the same skill ({{how}}).", { v0: Math.round(x.pace * 100), how: how[x.how] }));
      lines.push(tr("Speed comes from the skills the task needs, weighted, times how well they know its technology."));
      if (x.how === "share")
        lines.push(tr("They keep it running when you give them a share of operations on the product (Products → Work)."));
      if (x.how === "idle") lines.push(tr("They do this when they have nothing to build: how small teams cover everything."));
      lines.push(
        x.how === "own"
          ? tr("Takes it when their fit is at least {{v0}}.", { v0: MIN_FIT.own })
          : tr("Takes it as side work when their fit is at least {{v0}}.", { v0: MIN_FIT.side }),
      );
      lines.push(tr("Doing it, they learn its skills and its technology."));
    } else if (c.g === tr("Skill-paced work")) {
      lines.push(
        tr("A Regular starts with {{v0}} in {{skill}}: pace {{v1}}% of a master's.", {
          v0: x.skill ?? 0,
          skill: tr(c.k),
          v1: Math.round(x.pace * 100),
        }),
      );
      if (c.k === "Database" && r.id !== "dba") lines.push(tr("Anyone but a DBA does database work at half their database skill."));
      lines.push(tr("The skill grows by doing the work, faster when it's low."));
    } else if (x.how === "idle") lines.push(tr("They do this when they have nothing to build: how small teams cover everything."));
    else lines.push(tr("This is their job: they don't take delivery tasks."));
    if (r.from) lines.push(tr("The job exists from {{v0}}.", { v0: r.from }));
    lines.push(tr("Pay ×{{v0}} a backend developer's.", { v0: r.pay.toFixed(2) }));
    return lines;
  };
  return (
    <div className="card stack rmap" style={{ gap: 10 }}>
      <div className="row between">
        <h3 style={{ margin: 0 }}>{tr("Role map: who does what, and how fast")}</h3>
        <button type="button" className="btn sm" aria-expanded={show} onClick={() => setShow(!show)}>
          {show ? tr("Hide") : tr("Show")}
        </button>
      </div>
      {show && (
        <>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }} role="group" aria-label={tr("Show roles")}>
            {[["", tr("All roles")] as [string, string], ...groups.map(([g]) => [g, g] as [string, string])].map(([g, l]) => (
              <button
                key={g || "all"}
                type="button"
                className={`chip${only === g ? " on" : ""}`}
                aria-pressed={only === g}
                onClick={() => setOnly(g)}
              >
                {l}
              </button>
            ))}
            {sort && (
              <button type="button" className="chip" onClick={() => setSort("")}>
                {tr("Sorted by {{v0}} ✕", { v0: tr(sort) })}
              </button>
            )}
          </div>
          <div className="rmap-body">
            <div className="rmap-scroll">
              <table className="rmap-grid" onKeyDown={key}>
                <caption className="sr-only">{tr("Role map: who does what, and how fast")}</caption>
                <thead>
                  <tr>
                    <td />
                    {[tr("Delivery tasks"), tr("Skill-paced work"), tr("Their own job")].map((g) => (
                      <th key={g} scope="colgroup" colSpan={cols.filter((c) => c.g === g).length} className="rmap-g">
                        {g}
                      </th>
                    ))}
                  </tr>
                  <tr>
                    <th scope="col" className="rmap-rh">
                      {tr("Role")}
                    </th>
                    {cols.map((c, j) => (
                      <th
                        key={c.k}
                        scope="col"
                        className={`rmap-ch${ci === j ? " hi" : ""}`}
                        aria-sort={sort === c.k ? "descending" : "none"}
                      >
                        <button
                          type="button"
                          className="linkbtn"
                          onClick={() => setSort(sort === c.k ? "" : c.k)}
                          title={tr("Sort by {{v0}}", { v0: tr(c.k) })}
                        >
                          {tr(c.k)}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={r.id} className={ri === i ? "hi" : undefined}>
                      <th scope="row" className="rmap-rh">
                        {tx(r.l)}
                      </th>
                      {cols.map((c, j) => {
                        const x = c.cell(r),
                          b = bin(x.pace);
                        return (
                          <td key={c.k} className={ci === j ? "hi" : undefined}>
                            <button
                              type="button"
                              id={`rm-${i}-${j}`}
                              className={`rmap-c h${b}`}
                              tabIndex={at[0] === i && at[1] === j ? 0 : -1}
                              aria-label={`${tx(r.l)}, ${tr(c.k)}: ${x.pace ? `${Math.round(x.pace * 100)}%` : "—"}, ${how[x.how]}`}
                              onMouseEnter={() => setHover([i, j])}
                              onMouseLeave={() => setHover(null)}
                              onFocus={() => setAt([i, j])}
                              onClick={() => setAt([i, j])}
                            >
                              {x.pace ? (
                                <>
                                  <span aria-hidden="true">{HOW_MARK[x.how]}</span>
                                  {Math.round(x.pace * 100)}
                                </>
                              ) : (
                                <span aria-hidden="true">·</span>
                              )}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <aside className="rmap-side" aria-live="polite">
              {sel && sc && (
                <>
                  <div className="tiny mute">{sc.g}</div>
                  <b>
                    {tx(sel.l)} · {tr(sc.k)}
                  </b>
                  <div className={`rmap-big h${bin(sc.cell(sel).pace)}`}>
                    {sc.cell(sel).pace ? `${Math.round(sc.cell(sel).pace * 100)}%` : "—"}
                    <span className="small"> {how[sc.cell(sel).how]}</span>
                  </div>
                  <ul className="small">
                    {explain(sel, sc).map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                </>
              )}
            </aside>
          </div>
          <div className="row small" style={{ gap: 14, flexWrap: "wrap", alignItems: "center" }}>
            <span className="row" style={{ gap: 2, alignItems: "center" }}>
              <span className="mute">{tr("Pace")}</span>
              {["0", "<40%", "40–69%", "70–89%", "90–100%"].map((l, i) => (
                <span key={l} className={`rmap-key h${i}`}>
                  {l}
                </span>
              ))}
            </span>
            {(["own", "side", "orphan", "share", "idle", "skill"] as const).map((k) => (
              <span key={k}>
                <span aria-hidden="true">{HOW_MARK[k]}</span> {how[k]}
              </span>
            ))}
          </div>
          <p className="tiny faded" style={{ margin: 0 }}>
            {tr("Skill-paced work: what a Regular starts with; everyone gets faster as they learn. Arrow keys move through the map.")}{" "}
            {tr(
              "Leadership shows the roles hired as executives (CEO, COO). The other C-levels (CTO, CMO, CFO, CPO, CISO, Head of People…) are Executives (level 7) of each role holding a seat: see Leadership above.",
            )}
          </p>
        </>
      )}
    </div>
  );
}
