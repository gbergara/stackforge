// [#355] Staff cuts: what they save, what they cost and what they do to the people who stay, before you decide.
import { useState } from "react";
import { fmt$, type GameState } from "../engine";
import { roleOf } from "../engine/data/people";
import { cutsDue, layoffPlan } from "../engine/layoffs";
import { person } from "../engine/core";
import { CNAME } from "../engine/data/people";
import { seatOf } from "../engine/exec";
import { tr, tx } from "../i18n";
import { Av, CardModal, Pill } from "./kit";
import { dispatch } from "./store";

const months = (m: number | null) => (m == null ? "∞" : m > 120 ? tr("10+ yrs") : tr("{{n}} mo", { n: m.toFixed(1) }));
const tone = (m: number | null) => (m == null ? "good" : m < 6 ? "bad" : m < 12 ? "warn" : "good");

export function Cuts({ s, close }: { s: GameState; close: () => void }) {
  const [care, setCare] = useState(true),
    [ids, setIds] = useState(() => layoffPlan(s, undefined, true).ids),
    [all, setAll] = useState(false),
    [armed, setArmed] = useState(false),
    plan = layoffPlan(s, ids, care),
    { order } = plan,
    by = plan.by ? person(s, plan.by) : null,
    shown = all ? order : order.slice(0, Math.max(12, ids.length + 4)),
    broke = s.cash < plan.cost,
    n = order.filter((x) => ids.includes(x.id)).length;
  return (
    <CardModal title={tr("Staff cuts")} close={close} wide>
      <div className="stack cuts" style={{ gap: 14 }}>
        <p className="small mute">
          {by
            ? tr(
                "{{who}} put this together. It starts with the people whose leaving costs the company least for each euro saved. You decide.",
                {
                  who: `${by.name.split(" ")[0]} (${seatOf(by, s) ?? tr("director")})`,
                },
              )
            : tr("It starts with the people whose leaving costs the company least for each euro saved. You decide.")}
        </p>
        <dl className="boardfacts cutfacts">
          <div>
            <dt>{tr("The money lasts")}</dt>
            <dd>
              <span className={tone(plan.now)}>{months(plan.now)}</span> → <span className={tone(plan.after)}>{months(plan.after)}</span>
            </dd>
          </div>
          <div>
            <dt>{tr("Saved a month")}</dt>
            <dd className="good">{fmt$(plan.saves)}</dd>
          </div>
          <div>
            <dt>{tr("Paid once")}</dt>
            <dd className={broke ? "bad" : ""}>{fmt$(plan.cost)}</dd>
          </div>
          <div>
            <dt>{tr("Morale of those who stay")}</dt>
            <dd className="bad">−{plan.hit}</dd>
          </div>
        </dl>
        {plan.now != null && plan.now < 12 && plan.after != null && plan.after <= plan.now && (
          <p className="small bad">
            {n
              ? tr(
                  "This cut doesn't buy time: the severance uses up more than it saves before the money runs out. Look for income or funding first.",
                )
              : tr("No cut buys even three months: severance uses up most of what it saves. Look for income or funding first.")}
          </p>
        )}
        {n > 0 && (
          <p className="small warn">
            {tr(
              "Those who stay get about {{v0}}% less done at first, and about {{v1}} more of them quit within six months. It takes a year to fade, and a second round adds to it.",
              { v0: Math.max(0, Math.round((1 - plan.output) * 100)), v1: plan.quits < 1 ? plan.quits.toFixed(1) : Math.round(plan.quits) },
            )}
          </p>
        )}
        {plan.other > 0 && (
          <p className="small mute">
            {tr("Counts {{v0}} a month from cuts that cost nobody their job. Do those first: they are in the plan's steps.", {
              v0: fmt$(plan.other),
            })}
          </p>
        )}
        <label className="row small" style={{ gap: 8, alignItems: "flex-start", flexWrap: "nowrap" }}>
          <input type="checkbox" checked={care} onChange={(e) => setCare(e.target.checked)} />
          <span>
            <b>{tr("Tell each person yourself and pay an extra month")}</b>
            <br />
            <span className="mute">{tr("Costs more, and hurts morale a third less: people judge how it was done.")}</span>
          </span>
        </label>
        <fieldset className="cutlist">
          <legend className="small">{tr("Who goes: {{n}} chosen", { n })}</legend>
          {shown.map((c) => {
            const p = person(s, c.id);
            return (
              p && (
                <label key={p.id} className="cutrow small">
                  <input
                    type="checkbox"
                    checked={ids.includes(p.id)}
                    onChange={() => {
                      setArmed(false);
                      setIds(ids.includes(p.id) ? ids.filter((x) => x !== p.id) : [...ids, p.id]);
                    }}
                  />
                  <Av p={p} plain />
                  <span className="cutname">
                    <b>{p.name}</b>
                    <small className="mute">{tx(roleOf(p.role).l)}</small>
                  </span>
                  {c.only && <Pill k="warn">{tr("the only one in this role")}</Pill>}
                  <span className="num good">{tr("−{{v0}}/mo", { v0: fmt$(c.saves) })}</span>
                  <span className="num mute">{tr("{{v0}} once", { v0: fmt$(c.cost) })}</span>
                </label>
              )
            );
          })}
        </fieldset>
        {shown.length < order.length && (
          <button type="button" className="btn sm ghost" onClick={() => setAll(true)}>
            {tr("Show everyone ({{n}})", { n: order.length })}
          </button>
        )}
        {plan.rule && (
          <p className="alert tip small">
            {tr(
              "By law this is a collective dismissal in {{cc}} ({{n}} of {{staff}} employees, counting recent cuts): {{days}} days pass between announcing it and anyone leaving. You can call it off until then.",
              { cc: tr(CNAME[plan.rule.cc] ?? plan.rule.cc), n: plan.rule.n, staff: plan.rule.staff, days: plan.rule.days },
            )}
          </p>
        )}
        <p className="tiny mute">{tr("Every open post closes, and your leads can't open new ones for three months.")}</p>
        <div className="row" style={{ gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
          {broke && <span className="small bad">{tr("The business can't pay that severance.")}</span>}
          <button type="button" className="btn" onClick={close}>
            {tr("Don't cut anyone")}
          </button>
          <button
            type="button"
            className={"btn " + (armed ? "danger" : "ghost")}
            disabled={!n || broke}
            onClick={() => {
              if (!armed) return setArmed(true);
              dispatch({ t: "layoff", ids, care });
              close();
            }}
          >
            {armed
              ? tr("Sure? This can't be undone")
              : plan.rule
                ? tr("Announce the cuts ({{n}})", { n })
                : tr("Let them go ({{n}})", { n })}
          </button>
        </div>
      </div>
    </CardModal>
  );
}

/** On Leadership: cuts to consider, cuts announced, or the mood after a round. */
export function CutsCard({ s, open }: { s: GameState; open: () => void }) {
  const w = s.layoffNotice,
    cuts = cutsDue(s),
    mood = Math.round(cuts.mood),
    back = Math.round(cuts.back),
    last = s.layoffs?.at(-1);
  if (w)
    return (
      <div className="card row between wrap" style={{ gap: 10 }}>
        <div>
          <b>{tr("Job cuts announced: {{n}} people", { n: w.ids.length })}</b>
          <div className="small mute">
            {tr("They leave in {{n}} days. Everyone's morale is held down by {{v0}} points while they wait.", {
              n: Math.max(0, w.due - s.day),
              v0: -mood,
            })}
          </div>
        </div>
        <button type="button" className="btn sm" onClick={() => dispatch({ t: "layoffCancel" })}>
          {tr("Call it off (morale {{v0}})", { v0: "+" + back })}
        </button>
      </div>
    );
  if (!cuts.due && !mood) return null;
  return (
    <div className="card row between wrap" style={{ gap: 10 }}>
      <div>
        <b>{mood ? tr("People remember the job cuts") : tr("Costs are above what the company earns")}</b>
        <div className="small mute">
          {mood && last
            ? tr("{{n}} people went {{d}} days ago. It still takes {{v0}} points off everyone's morale, less each week.", {
                n: last.n,
                d: s.day - last.d,
                v0: -mood,
              })
            : tr("More income or other cuts come first. Letting people go is the last resort: it hits morale hard.")}
        </div>
      </div>
      {cuts.due && (
        <button type="button" className="btn sm ghost" onClick={open}>
          {tr("Look at staff cuts")}
        </button>
      )}
    </div>
  );
}
