import { Staffing } from "./Staffing";
import { firstSteps } from "../../engine/guide";
import { dispatch } from "../store";
import { Bar, openDeep, useDeepTab } from "../kit";
import { activityLabel } from "../../engine/activity";
import { tr, tx } from "../../i18n";
import { fmt$, fmtK, fmtN } from "../../engine";
import { oneOffSales, burn, mrr, payroll, rentNow, hostingNow, ssLabel } from "../../engine/ledger";
import { insights } from "../../engine/insights";
import { owedTotal, contractPct } from "../../engine/contracts";
import { statusOf, titleOf } from "../../engine/people";
import { stageLabel, verStr } from "../../engine/products";
import { cuota } from "../../engine/tax";
import { Av, Chart, Pill, Stars, Tabs, type Props } from "../kit";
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
  const net = mrr(s) - burn(s);
  const runway = net < 0 ? s.cash / -net : null;
  const ins = insights(s);
  const staff = s.people.filter((p) => !p.founder);
  const morale = Math.round(
    (staff.length ? staff : s.people).reduce((a, p) => a + p.morale, 0) / Math.max(1, (staff.length ? staff : s.people).length),
  );
  const bugs = Math.round(s.products.reduce((a, p) => a + p.bugs, 0));
  return (
    <div className="hqwrap">
      <div className="head slim">
        <div>
          <div className="eyebrow">
            {STAGE(s)} · {tr(LAYOUTS[s.layout].l)}
          </div>
          <h1>{s.layout === "home" ? tr("Your home office") : s.layout === "cowork" ? tr("Your coworking desks") : tr("Headquarters")}</h1>
        </div>
        <div className="row">
          <span className="eyebrow">
            {s.company ? tr("{{name}} · since {{founded}}", { name: s.company.name, founded: s.company.founded }) : tr("no company yet")}
            {s.employment ? tr(" · employed at {{client}}", { client: s.employment.client }) : ""}
          </span>
        </div>
      </div>
      <div className="hq">
        <section className="card hqmain">
          <Tabs
            tabs={[
              ["office", tr("Office")],
              ["today", tr("Today")],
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
            <>
              <div className="hqoffice">
                <Office onPerson={openPerson} />
              </div>
              <div className="ktiles">
                <Tile
                  l={tr("Cash")}
                  v={fmtK(s.cash)}
                  c="var(--acc)"
                  data={s.hist.cash}
                  sub={
                    runway != null
                      ? runway > 120
                        ? tr("10+ years of runway")
                        : tr("{{v0}} months runway", { v0: runway.toFixed(1) })
                      : "covered"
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
                  sub={`${s.people.length} ${s.people.length === 1 ? "person" : "people"}`}
                />
              </div>
            </>
          )}
          {tab === "today" && (
            <div className="hqscroll grid g2">
              <div className="stack">
                {s.people.map((p) => (
                  <div key={p.id} className="who" style={{ alignItems: "flex-start" }}>
                    <Av p={p} />
                    <div style={{ flex: 1 }}>
                      <div className="row between">
                        <b>{p.founder ? tr("You") : p.name}</b>
                        <span className="dim tiny">{titleOf(p)}</span>
                      </div>
                      {p.activities.length ? (
                        <div className="stack" style={{ gap: 3, marginTop: 4 }}>
                          {p.activities.slice(0, 4).map((a, i) => (
                            <div key={i} className="row small" style={{ gap: 8 }}>
                              <span className="num dim" style={{ width: 36 }}>
                                {Math.round(a.share * 100)}%
                              </span>
                              <span className={a.target ? "" : "warn"}>{activityLabel(a)}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="mute small">{statusOf(s, p)}</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <div className="stack">
                <div className="eyebrow">{tr("Products")}</div>
                {s.products.length ? (
                  s.products.map((p) => (
                    <button
                      key={p.id}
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
                        <span>{fmtN(p.users)} users</span>
                        <span>
                          {p.model === "once"
                            ? tr("{{amount}} this month", { amount: fmtK(oneOffSales(s, p.name).total) })
                            : tr("{{amount}}/mo", { amount: fmtK(p.mrr) })}
                        </span>
                        <Stars r={p.rating} />
                      </div>
                    </button>
                  ))
                ) : (
                  <button className="btn primary" onClick={() => go("products")}>
                    {tr("Design your first product")}
                  </button>
                )}
                <div className="eyebrow" style={{ marginTop: 8 }}>
                  {tr("Client work")}
                </div>
                {s.contracts.length ? (
                  s.contracts.map((c) => (
                    <div key={c.id} className="stack" style={{ gap: 4 }}>
                      <div className="row between small">
                        <span>{tx(c.title)}</span>
                        <span className="num mute">{tr("day {{v0}}/{{dl}}", { v0: s.day - c.start, dl: c.dl })}</span>
                      </div>
                      <div className="bar">
                        <i style={{ width: `${contractPct(c)}%` }} />
                      </div>
                    </div>
                  ))
                ) : (
                  <button className="btn" onClick={() => go("work")}>
                    {tr("Find a gig")}
                  </button>
                )}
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
                        { v: h.length ? h : [v], c: own ? "var(--violet)" : "var(--acc)", name: own ? "Your account" : "Cash", area: true },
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
                  <b>{tr("Recurring net")}</b>
                  <b className={"num " + (net >= 0 ? "good" : "bad")}>
                    {net >= 0 ? "+" : "−"}
                    {fmt$(Math.abs(net)).replace("−", "")}
                  </b>
                </div>
                <p className="mute small">
                  {runway != null
                    ? tr("Without client work, cash lasts {{v0}} months.", { v0: runway.toFixed(1) })
                    : tr("Recurring income covers recurring costs.")}{" "}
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
          <Attention s={s} go={go} items={ins} />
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
  if (completed === total && !s.guide) return null;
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
        <b>{next?.title ?? (completed === total ? tr("All six goals complete!") : tr("Only skipped goals remain."))}</b>
        {next && <div className="small mute">{next.detail}</div>}
      </div>
      <div className="row" style={{ flexWrap: "wrap" }}>
        {next && (
          <>
            <button
              className="btn primary sm"
              onClick={() => openDeep(next.screen, next.tab ? { [next.screen]: next.tab } : {}, next.id === "product" ? "new" : undefined)}
            >
              {next.button}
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
