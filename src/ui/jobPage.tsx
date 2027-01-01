import { severanceLines } from "../engine/labour";
import { say } from "../i18n/messages";
import { TRACK_SKILLS } from "../engine/data/people";
// [#95] Career → My job: your job as an employment contract. What you signed, this month's payslip, what you cost
// your employer, holidays and evenings, the notice to resign and what they'd owe you if they let you go, and the ladder.
import type { GameState } from "../engine";
import { dateStr, fmt$, shortDate, year } from "../engine";
import { tr, tx } from "../i18n/core";
import { myJob, nextStep } from "../engine/career";
import { cityById, homeCityOf } from "../engine/data/offices";
import { noticeLaw, paysAYear } from "../engine/data/jobLaw";
import { flag, JOB_NEED, jobTitle } from "../engine/data/people";
import { pitNote } from "../engine/life";
import { Bar } from "./kit";
import { dispatch } from "./store";
import { JobTime, roleLabel } from "./screens/Work";
import { regionName } from "./screens/Record";
import { contractType } from "../engine/data/contractLaw";

const Row = ({ l, v, sub }: { l: string; v: React.ReactNode; sub?: React.ReactNode }) => (
  <div className="row between small" style={{ alignItems: "baseline", gap: 12 }}>
    <span className="mute">{l}</span>
    <span style={{ textAlign: "right" }}>
      <b>{v}</b>
      {sub && <div className="tiny mute">{sub}</div>}
    </span>
  </div>
);

export function JobPage({ s }: { s: GameState }) {
  const e = s.employment,
    c = myJob(s).job;
  if (!e || !c) return <p className="small mute">{tr("You don't have a job right now. Career → Jobs for you lists openings.")}</p>;
  const n = nextStep(s, c),
    city = tx(cityById(e.city ?? homeCityOf(s)).l),
    pays = paysAYear(c.cc),
    track = e.track ?? 0,
    lvl = e.intern ? 0 : (e.lvl ?? 1),
    cv = s.cv.find((j) => j.company === e.client && j.to == null),
    left = e.leaving != null ? e.leaving - s.day : null,
    me = s.people.find((p) => p.founder),
    employee = me?.name ?? tr("You"),
    started = dateStr(s, e.since),
    country = regionName(c.cc),
    role = roleLabel(e),
    ct = contractType(c.cc, year(s), !!e.intern),
    rows: [string, string][] = [
      [tr("Start date"), started],
      [tr("Place of work"), e.remote ? tr("Remote") : tr("On site · {{city}}", { city })],
      [tr("Gross a year"), fmt$(c.gross)],
      [tr("Hours"), tr("{{h}} a week", { h: c.weekHours })],
      [tr("Probation"), !c.probMonths ? tr("None") : tr("{{n}} months, the usual in {{country}}", { n: c.probMonths, country })],
      [tr("Paid holidays"), tr("{{n}} working days a year", { n: c.holidays.total })],
      [tr("Your notice to resign"), c.notice ? tr("{{n}} days", { n: c.notice }) : tr("None")],
      [tr("Status"), c.onProb ? tr("On probation") : tr("Permanent")],
    ];
  return (
    <div className="jobcontract">
      <article className="deed" aria-label={tr("Employment contract: {{name}} at {{client}}", { name: employee, client: e.client })}>
        <header className="deedhead">
          <span className="deedflag" aria-hidden="true">
            {flag(c.cc)}
          </span>
          <div>
            <div className="deedcountry">
              {city}, {country}
            </div>
            <div className="deedreg">
              {tr("Employer")}: {e.client}
            </div>
          </div>
        </header>
        <div className="deedtitle">
          <i lang={ct.lang}>{ct.name}</i>
          <span>{tr("Employment contract")}</span>
          <div className="deedlaw" lang={ct.lang}>
            {ct.law}
          </div>
        </div>
        <h2 className="deedname">{role}</h2>
        <dl className="deedrows">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <p className="deedtext">
          {tr("This contract sets out the terms agreed between {{employer}} and {{employee}}.", { employer: e.client, employee })}
        </p>
        <footer className="deedfoot">
          <div className="deedsigs">
            <div className="deedsign">
              <span className="sig">{e.client}</span>
              <span className="small">{tr("Employer")}</span>
              <span className="small">{started}</span>
            </div>
            <div className="deedsign">
              <span className="sig">{employee}</span>
              <span className="small">{tr("Employee")}</span>
              <span className="small">{started}</span>
            </div>
          </div>
        </footer>
      </article>

      <div className="stack" style={{ gap: 16 }}>
        <section className="card stack" style={{ gap: 6 }} aria-labelledby="payh">
          <h3 id="payh">{tr("Pay")}</h3>
          <Row
            l={tr("Gross a year")}
            v={fmt$(c.gross)}
            sub={
              pays > 12
                ? tr("{{n}} payments of {{v}} by law or agreement; paid here as 12, with the extra pays spread over the year", {
                    n: pays,
                    v: fmt$(Math.round(c.gross / pays)),
                  })
                : tr("12 monthly payments")
            }
          />
          <Row l={tr("Next review")} v={shortDate(s, e.raiseAt)} sub={tr("{{n}} reviews so far", { n: e.reviews ?? 0 })} />
          <Row
            l={tr("What you cost {{client}}", { client: e.client })}
            v={fmt$(c.gross + c.security)}
            sub={tr("your gross pay + {{v}} employer social security a year", { v: fmt$(c.security) })}
          />
          <div className="eyebrow" style={{ marginTop: 6 }}>
            {tr("Payslip · {{month}}", { month: shortDate(s, s.day) })}
          </div>
          <table className="table">
            <caption className="sr-only">{tr("Payslip")}</caption>
            <tbody>
              <tr>
                <td>{tr("Gross pay")}</td>
                <td className="r num">{fmt$(c.month.gross)}</td>
              </tr>
              <tr>
                <td>{tr("Social security (yours)")}</td>
                <td className="r num">−{fmt$(c.month.ss)}</td>
              </tr>
              <tr>
                <td>{tr("Income tax withheld")}</td>
                <td className="r num">−{fmt$(c.month.tax)}</td>
              </tr>
              <tr>
                <th scope="row">{tr("Net pay")}</th>
                <td className="r num good">
                  <b>{fmt$(c.month.net)}</b>
                </td>
              </tr>
            </tbody>
          </table>
          <span className="tiny mute">
            {tr("Paid on the 1st for the month before. Earned so far this month: {{v}}.", { v: fmt$(Math.max(0, e.accrued ?? 0)) })}{" "}
            {pitNote(s, c.cc)}
          </span>
        </section>

        <section className="card stack" style={{ gap: 6 }} aria-labelledby="timeh">
          <h3 id="timeh">{tr("Holidays and evenings")}</h3>
          <JobTime s={s} />
        </section>

        <section className="card stack" style={{ gap: 6 }} aria-labelledby="leaveh">
          <h3 id="leaveh">{tr("Notice and leaving")}</h3>
          <Row
            l={tr("Your notice to resign")}
            v={c.notice ? tr("{{n}} days", { n: c.notice }) : tr("None")}
            sub={tx(c.onProb ? "On probation: either side can end it without notice" : noticeLaw(c.cc))}
          />
          <Row
            l={tr("If they let you go")}
            v={c.severance?.amt ? fmt$(c.severance.amt) : tr("Nothing")}
            sub={
              !c.severance
                ? tr("On probation: no notice, no severance")
                : c.severance.parts.length
                  ? severanceLines(c.severance).join(" · ")
                  : say(c.severance.law)
            }
          />
          <Row l={tr("Unused holidays")} v={tr("{{n}} days, paid out when you leave", { n: c.holidays.left })} />
          <p className="small mute" style={{ margin: 0 }}>
            {e.remote
              ? tr("Remote: you can move abroad and keep the job if an employer-of-record covers the new country.")
              : tr("On site: to move abroad you'd have to leave the job first.")}
          </p>
          {e.leaving != null ? (
            <div className="alert warn">
              <div style={{ flex: 1 }}>
                <b>{tr("You've handed in your notice. Last day: {{date}}", { date: shortDate(s, e.leaving) })}</b>
                <p className="small" style={{ margin: 0 }}>
                  {tr("{{n}} days to go. You keep working and being paid until then.", { n: left })}
                </p>
              </div>
              <div className="row">
                <button className="btn sm" onClick={() => dispatch({ t: "withdrawNotice" })}>
                  {tr("Withdraw your notice")}
                </button>
                <button className="btn sm danger" onClick={() => dispatch({ t: "leaveNow" })}>
                  {tr("Leave today")}
                </button>
              </div>
            </div>
          ) : (
            <div className="row">
              <button className="btn danger" onClick={() => dispatch({ t: "resign" })}>
                {c.notice ? tr("Hand in your notice ({{n}} days)", { n: c.notice }) : tr("Resign today")}
              </button>
              {c.notice > 0 && (
                <button className="btn ghost" onClick={() => dispatch({ t: "leaveNow" })}>
                  {tr("Leave today, losing {{v}} of pay", { v: fmt$(c.leaveCost) })}
                </button>
              )}
            </div>
          )}
        </section>

        <section className="card stack" style={{ gap: 6 }} aria-labelledby="careerh">
          <div className="cardh">
            <h3 id="careerh">{tr("Career at {{client}}", { client: e.client })}</h3>
            <button className="btn sm" onClick={() => dispatch({ t: "askPromotion" })}>
              {tr("Ask for a promotion")}
            </button>
          </div>
          {JOB_NEED.map((_, l) => (
            <div key={l} className="row small" style={{ gap: 10 }}>
              <span style={{ width: 200 }}>
                {l === lvl ? (
                  <b>{jobTitle(track, l, false, year(s))}</b>
                ) : (
                  <span className="mute">{jobTitle(track, l, false, year(s))}</span>
                )}
              </span>
              <span style={{ flex: 1 }}>
                <Bar v={Math.min(100, (100 * n.have) / JOB_NEED[l])} c={n.have >= JOB_NEED[l] ? "var(--good)" : "var(--info)"} />
              </span>
              <span className="num tiny" style={{ width: 150, textAlign: "right" }}>
                {l === lvl ? tr("you are here") : tr("{{skill}} {{need}}", { skill: tx(TRACK_SKILLS[track]), need: JOB_NEED[l] })}
              </span>
            </div>
          ))}
          <p className="small mute" style={{ margin: 0 }}>
            {n.top
              ? tr("Top of the ladder.")
              : tr("Next: {{title}} needs {{skill}} {{need}}; you have {{have}}.", {
                  title: n.title,
                  skill: n.skill,
                  need: n.need,
                  have: Math.round(n.have),
                })}
          </p>
          {cv && cv.roles.length > 0 && (
            <div className="tiny mute">{cv.roles.map((r) => `${shortDate(s, r.day)} ${tx(r.title)}`).join(" → ")}</div>
          )}
        </section>
      </div>
    </div>
  );
}
