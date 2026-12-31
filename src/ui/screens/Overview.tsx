import { say } from "../../i18n/messages";
import { money } from "../../engine/forecast";
import { debtService } from "../../engine/finance";
import { Staffing } from "./Staffing";
import { firstSteps } from "../../engine/guide";
import { dispatch } from "../store";
import { Bar, openDeep, useDeepTab } from "../kit";
import { tr, tx } from "../../i18n";
import { fmt$, fmtK, fmtN } from "../../engine";
import { oneOffSales, mrr, payroll, rentNow, hostingNow, ssLabel } from "../../engine/ledger";
import { insights } from "../../engine/insights";
import { displayFeed } from "../../engine/feedText";
import { fmtOkr, goalNow } from "../../engine/exec";
import { owedTotal } from "../../engine/clientWork";
import { stageLabel, verStr } from "../../engine/products";
import { cuota } from "../../engine/tax";
import { Chart, Pill, Tabs, type Props } from "../kit";
import { Attention, Inbox } from "./Inbox";
import { Office } from "../office";
import { openPerson } from "../face";
import { LAYOUTS } from "../../engine/data/finance";

const STAGE = (s: Props["s"]) =>
  !s.company
    ? tr("Solo freelancer")
    : s.people.length === 1
      ? tr("Registered business")
      : s.people.length < 10
        ? tr("Startup")
        : s.people.length < 25
          ? tr("Growing company")
          : tr("Scale-up");

/** Tiny trend line for the stat tiles. */
export function Spark({ v, c }: { v: number[]; c: string }) {
  const pts = v.length > 1 ? v : [v[0] ?? 0, v[0] ?? 0];
  const lo = Math.min(...pts),
    hi = Math.max(...pts),
    span = hi - lo || 1;
  const d = pts.map((x, i) => `${(i / (pts.length - 1)) * 100},${24 - ((x - lo) / span) * 20}`).join(" ");
  return (
    <svg viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={d} fill="none" stroke={c} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
      <circle cx="100" cy={24 - ((pts[pts.length - 1] - lo) / span) * 20} r="2.2" fill={c} />
    </svg>
  );
}

function Tile({ l, v, sub, c, data }: { l: string; v: React.ReactNode; sub?: string; c: string; data: number[] }) {
  return (
    <div className="ktile">
      <span>{l}</span>
      <b>{v}</b>
      {sub && <small>{sub}</small>}
      <Spark v={data} c={c} />
    </div>
  );
}

export function Overview({ s, go }: Props) {
  const [tab, setTab] = useDeepTab<"office" | "today" | "money" | "moves">("hq", "office");
  const stalled = s.products.filter((p) => p.mig && s.day - (p.mig.moved ?? p.mig.start) >= 21).length;
  const pace = money(s),
    net = pace.net,
    left = pace.months ?? Number.POSITIVE_INFINITY;
  const ins = insights(s);
  const staff = s.people.filter((p) => !p.founder);
  const morale = Math.round(
    (staff.length ? staff : s.people).reduce((a, p) => a + p.morale, 0) / Math.max(1, (staff.length ? staff : s.people).length),
  );
  const bugs = Math.round(s.products.reduce((a, p) => a + p.bugs, 0));
  const pending = s.feed.filter((f) => f.choices?.length && !f.done);
  const decisions = pending.slice(0, 4).map(displayFeed);
  const e = s.exec;
  const picked = e?.held ? e.props.filter((o) => e.picked.includes(o.id)) : [];
  const topProducts = s.products
    .slice()
    .sort((a, b) => b.mrr - a.mrr || b.users - a.users)
    .slice(0, 4);
  const overdue = s.receivables.filter((i) => s.day > i.due);
  return (
    <div className="hqwrap">
      <div className="hqtop">
        <div className="hqtitle">
          <h1>{tr("Company command")}</h1>
          <div className="small mute">
            {STAGE(s)} · {tr(LAYOUTS[s.layout].l)}
            {s.employment ? tr(" · employed at {{client}}", { client: s.employment.client }) : ""}
          </div>
        </div>
        <div className="ktiles hqkpis">
          <Tile
            l={tr("Cash")}
            v={fmtK(s.cash)}
            c="var(--acc)"
            data={s.hist.cash}
            sub={
              left === Infinity
                ? tr("covered")
                : left > 120
                  ? tr("10+ years of runway")
                  : tr("{{v0}} months runway", { v0: left.toFixed(1) })
            }
          />
          <Tile
            l={tr("MRR")}
            v={fmtK(mrr(s))}
            c="var(--good)"
            data={s.hist.mrr}
            sub={tr("{{length}} live", { length: s.products.filter((p) => p.stage === "live").length })}
          />
          <Tile
            l={tr("Users")}
            v={fmtN(s.products.reduce((a, p) => a + p.users, 0))}
            c="var(--cyan)"
            data={s.hist.users}
            sub={tr("{{bugs}} open bugs", { bugs })}
          />
          <Tile
            l={staff.length ? tr("Team morale") : tr("Your morale")}
            v={`${morale}%`}
            c={morale < 45 ? "var(--bad)" : "var(--violet)"}
            data={[morale, morale]}
            sub={tr(s.people.length === 1 ? "{{n}} person" : "{{n}} people", { n: s.people.length })}
          />
        </div>
      </div>
      <div className="hq">
        <section className={"card hqmain" + (tab === "office" ? " stage" : "")}>
          <Tabs
            tabs={[
              ["office", tr("Office")],
              ["today", tr("Briefing")],
              ["money", tr("Money")],
              ["moves", stalled ? tr("Migrations ({{n}} stalled)", { n: stalled }) : tr("Migrations")],
            ]}
            cur={tab}
            set={(v) => {
              if (v === "moves" && s.speed) dispatch({ t: "speed", v: 0 });
              setTab(v);
            }}
          />
          {tab === "moves" && <Staffing s={s} />}
          {tab === "office" && (
            <div className="hqoffice">
              <Office onPerson={openPerson} />
            </div>
          )}
          {tab === "today" && (
            <div className="hqscroll hqbrief">
              <div className="grid g2">
                <section className="card stack hqbriefcard">
                  <div className="cardh">
                    <h3>{tr("Strategy this quarter")}</h3>
                    {e?.strategy && <Pill>{e.q}</Pill>}
                  </div>
                  {e?.strategy ? (
                    <>
                      <b>{say(e.strategy.title)}</b>
                      <p className="small mute" style={{ margin: 0 }}>
                        {say(e.strategy.why)}
                      </p>
                      {picked.length ? (
                        <div className="stack" style={{ gap: 8 }}>
                          {picked.map((o) => {
                            const { now: v, score: sc } = goalNow(s, o);
                            return (
                              <div key={o.id} className="stack" style={{ gap: 3 }}>
                                <div className="row between small">
                                  <span>{say(o.title)}</span>
                                  <b className="num">{Math.round(sc * 100)}%</b>
                                </div>
                                <Bar v={sc * 100} c={sc >= 0.7 ? "var(--good)" : sc >= 0.3 ? "var(--warn)" : "var(--bad)"} />
                                <span className="tiny mute">
                                  {fmtOkr(o, v)} / {fmtOkr(o, o.target)}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="small" style={{ margin: 0 }}>
                          {e.props.length ? tr("This quarter's plan is waiting for your approval.") : tr("No quarterly plan yet.")}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="small mute" style={{ margin: 0 }}>
                      {tr("No strategy set yet.")}
                    </p>
                  )}
                  <button type="button" className="btn sm" onClick={() => openDeep("company", { company: "lead" })}>
                    {tr("Open Leadership")}
                  </button>
                </section>
                <section className="card stack hqbriefcard">
                  <div className="cardh">
                    <h3>{tr("Decisions waiting ({{length}})", { length: pending.length })}</h3>
                  </div>
                  {decisions.length ? (
                    <div className="stack" style={{ gap: 8 }}>
                      {decisions.map((f) => (
                        <div key={f.id} className="brief-dec">
                          <b>{tx(f.title)}</b>
                          <div className="tiny mute">{tx(f.text)}</div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="small mute" style={{ margin: 0 }}>
                      {tr("Nothing waiting for a decision.")}
                    </p>
                  )}
                  <button type="button" className="btn sm" onClick={() => go("mail")}>
                    {tr("Open Mail")}
                  </button>
                </section>
              </div>
              <div className="grid g2">
                <section className="card stack hqbriefcard">
                  <div className="cardh">
                    <h3>{tr("Products")}</h3>
                    <button type="button" className="btn sm ghost" onClick={() => go("products")}>
                      {tr("Open products")}
                    </button>
                  </div>
                  {topProducts.length ? (
                    topProducts.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="pitem"
                        onClick={() => {
                          sessionStorage.setItem("sf.prod", p.id);
                          go("products");
                        }}
                      >
                        <div className="row between">
                          <b>
                            {tx(p.name)} <span className="dim num small">{verStr(p)}</span>
                          </b>
                          <Pill k={p.stage === "live" ? "good" : p.stage === "beta" ? "info" : ""}>{stageLabel(p)}</Pill>
                        </div>
                        <div className="row small mute" style={{ gap: 14 }}>
                          <span>
                            {fmtN(p.users)} {tr("users")}
                          </span>
                          <span>
                            {p.model === "once"
                              ? tr("{{amount}} this month", { amount: fmtK(oneOffSales(s, p.name).total) })
                              : tr("{{amount}}/mo", { amount: fmtK(p.mrr) })}
                          </span>
                          <span>{tr("{{bugs}} open bugs", { bugs: Math.round(p.bugs) })}</span>
                        </div>
                      </button>
                    ))
                  ) : (
                    <p className="small mute" style={{ margin: 0 }}>
                      {tr("No products yet.")}
                    </p>
                  )}
                </section>
                <section className="card stack hqbriefcard">
                  <div className="cardh">
                    <h3>{tr("Company pulse")}</h3>
                  </div>
                  <div className="brief-row">
                    <div>
                      <span className="eyebrow">{tr("Client work")}</span>
                      <b>
                        {s.contracts.length ? tr("{{length}} active contracts", { length: s.contracts.length }) : tr("No active contracts")}
                      </b>
                      <small className={overdue.length ? "bad" : "mute"}>
                        {overdue.length
                          ? tr("{{length}} overdue invoice{{v1}} · {{v0}}", {
                              length: overdue.length,
                              v0: fmt$(overdue.reduce((a, i) => a + i.amt, 0)),
                              v1: overdue.length === 1 ? "" : "s",
                            })
                          : tr("No overdue invoices")}
                      </small>
                    </div>
                    <button type="button" className="btn sm" onClick={() => go("work")}>
                      {tr("Open client work")}
                    </button>
                  </div>
                  <div className="brief-row">
                    <div>
                      <span className="eyebrow">{tr("Team")}</span>
                      <b>{tr("{{length}} people · morale {{v0}}%", { length: s.people.length, v0: morale })}</b>
                      <small className="mute">
                        {tr("{{length}} open role{{v1}} · {{candidates}} candidate{{v3}}", {
                          length: s.jobs.length,
                          v1: s.jobs.length === 1 ? "" : "s",
                          candidates: s.inbound.length,
                          v3: s.inbound.length === 1 ? "" : "s",
                        })}
                      </small>
                    </div>
                    <button type="button" className="btn sm" onClick={() => go("team")}>
                      {tr("Open team")}
                    </button>
                  </div>
                </section>
              </div>
            </div>
          )}
          {tab === "money" && (
            <div className="hqscroll grid g2">
              {(() => {
                const own = !s.company,
                  v = own ? s.savings : s.cash,
                  h = own ? s.hist.savings : s.hist.cash;
                return (
                  <div>
                    <div className="row between">
                      <span className="eyebrow">
                        {tr("{{v0}}, last {{length}} days", { v0: own ? tr("Your account") : tr("Cash"), length: h.length })}
                      </span>
                    </div>
                    <div className="cashbig" style={{ color: v < 0 ? "var(--bad)" : undefined, margin: "6px 0 10px" }}>
                      {fmt$(v)}
                    </div>
                    <Chart
                      h={150}
                      series={[
                        {
                          v: h.length ? h : [v],
                          c: own ? "var(--violet)" : "var(--acc)",
                          name: own ? tr("Your account") : tr("Cash"),
                          area: true,
                        },
                      ]}
                      fmt={(x) => fmtK(x)}
                    />
                  </div>
                );
              })()}
              <div className="stack">
                <div className="eyebrow">{tr("Every month")}</div>
                {[
                  [tr("Recurring revenue"), mrr(s)],
                  [s.people.length > 1 ? tr("Salaries (incl. yours)") : tr("Your pay"), -payroll(s)],
                  [ssLabel(s), -cuota(s)],
                  [tr("Rent"), -rentNow(s)],
                  [tr("Hosting"), -hostingNow(s)],
                  [tr("Client work and other income (3-month average)"), pace.earned],
                  [tr("Loan payments"), -debtService(s)],
                ]
                  .filter((x) => x[1])
                  .map(([l, v]) => (
                    <div key={l as string} className="row between">
                      <span className="mute">{l}</span>
                      <span className="num">
                        {(v as number) >= 0 ? "+" : "−"}
                        {fmt$(Math.abs(v as number)).replace("−", "")}
                      </span>
                    </div>
                  ))}
                <div className="row between" style={{ borderTop: "1px solid var(--line)", paddingTop: 8 }}>
                  <b>{tr("Cash change a month")}</b>
                  <b className={"num " + (net >= 0 ? "good" : "bad")}>
                    {net >= 0 ? "+" : "−"}
                    {fmt$(Math.abs(net)).replace("−", "")}
                  </b>
                </div>
                <p className="mute small">
                  {left !== Infinity
                    ? tr("At this pace, the money lasts {{v0}} months.", { v0: left.toFixed(1) })
                    : tr("Income covers the costs.")}{" "}
                  {owedTotal(s) ? tr("Clients owe you {{v0}}.", { v0: fmt$(owedTotal(s)) }) : ""}
                </p>
                <button className="btn sm" onClick={() => go("finance")}>
                  {tr("Open finance")}
                </button>
              </div>
            </div>
          )}
        </section>
        <section className="card hqside">
          <FirstHour s={s} />
          <Attention go={go} items={ins} />
          <Inbox s={s} open={s.feed.filter((f) => f.choices && !f.done).length} limit={30} />
        </section>
      </div>
    </div>
  );
}

function FirstHour({ s }: Pick<Props, "s">) {
  const { completed, total, hidden, next } = firstSteps(s);
  if (hidden)
    return (
      <button className="btn sm ghost" onClick={() => dispatch({ t: "guide", op: "resume" })}>
        {tr("Show first-hour guide")}
      </button>
    );
  if (completed === total) return null;
  return (
    <section className="stack" style={{ gap: 6 }} aria-label={tr("First-hour guide")}>
      <div className="row between">
        <b className="small">{tr("First steps · {{completed}} of {{total}} done", { completed, total })}</b>
        <button className="btn sm ghost" onClick={() => dispatch({ t: "guide", op: "hide" })}>
          {tr("Hide guide")}
        </button>
      </div>
      <Bar v={(100 * completed) / total} />
      <div aria-live="polite">
        <b>{next ? say(next.title) : completed === total ? tr("All six goals complete!") : tr("Only skipped goals remain.")}</b>
        {next && <div className="small mute">{say(next.detail)}</div>}
      </div>
      <div className="row" style={{ flexWrap: "wrap" }}>
        {next && (
          <>
            <button
              className="btn primary sm"
              onClick={() => openDeep(next.screen, next.tab ? { [next.screen]: next.tab } : {}, next.id === "product" ? "new" : undefined)}
            >
              {say(next.button)}
            </button>
            <button className="btn sm" onClick={() => dispatch({ t: "guide", op: "skip", goal: next.id })}>
              {tr("Skip goal")}
            </button>
          </>
        )}
        {!!s.guide?.skipped?.length && completed < total && (
          <button className="btn sm ghost" onClick={() => dispatch({ t: "guide", op: "reset" })}>
            {tr("Restore skipped goals")}
          </button>
        )}
      </div>
    </section>
  );
}
