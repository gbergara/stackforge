import { tr, tx } from "../../i18n";
import { yearFrac } from "../../engine";
import { ERAS, TECHS, canResearch, groupL, isDone, purposeOf, rdRateAll, researchers, rdCandidates, techOf } from "../../engine/research";
import { roleOf } from "../../engine/data/people";
import type { StackGroup } from "../../engine/data/tech";
import { dispatch } from "../store";
import { Pill, Tabs, useDeepTab, type Props } from "../kit";
import { TechLogo } from "../TechLogo";

/** Research: study a technology before you build on it. */
export function Research({ s }: Props) {
  const [tab, setTab] = useDeepTab<"overview" | "tech">("resTab", "overview");
  const techGroups = [...new Set(TECHS.map((t) => t.g))] as StackGroup[];
  const [techGroup, setTechGroup] = useDeepTab<StackGroup>("resGroup", "backend");
  const R = s.research ?? { prog: {}, done: [] },
    now = yearFrac(s),
    who = researchers(s),
    act = s.people.flatMap((p) => p.activities.filter((x) => x.detail?.kind === "research" || x.detail?.kind === "innovation")),
    rate = act.length ? act.reduce((a, x) => a + (x.output ?? 0), 0) : rdRateAll(s) * (s.products.length ? 1 : 0);
  const cur = R.cur ? TECHS.find((t) => t.id === R.cur) : undefined,
    auto = R.auto !== false,
    time = R.time ?? 0,
    queue = (R.queue ?? []).map(techOf).filter((t) => !!t);
  const engs = s.people.filter((p) => p.founder || roleOf(p.role).d === "eng");
  const inUse = new Set(s.products.flatMap((p) => Object.entries(p.stack).map(([g, v]) => `${g}:${v}`)));
  const todo = TECHS.filter((t) => inUse.has(t.id) && canResearch(s, t) && t.id !== R.cur && !(R.queue ?? []).includes(t.id));
  const nextAuto = auto && !queue.length ? rdCandidates(s).find((t) => t.id !== R.cur) : undefined;
  const left = cur && rate > 0 ? Math.ceil((cur.cost - (R.prog[cur.id] ?? 0)) / rate) : 0;
  const leftL = left > 730 ? tr("≈ {{v0}} years left", { v0: (left / 365).toFixed(1) }) : tr("≈ {{left}} days left", { left });
  return (
    <div className="stack" style={{ gap: 14, width: "100%" }}>
      <div>
        <h1>{tr("Research")}</h1>
        <p className="mute small">{tr("Study a technology before you build on it.")}</p>
      </div>
      <Tabs
        tabs={[
          ["overview", tr("Overview")],
          ["tech", tr("Technologies")],
        ]}
        cur={tab}
        set={setTab}
      />
      {tab === "overview" && (
        <div className="resgrid">
          <div className="card stack" style={{ gap: 8 }}>
            <div className="cardh">
              <h3>{cur ? tr("Researching {{l}}", { l: cur.o.l }) : tr("Nothing being researched")}</h3>
              {cur && (
                <span className="mute small">
                  {tr("{{v0}} of {{cost}} points · {{v2}}", {
                    v0: Math.round(R.prog[cur.id] ?? 0),
                    cost: cur.cost,
                    v2: rate > 0 ? leftL : tr("nobody researching"),
                  })}
                </span>
              )}
            </div>
            {cur && (
              <div className="pbar" style={{ width: "100%" }}>
                <i style={{ width: `${Math.min(100, ((R.prog[cur.id] ?? 0) / cur.cost) * 100)}%`, background: "var(--cyan)" }} />
              </div>
            )}
            <div className="row small" style={{ gap: 8, flexWrap: "wrap" }}>
              <span className="mute">{tr("Innovation time")}</span>
              <div className="seg" role="group" aria-label={tr("Innovation time")}>
                {[0, 0.1, 0.2].map((v) => (
                  <button key={v} aria-pressed={time === v} onClick={() => dispatch({ t: "rdSettings", time: v })}>
                    {v ? `${v * 100}%` : tr("Off")}
                  </button>
                ))}
              </div>
              <span
                className="dim tiny"
                title={tr(
                  "3M's 15% rule (1948), Google's 20% time: every engineer spends this share of the week on research. Nobody has to be pulled off a product.",
                )}
              >
                {tr("every engineer, a share of the week")}
              </span>
            </div>
            <label className="row small" style={{ gap: 6 }}>
              <input type="checkbox" checked={auto} onChange={(e) => dispatch({ t: "rdSettings", auto: e.target.checked })} />{" "}
              {tr("Pick the next technology by itself when the queue is empty")}{" "}
              <span className="dim tiny">{tr("(what your products use first, then what's newest)")}</span>
            </label>
            <div className="small mute">
              {rate > 0
                ? tr("{{v0}} points a day", { v0: rate < 0.1 ? rate.toFixed(3) : rate.toFixed(2) })
                : !time && !who.length
                  ? tr("Turn on innovation time, or put someone on R&D full-time, to make progress.")
                  : !engs.length
                    ? tr("No engineers yet.")
                    : tr("Innovation time starts once your engineers build a product; or put someone on R&D full-time.")}
              {cur && rate > 0 && left > 365 ? tr(" · slow: more innovation time or a full-time researcher would help") : ""}
            </div>
            <details className="small">
              <summary className="mute">{tr("Full-time researchers ({{length}})", { length: who.length })}</summary>
              <div className="row" style={{ gap: 8, flexWrap: "wrap", marginTop: 6 }}>
                {engs.length ? (
                  engs.map((p) => (
                    <label key={p.id} className="row" style={{ gap: 4 }}>
                      <input type="checkbox" checked={!!p.rd} onChange={(e) => dispatch({ t: "setRd", id: p.id, on: e.target.checked })} />{" "}
                      {p.founder ? tr("You") : p.name.split(" ")[0]}{" "}
                      <span className="dim tiny">{tr("code {{v}}", { v: Math.round(p.sk[0]) })}</span>
                    </label>
                  ))
                ) : (
                  <span className="dim">{tr("no engineers yet")}</span>
                )}
              </div>
              <div className="dim tiny" style={{ marginTop: 4 }}>
                {tr("They do no product work. Deep coding skill counts most (points grow with skill²).")}
              </div>
            </details>
          </div>
          <div className="card stack" style={{ gap: 6 }}>
            <div className="cardh">
              <h3>{tr("Up next")}</h3>
              {todo.length > 0 && (
                <button className="btn sm" onClick={() => todo.forEach((t) => dispatch({ t: "rdQueue", id: t.id, op: "add" }))}>
                  {tr("Queue all {{length}} our products use", { length: todo.length })}
                </button>
              )}
            </div>
            {queue.length ? (
              queue.map((t, i) => (
                <div key={t.id} className="row between small">
                  <span>
                    {i + 1}. <b>{tx(t.o.l)}</b>{" "}
                    <span className="dim tiny">
                      {tr("{{v0}} · {{cost}} pts{{v2}}{{v3}}", {
                        v0: groupL(t.g),
                        cost: t.cost,
                        v2: inUse.has(t.id) ? tr(" · in use") : "",
                        v3: !canResearch(s, t) ? tr(" · from {{yr}}", { yr: t.o.yr }) : "",
                      })}
                    </span>
                  </span>
                  <span className="row" style={{ gap: 4 }}>
                    {i > 0 && (
                      <button
                        className="btn sm ghost"
                        title={tr("Move to the front")}
                        onClick={() => dispatch({ t: "rdQueue", id: t.id, op: "top" })}
                      >
                        ↑
                      </button>
                    )}
                    <button
                      className="btn sm ghost"
                      title={tr("Take off the queue")}
                      onClick={() => dispatch({ t: "rdQueue", id: t.id, op: "remove" })}
                    >
                      ✕
                    </button>
                  </span>
                </div>
              ))
            ) : (
              <span className="small mute">
                {nextAuto ? (
                  <>
                    {tr("Queue empty. Next, picked by itself:")} <b>{tx(nextAuto.o.l)}</b>
                    {inUse.has(nextAuto.id) ? tr(" (your products use it)") : ""}.
                  </>
                ) : auto ? (
                  tr("Queue empty and nothing else to research right now.")
                ) : (
                  tr("Queue empty: research stops after the current one.")
                )}
              </span>
            )}
            <div className="small stack" style={{ gap: 3, marginTop: 6 }}>
              <b>{tr("What research gives you")}</b>
              <span className="mute">
                {tr("· Products on researched technologies are built")} <b>{tr("4% faster per researched layer")}</b>{" "}
                {tr("(up to +20%) and ship")} <b>{tr("15% fewer hidden bugs")}</b> {tr("per layer.")}
              </span>
              <span className="mute">
                {tr("· Moving a product to a researched technology is")} <b>{tr("25% less work")}</b>.
              </span>
              <span className="mute">
                {tr("· Building on a technology in its first three years without research means")} <b>{tr("25% more bugs")}</b>
                {tr(": research lets you adopt it early and safely.")}
              </span>
            </div>
          </div>
        </div>
      )}
      {tab === "tech" && (
        <div className="stack subtabs" style={{ gap: 10 }}>
          <Tabs tabs={techGroups.map((g) => [g, tr(groupL(g))] as [StackGroup, string])} cur={techGroup} set={setTechGroup} />
          {ERAS.map(([era, y], i) => {
            const ts = TECHS.filter((t) => t.era === i && t.g === techGroup);
            if (!ts.length) return null;
            return (
              <div key={era} className="card stack" style={{ gap: 6 }}>
                <div className="cardh">
                  <h3>{era}</h3>
                  <span className="mute small">
                    {tr("from {{y}} · {{cost}} points each", { y, cost: TECHS.find((t) => t.era === i)!.cost })}
                  </span>
                </div>
                <div className="grid g3" style={{ gap: 8 }}>
                  {ts
                    .sort((a, b) => a.o.yr - b.o.yr)
                    .map((t) => {
                      const done = isDone(s, t.id),
                        can = canResearch(s, t),
                        fresh = now - t.o.yr < 3 && now >= t.o.yr,
                        p = R.prog[t.id] ?? 0;
                      return (
                        <div key={t.id} className={"gitem stack" + (!done && !can ? " faded" : "")} style={{ gap: 4 }}>
                          <div className="row between">
                            <span className="row" style={{ gap: 6, alignItems: "center", minWidth: 0 }}>
                              <TechLogo id={t.id} label={t.o.short} />
                              <b className="small">{tx(t.o.l)}</b>
                            </span>
                            {done ? (
                              <Pill k="good">{tr("researched")}</Pill>
                            ) : R.cur === t.id ? (
                              <Pill k="info">{tr("researching")}</Pill>
                            ) : !can ? (
                              <Pill>{tr("from {{v0}}", { v0: t.o.yr })}</Pill>
                            ) : fresh ? (
                              <Pill k="warn">{tr("bleeding edge")}</Pill>
                            ) : null}
                          </div>
                          <div className="dim tiny">
                            {tr(groupL(t.g))} · {t.o.yr}
                            {inUse.has(t.id) ? tr(" · used by your products") : ""}
                          </div>
                          <div className="mute tiny">{purposeOf(t)}</div>
                          {!done && R.cur !== t.id && (
                            <div className="row" style={{ gap: 4 }}>
                              {can && (
                                <button className="btn sm" onClick={() => dispatch({ t: "research", id: t.id })}>
                                  {p > 0 ? tr("Resume now ({{v0}}%)", { v0: Math.round((p / t.cost) * 100) }) : tr("Research now")}
                                </button>
                              )}
                              {(R.queue ?? []).includes(t.id) ? (
                                <button className="btn sm ghost" onClick={() => dispatch({ t: "rdQueue", id: t.id, op: "remove" })}>
                                  {tr("Queued #{{v0}} ✕", { v0: (R.queue ?? []).indexOf(t.id) + 1 })}
                                </button>
                              ) : (
                                <button className="btn sm ghost" onClick={() => dispatch({ t: "rdQueue", id: t.id, op: "add" })}>
                                  {tr("+ Queue")}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
