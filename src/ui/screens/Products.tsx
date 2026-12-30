import { HistoryEvent } from "../DealProducts";
import { ProductTeams } from "./ProductTeams";
import { LEGACY_CHURN, LEGACY_MAINT, LEGACY_NOTICE, legacyUsers } from "../../engine/oldVersion";
import { TestPill } from "../testPill";
import { GtmAdviceCard } from "../gtmAdviceCard";
import { IndustryLine, IndustryPick } from "../industryPick";
import { INDUSTRY, type IndustryId } from "../../engine/data/industries";
import { teamLabel } from "../../engine/teamNames";
import { TeamPicker } from "../TeamPicker";
import { activityLabel } from "../../engine/activity";
import { eraReadout } from "../../engine/eras";
import { SortableTable } from "../SortableTable";
import { tr, perLang, tx } from "../../i18n";
import { FocusRow } from "./Orgs";
import {
  opsEffort,
  opsNeedEffort,
  opsNeed,
  SLOS,
  availability,
  downHours,
  errorBudget,
  failRate,
  fmtH,
  mtbfDays,
  mttrMedian,
  opsCover,
  sloL,
  sloOf,
  ebPolicyOn,
  cfrOf,
  sreLevel,
  pages,
  ROTA_MIN,
  rota,
} from "../../engine/reliability";
import { rivalsIn } from "../../engine/rivals";
import { hashParam, openDeep, setHashParam, useDeepTab } from "../kit";
import { PrivacyCard, SecurityCard } from "../privacyCard";
import { MarketResearch, MarketView, StackAdvice } from "./MarketView";
import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { fmt$, fmtK, fmtMoney, fmtN, shortDate, year, type GameState, type Product } from "../../engine";
import { dateOf } from "../../engine/core";
import { oneOffSales, employerSS } from "../../engine/ledger";
import { saleValue } from "../../engine/sunset";
import { CATS, MODELS, MODEL_HOW, type CategoryId, type Model } from "../../engine/data/categories";
import {
  maxPrice,
  priceEffect,
  refPrice,
  adChurn,
  bestAdRate,
  launchEligible,
  ratingParts,
  salesQuota,
  seatMarket,
  stackOpt,
} from "../../engine/products";
import { confidence } from "../../engine/advice";
import { launchAdvice, launchCouncil, launchPathLabel } from "../../engine/launchAdvice";
import { migrationOptions, migrationSize, qualityWith, shipped } from "../../engine/migration";
import { needsDb, STACKS, type StackGroup, withDb } from "../../engine/data/tech";
import {
  NAME_A,
  NAME_B,
  THETA,
  deliveredValue,
  expectedFeatures,
  featurePct,
  stageLabel,
  ticketRate,
  verStr,
  hypeFactor,
} from "../../engine/products";
import { hostingOf } from "../../engine/ledger";
import { appStoreProduct, channelOf, hostBill, isOfflineProduct, perUserCost, productAnnualRevenue } from "../../engine/hosting";
import { supportNeed } from "../../engine/leadership";
import { peopleOn } from "../../engine/work";
import { Av, Bar, Chart, Kpi, Pill, Stars, Tabs, type Props } from "../kit";
import { dispatch } from "../store";

const GROUPS: [StackGroup, string][] = perLang(() => [
  ["backend", tr("Backend")],
  ["frontend", tr("Web frontend")],
  ["client", tr("Apps & platforms")],
  ["db", tr("Database")],
  ["host", tr("Hosting")],
]);

function Designer({ s, done }: { s: GameState; done: (id?: string) => void }) {
  const yr = year(s);
  const cats = (Object.keys(CATS) as CategoryId[]).filter((c) => CATS[c].from <= yr);
  const [cat, setCat] = useState<CategoryId>("saas");
  const [model, setModel] = useState<Model>("sub");
  const [ind, setInd] = useState<IndustryId | "">("");
  const pick0 = (g: StackGroup) =>
    (STACKS[g].find((o) => o.yr <= yr && (o.v === "php" || o.v === "ssr" || o.v === "none" || o.v === "mysql" || o.v === "shared")) ??
      STACKS[g].find((o) => o.yr <= yr))!.v;
  const [stack, setStack] = useState<Record<StackGroup, string>>({
    backend: pick0("backend"),
    frontend: pick0("frontend"),
    client: pick0("client"),
    db: pick0("db"),
    host: pick0("host"),
  });
  const [feats, setFeats] = useState<string[]>(CATS.saas.features.slice(0, 2));
  const [name, setName] = useState("");
  const [team, setTeam] = useState(s.teams[0]?.id ?? "");
  useEffect(() => {
    setFeats(CATS[cat].features.slice(0, 2));
  }, [cat]);
  const chosen = GROUPS.map(([g]) => STACKS[g].find((o) => o.v === stack[g])!).filter((o) => o && o.v !== "none");
  const avg = (k: "sp" | "pf" | "rl" | "pool") => chosen.reduce((a, o) => a + o[k], 0) / Math.max(1, chosen.length);
  const crew =
    s.teams
      .find((t) => t.id === team)
      ?.members.map((id) => s.people.find((p) => p.id === id)!)
      .filter(Boolean) ?? [];
  const gaps = chosen.filter((o) => !crew.some((p) => p.techs.includes(o.skill)));
  const need = CATS[cat].need;
  const needErr = need && !need.any.includes(stack[need.group]) ? tr(need.msg) : "";
  const preview = {
    stack: stack as Product["stack"],
    users: 0,
    cat,
    model,
    features: feats.map((name) => ({ id: name, name, status: "done" as const, origin: "mvp" as const, votes: 0 })),
  };
  const host = hostBill(preview, year(s)).total;
  const previewAppStore = appStoreProduct(preview, year(s));
  const previewOffline = isOfflineProduct(preview);
  const bars: [string, number, string][] = [
    [tr("Dev speed"), avg("sp") * 10 - feats.length * 4 - gaps.length * 6, "var(--info)"],
    [tr("Performance"), avg("pf") * 10, "var(--violet)"],
    [tr("Reliability"), avg("rl") * 10, "var(--good)"],
    [tr("Hiring pool"), avg("pool") * 10, "var(--warn)"],
  ];
  const [step, setStep] = useState<"idea" | "stack" | "model">("idea");
  const suggest = () => setName(NAME_A[Math.floor(Math.random() * NAME_A.length)] + NAME_B[Math.floor(Math.random() * NAME_B.length)]);
  return (
    <div className="grid" style={{ gridTemplateColumns: "minmax(0, 1.6fr) minmax(0, 1fr)", alignItems: "start" }}>
      <div className="stack" style={{ gap: 12 }}>
        <Tabs
          tabs={[
            ["idea", tr("1 · Idea & features")],
            ["stack", tr("2 · Tech stack")],
            ["model", tr("3 · Business model")],
          ]}
          cur={step}
          set={setStep}
        />
        {step === "idea" && (
          <>
            <MarketResearch
              s={s}
              cat={cat}
              pick={(c, m) => {
                setCat(c);
                setModel(m);
              }}
            />
            <div className="card">
              <h3>{tr("What are you building?")}</h3>
              <div className="row">
                {cats.map((c) => (
                  <button key={c} className="chip" aria-pressed={cat === c} onClick={() => setCat(c)}>
                    {tr(CATS[c].l)}
                    <span className="yr">{CATS[c].b2b ? "B2B" : tr("consumers")}</span>
                  </button>
                ))}
              </div>
              <p className="mute small" style={{ marginTop: 8 }}>
                {tr("Market of about {{v0}} {{v1}} · churn {{v2}}%/month · hype now ×{{v3}}", {
                  v0: fmtN(CATS[cat].M),
                  v1: CATS[cat].b2b ? tr("businesses") : tr("consumers"),
                  v2: Math.round(CATS[cat].churn * 100),
                  v3: hypeFactor(s, cat).toFixed(2),
                })}
              </p>
            </div>
            <div className="card">
              <h3>
                {tr("MVP features")} <span className="mute small">{tr("pick up to 3: every feature delays the beta")}</span>
              </h3>
              <div className="row">
                {CATS[cat].features.map((f) => (
                  <button
                    key={f}
                    className="chip"
                    aria-pressed={feats.includes(f)}
                    onClick={() => setFeats(feats.includes(f) ? feats.filter((x) => x !== f) : feats.length < 3 ? [...feats, f] : feats)}
                  >
                    {tx(f)}
                  </button>
                ))}
              </div>
            </div>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button className="btn" onClick={() => setStep("stack")}>
                {tr("Next: tech stack ›")}
              </button>
            </div>
          </>
        )}
        {step === "stack" && (
          <>
            <StackAdvice s={s} cat={cat} team={team} apply={(st) => setStack(withDb({ ...stack, ...st } as typeof stack))} />
            <div className="card">
              <h3>
                {tr("Tech stack")} <span className="mute small">{tr("only what exists in {{yr}}", { yr })}</span>
              </h3>
              <p className="small">{eraReadout(s, stack)}</p>
              <div className="stack">
                {GROUPS.map(([g, l]) => (
                  <div key={g}>
                    <div className="lbl" style={{ marginBottom: 6 }}>
                      {l}
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      {STACKS[g].map((o) => {
                        const lock = o.yr > yr,
                          server = g === "db" && o.v === "none" && needsDb(stack);
                        return (
                          <button
                            key={o.v}
                            className="chip"
                            disabled={lock || server}
                            aria-pressed={stack[g] === o.v}
                            title={lock ? tr("Doesn't exist until {{yr}}", { yr: o.yr }) : tx(o.note)}
                            onClick={() => setStack(withDb({ ...stack, [g]: o.v }))}
                          >
                            {tx(o.l)}
                            {o.yr ? <span className="yr">{o.yr}</span> : null}
                          </button>
                        );
                      })}
                    </div>
                    {g === "db" && needsDb(stack) && (
                      <p className="mute small" style={{ margin: "4px 0 0" }}>
                        {tr("A product with a backend needs a database. Choose None as the backend to keep the data in local files.")}
                      </p>
                    )}
                  </div>
                ))}
              </div>
              <div className="stack small mute" style={{ marginTop: 10, gap: 3 }}>
                {chosen.map((o) => (
                  <div key={o.v}>
                    <b style={{ color: "var(--ink)" }}>{tx(o.l)}.</b> {tx(o.note)}
                  </div>
                ))}
              </div>
            </div>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button className="btn" onClick={() => setStep("model")}>
                {tr("Next: business model ›")}
              </button>
            </div>
          </>
        )}
        {step === "model" && (
          <>
            <div className="card">
              <h3>{tr("Business model")}</h3>
              <div className="row">
                {(Object.keys(MODELS) as Model[]).map((m) => (
                  <button key={m} className="chip" aria-pressed={model === m} onClick={() => setModel(m)}>
                    {tr(MODELS[m].l)}
                  </button>
                ))}
              </div>
              <p className="mute small" style={{ marginTop: 8 }}>
                {tr(MODELS[model].note)}
              </p>
              <div className="grid g2" style={{ marginTop: 10 }}>
                <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                  {MODEL_HOW[model].how.map((h) => (
                    <li key={h}>{tr(h)}</li>
                  ))}
                </ul>
                <div className="stack small" style={{ gap: 6 }}>
                  <span>
                    <b className="good">{tr("Good:")}</b> {tr(MODEL_HOW[model].good)}
                  </span>
                  <span>
                    <b className="bad">{tr("Watch out:")}</b> {tr(MODEL_HOW[model].bad)}
                  </span>
                  <span className="mute">
                    {tr("Starting price {{v0}}{{v1}} · growth reach ×{{reach}}", {
                      v0: fmt$(
                        MODELS[model].price *
                          (CATS[cat].b2b && model !== "ads" ? 1.5 : 1) *
                          (CATS[cat].b2b && ind && model !== "ads" ? INDUSTRY[ind].value : 1),
                      ),
                      v1: model === "ads" ? tr(" per user a month") : model === "once" ? tr(" per licence") : tr(" a month"),
                      reach: MODEL_HOW[model].reach,
                    })}
                  </span>
                </div>
              </div>
              <SortableTable className="table small" style={{ marginTop: 10 }}>
                <thead>
                  <tr>
                    <th>{tr("Model")}</th>
                    <th className="r">{tr("Who pays")}</th>
                    <th className="r">{tr("Growth")}</th>
                    <th>{tr("Revenue")}</th>
                  </tr>
                </thead>
                <tbody>
                  {(Object.keys(MODELS) as Model[]).map((m) => (
                    <tr key={m} style={m === model ? { background: "var(--panel2)" } : undefined}>
                      <td>{tr(MODELS[m].l)}</td>
                      <td className="r num">{m === "ads" ? tr("everyone (ads)") : `${Math.round(MODELS[m].conv * 100)}%`}</td>
                      <td className="r num">×{MODEL_HOW[m].reach}</td>
                      <td className="mute">{m === "once" ? tr("once per buyer") : tr("every month")}</td>
                    </tr>
                  ))}
                </tbody>
              </SortableTable>
            </div>
          </>
        )}
      </div>
      <div className="card stack" style={{ position: "sticky", top: 0 }}>
        <h3>{tr("Your product")}</h3>
        <div className="field">
          <label htmlFor="pname">{tr("Name")}</label>
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <input
              id="pname"
              type="text"
              value={name}
              maxLength={24}
              onChange={(e) => setName(e.target.value)}
              placeholder={tr("Name it")}
            />
            <button className="btn" onClick={suggest}>
              {tr("Suggest")}
            </button>
          </div>
        </div>
        {CATS[cat].b2b && <IndustryPick id="pind" value={ind} onChange={setInd} />}
        <div className="field">
          <label htmlFor="pteam">{tr("Built by")}</label>
          <TeamPicker s={s} id="pteam" label={tr("Built by")} value={team} onChange={setTeam} noneLabel={tr("Nobody yet")} />
        </div>
        {bars.map(([l, v, c]) => (
          <div key={l} className="hbar">
            <span className="mute">{l}</span>
            <Bar v={v} c={c} />
            <span className="num r">{Math.round(Math.max(0, Math.min(100, v)))}</span>
          </div>
        ))}
        <div className="small">
          <span className="mute">{tr("Hosting:")}</span> <span className="num">{tr("{{v0}}/mo", { v0: fmt$(host) })}</span>{" "}
          {previewAppStore
            ? tr("distributed by app stores, no servers")
            : previewOffline
              ? tr("downloads and updates only")
              : tr("+ more as users grow")}
        </div>
        {gaps.length > 0 && (
          <div className="small warn">
            {tr("Nobody on the team knows")} {gaps.map((g) => g.skill).join(", ")}
            {tr(": work on it is slower until they learn.")}
          </div>
        )}
        {needErr && <div className="small bad">{needErr}</div>}
        <button
          className="btn primary"
          disabled={!!needErr || !name.trim() || !feats.length}
          onClick={() => {
            const before = s.products.length;
            dispatch({ t: "newProduct", name, cat, model, stack, features: feats, team, industry: CATS[cat].b2b && ind ? ind : undefined });
            if (s.products.length > before) done(s.products[s.products.length - 1].id);
          }}
        >
          {tr("Start building")}
        </button>
        <button className="btn ghost" onClick={() => done()}>
          {tr("Cancel")}
        </button>
      </div>
    </div>
  );
}

type PTab = "now" | "teams" | "backlog" | "rating" | "quality" | "reliability" | "security" | "market" | "sales" | "history";
function Detail({ s, p, go }: { s: GameState; p: Product; go: Props["go"] }) {
  const [selectedTab, setTab] = useDeepTab<PTab>("prodtab", "now");
  const navId = useId();
  const launch = launchAdvice(s, p);
  const [allChanges, setAllChanges] = useState(false);
  const lam = ticketRate(p),
    wait = p.fx.backlog / Math.max(0.1, lam);
  const crew = peopleOn(s, { kind: "product", id: p.id });
  const wip = p.features.find((f) => f.status === "wip");
  const todo = p.features.filter((f) => f.status === "todo").sort((a, b) => b.votes - a.votes);
  const done = p.features.filter((f) => f.status === "done").sort((a, b) => (b.shipped ?? 0) - (a.shipped ?? 0));
  const effort = (k: "marketing" | "sales" | "support" | "ops") => crew.filter((c) => c.a.detail?.kind === k);
  const sections: [PTab, string][] = [
    ["now", tr("Work")],
    ["teams", tr("Teams")],
    ["backlog", tr("Backlog ({{length}})", { length: todo.length })],
    ["rating", tr("Rating")],
    ["quality", p.mig ? tr("Tech · moving") : tr("Tech")],
    ["reliability", tr("Reliability")],
    ["security", tr("Security")],
    ["market", tr("Market & rivals{{v0}}", { v0: rivalsIn(s, p.cat).length ? ` (${rivalsIn(s, p.cat).length})` : "" })],
    ["sales", tr("Sales & marketing")],
    ["history", tr("History")],
  ];
  const tab = sections.some(([id]) => id === selectedTab) ? selectedTab : "now";
  const groups: { id: string; label: string; subs: PTab[] }[] = [
    { id: "build", label: tr("Build"), subs: ["now", "backlog"] },
    { id: "quality", label: tr("Quality"), subs: ["rating", "quality", "reliability", "security"] },
    { id: "market", label: tr("Market"), subs: ["market", "sales"] },
    { id: "teams", label: tr("Teams"), subs: ["teams"] },
    { id: "history", label: tr("History"), subs: ["history"] },
  ];
  const group = groups.find((g) => g.subs.includes(tab)) ?? groups[0];
  const pickGroup = (id: string) => {
    if (id === group.id) return;
    const next = groups.find((g) => g.id === id);
    if (next) setTab(next.subs[0]);
  };
  const labelOf = (id: PTab) => sections.find(([k]) => k === id)?.[1] ?? id;
  const cycle = (
    e: KeyboardEvent<HTMLButtonElement>,
    index: number,
    ids: readonly string[],
    pick: (id: string) => void,
    prefix: string,
  ) => {
    let next: number;
    switch (e.key) {
      case "ArrowLeft":
        next = (index + ids.length - 1) % ids.length;
        break;
      case "ArrowRight":
        next = (index + 1) % ids.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = ids.length - 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    pick(ids[next]);
    document.getElementById(`${prefix}${ids[next]}`)?.focus();
  };
  const header = (
    <>
      <div className="card product-head">
        <div className="row between">
          <div className="who">
            <div className="picon" style={{ background: p.color + "33", color: p.color }}>
              {p.name[0]}
            </div>
            <div>
              <h2>
                {tx(p.name)} <span className="num mute small">{verStr(p)}</span>
              </h2>
              <p className="mute small">
                {tr(CATS[p.cat].l)} · {tr(MODELS[p.model].l)} · {Object.values(p.tech).filter(Boolean).join(" · ")}
              </p>
              {CATS[p.cat].b2b && <IndustryLine s={s} p={p} />}
            </div>
          </div>
          <div className="row">
            <Pill k={p.stage === "live" ? "good" : p.stage === "beta" ? "info" : ""}>{stageLabel(p)}</Pill>
            {launchEligible(p) && launch?.next !== "launch" && (
              <button className="btn primary" onClick={() => dispatch({ t: "launch", id: p.id })}>
                {tr("Launch 1.0")}
              </button>
            )}
            {!p.closing && (
              <button
                className="btn sm ghost"
                onClick={() => dispatch({ t: "freeze", id: p.id, on: p.frozen == null })}
                title={
                  p.frozen == null ? tr("Stop all engineering and design work on it; it stays live") : tr("Let the team develop it again")
                }
              >
                {p.frozen == null ? tr("❄ Freeze development") : tr("Unfreeze")}
              </button>
            )}
            <EndOf s={s} p={p} />
          </div>
        </div>
        {p.frozen != null && (
          <div className="alert tip" style={{ marginTop: 10 }}>
            <div>
              <b>{tr("❄ Development frozen since {{v0}}", { v0: shortDate(s, p.frozen) })}</b>
              <p>
                {tr(
                  "No engineering or design time goes into it: no new features, bug fixes or refactoring, so bugs pile up and rivals may pull ahead. {{v0}}",
                  {
                    v0:
                      p.stage === "dev"
                        ? tr("The build is paused.")
                        : tr("It stays live: ops keep it running, support answers tickets, sales and marketing go on."),
                  },
                )}
              </p>
            </div>
            <button className="btn sm" onClick={() => dispatch({ t: "freeze", id: p.id, on: false })}>
              {tr("Unfreeze")}
            </button>
          </div>
        )}
        {p.closing && (
          <div className="alert bad" style={{ marginTop: 10 }}>
            <div>
              <b>{tr("Shutting down on {{v0}}", { v0: shortDate(s, p.closing) })}</b>
              <p>{tr("Users are leaving; it goes offline then, hosting stops and the team is freed.")}</p>
            </div>
          </div>
        )}
        {p.sale && (
          <div className="alert tip" style={{ marginTop: 10 }}>
            <div>
              <b>{tr("For sale")}</b>
              <p>
                {tr("A broker is looking for buyers. An offer should arrive by {{v0}}; you can still say no.", {
                  v0: shortDate(s, p.sale),
                })}
              </p>
            </div>
          </div>
        )}
      </div>
      {launch && (
        <section className="card stack">
          <div className="cardh">
            <h3>{tr("Launch readiness")}</h3>
            {launch.by && launch.skill != null && (
              <span className="small mute">
                {tr("{{name}} recommends ({{conf}})", { name: launch.by.name, conf: tr(confidence(launch.skill)) })}
              </span>
            )}
          </div>
          <p className="small">{launch.why}</p>
          <div>
            <button
              className={launch.next === "launch" ? "btn primary" : "btn"}
              onClick={() => ("act" in launch.play ? dispatch(launch.play.act) : setTab(launch.play.tab))}
            >
              {launch.play.l}
            </button>
          </div>
        </section>
      )}
      {p.stage === "beta" &&
        (() => {
          const council = launchCouncil(s, p);
          if (!council) return null;
          return (
            <section className="card stack" data-launch-council="">
              <div className="cardh">
                <h3>{tr("Launch council")}</h3>
                <span className="small mute">
                  {tr("Council leans: {{path}} · {{agree}}/{{total}} agree", {
                    path: launchPathLabel(council.path),
                    agree: council.agree,
                    total: council.total,
                  })}
                </span>
              </div>
              <div className="small">
                <b>{council.conflict ? tr("There is disagreement.") : tr("The advisers agree.")}</b> {council.ceoNote}
              </div>
              <div className="grid g2">
                {council.voices.map((v) => (
                  <div key={v.domain} className="gitem stack" style={{ gap: 3 }}>
                    <div className="row between" style={{ gap: 6, flexWrap: "wrap" }}>
                      <b>
                        {v.seat}
                        {v.who ? ` · ${v.you ? tr("You") : tx(v.who.name)}` : ""}
                      </b>
                      <Pill k={v.confidence === "confident" ? "good" : v.confidence === "a hunch" ? "warn" : ""}>{tr(v.confidence)}</Pill>
                    </div>
                    <span className="small">
                      <b>{launchPathLabel(v.path)}</b> — {v.why}
                    </span>
                  </div>
                ))}
              </div>
              {council.missing.length > 0 && (
                <span className="tiny mute">
                  {tr("No adviser for: {{list}} (missing seats still get a default view).", { list: council.missing.join(", ") })}
                </span>
              )}
              <div className="stack" style={{ gap: 6 }}>
                <b className="small">{tr("Choose a path")}</b>
                <div className="grid g2">
                  {council.choices.map((c) => (
                    <div
                      key={c.path}
                      className="gitem stack"
                      style={{ gap: 4, borderColor: c.path === council.path ? "var(--acc)" : undefined }}
                    >
                      <div className="row between" style={{ gap: 6, flexWrap: "wrap" }}>
                        <b>{c.label}</b>
                        {c.path === council.path && <Pill k="acc">{tr("Recommended")}</Pill>}
                      </div>
                      <span className="tiny mute">{c.tradeoff}</span>
                      <div>
                        <button
                          type="button"
                          className={"btn sm" + (c.path === council.path ? " primary" : "")}
                          onClick={() => ("act" in c.play ? dispatch(c.play.act) : setTab(c.play.tab))}
                        >
                          {c.play.l}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          );
        })()}
      <section className="card product-summary stack">
        <div className="cardh">
          <h3>{tr("Product summary")}</h3>
          <span className="small mute">
            {tr("{{users}} users · {{bugs}} open bugs · {{debt}}% technical debt", {
              users: fmtN(p.users),
              bugs: Math.round(p.bugs),
              debt: Math.round(p.debt),
            })}
          </span>
        </div>
        <div className="kpis">
          <Kpi
            l={tr("Users")}
            v={fmtN(p.users)}
            sub={
              p.stage === "dev"
                ? tr("not released")
                : p.model === "ads"
                  ? tr("free, funded by ads")
                  : tr("{{v0}} paying", { v0: fmtN(p.paying) })
            }
          />
          {p.model === "once" ? (
            <Kpi l={tr("Licence sales")} v={fmtK(p.revenue)} sub={tr("Since launch")} />
          ) : (
            (() => {
              const old = p.hist.length >= 5 ? p.hist[p.hist.length - 5].mrr : null,
                d = old != null ? p.mrr - old : null;
              return (
                <Kpi
                  l={p.model === "ads" ? tr("MRR (ads)") : tr("MRR")}
                  v={fmt$(Math.round(p.mrr))}
                  c={p.mrr > 0 ? "var(--good)" : undefined}
                  sub={
                    <>
                      {d != null && Math.abs(d) >= 1 ? (
                        <span className={d > 0 ? "good" : "bad"}>
                          {tr("{{v0}}{{v1}} in 4 weeks ·", { v0: d > 0 ? "+" : "−", v1: fmt$(Math.abs(Math.round(d))) })}{" "}
                        </span>
                      ) : null}
                      {tr("ARR {{v0}} · {{v1}}", {
                        v0: fmtK(p.mrr * 12),
                        v1: p.model === "ads" ? "ads" : `${fmtN(p.paying)} × ${fmt$(p.price)}`,
                      })}
                    </>
                  }
                />
              );
            })()
          )}
          <Kpi
            onClick={() => setTab("rating")}
            l={tr("Rating")}
            v={p.rating ? p.rating.toFixed(2) : "—"}
            sub={p.stage === "dev" ? tr("no reviews yet") : tr("today's reviews ≈ {{v0}}★", { v0: p.ratingNow.toFixed(1) })}
            c={p.rating && p.rating < 3 ? "var(--bad)" : undefined}
          />
          <Kpi
            l={tr("Open bugs")}
            v={Math.round(p.bugs)}
            sub={tr("{{v0}} not found yet", { v0: Math.round(p.latent) })}
            c={p.bugs > 20 ? "var(--bad)" : undefined}
          />
          <Kpi
            l={tr("Support wait")}
            v={p.stage === "dev" ? "—" : `${wait.toFixed(1)} d`}
            sub={tr("{{v0}} tickets/day in · {{v1}} answered", { v0: lam.toFixed(1), v1: (p.fx.ans ?? 0).toFixed(1) })}
            c={wait > 5 ? "var(--bad)" : wait > 2 ? "var(--warn)" : undefined}
          />
          <Kpi
            l={tr("Tech debt")}
            v={`${Math.round(p.debt)}%`}
            sub={tr("work {{v0}}% slower", { v0: Math.round((1 - Math.exp(-0.008 * p.debt)) * 100) })}
            c={p.debt > 45 ? "var(--warn)" : undefined}
          />
        </div>
        {p.stage !== "dev" &&
          (() => {
            const { now, parts } = ratingParts(s, p),
              d = now - (p.rating || now);
            const bad = parts.filter((x) => x.stars < -0.05).sort((x, y) => x.stars - y.stars)[0],
              good = parts.filter((x) => x.stars > 0.05).sort((x, y) => y.stars - x.stars)[0];
            const go2: Record<string, typeof tab> = {
              features: "backlog",
              quality: "quality",
              bugs: "now",
              support: "sales",
              outages: "reliability",
            };
            return (
              <div className={"alert " + (d < -0.15 ? "warn" : d > 0.15 ? "tip" : "")}>
                <div>
                  <b>
                    {d > 0.15
                      ? tr("Rating rising: today's reviews give {{v0}}★", { v0: now.toFixed(1) })
                      : d < -0.15
                        ? tr("Rating falling: today's reviews give {{v0}}★", { v0: now.toFixed(1) })
                        : tr("Rating steady around {{v0}}★", { v0: now.toFixed(1) })}
                  </b>
                  <p className="small">
                    {bad ? (
                      <>
                        {tr("Holding it back:")}{" "}
                        <span style={{ fontWeight: 600, color: "var(--text)" }}>
                          {PART[bad.k][0].toLowerCase()} ({bad.stars.toFixed(1)}★)
                        </span>
                        . {PART[bad.k][1]}
                      </>
                    ) : (
                      tr("Nothing is holding it back right now.")
                    )}
                    {good ? (
                      <> {tr("Helping: {{v0}} (+{{v1}}★).", { v0: PART[good.k][0].toLowerCase(), v1: good.stars.toFixed(1) })}</>
                    ) : null}
                  </p>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  {bad && (
                    <button className="btn sm" onClick={() => setTab(go2[bad.k])}>
                      {tr("Fix it")}
                    </button>
                  )}
                  <button className="btn sm ghost" onClick={() => setTab("rating")}>
                    {tr("What moves the rating")}
                  </button>
                </div>
              </div>
            );
          })()}
      </section>
    </>
  );
  const panel = (
    <>
      {tab === "teams" && <ProductTeams s={s} products={[p]} />}
      {tab === "now" && (
        <div className="grid g2">
          <div className="card">
            <div className="cardh">
              <h3>{wip ? tr("Building: {{name}}", { name: wip.name }) : tr("No feature in progress")}</h3>
              {wip && <span className="num mute">{Math.round(featurePct(p))}%</span>}
            </div>
            {p.tasks ? (
              <div className="stack" style={{ gap: 6 }}>
                {p.tasks.map((t) => (
                  <div key={t.id} className="task">
                    <span>
                      {t.kind}
                      {t.tech && <span className="dim"> · {t.tech}</span>}
                    </span>
                    <Bar v={(100 * t.done) / t.total} c={t.done >= t.total ? "var(--good)" : undefined} />
                    <span className="who2">
                      {t.done >= t.total ? (
                        <span className="dim tiny">{tr("Done")}</span>
                      ) : t.who.length ? (
                        t.who.map((id) => {
                          const x = s.people.find((q) => q.id === id);
                          return x ? <Av key={id} p={x} /> : null;
                        })
                      ) : (
                        <Pill k="warn" title={tr("Nobody on this product's teams can do this today")}>
                          {tr("Waiting")}
                        </Pill>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mute small">
                {todo.length
                  ? tr("Pick the next feature in the backlog, or turn on automatic picking.")
                  : tr("Users will ask for more. Meanwhile the team fixes bugs and pays down debt.")}
              </p>
            )}
            <FocusRow s={s} pid={p.id} />
            <h4 style={{ margin: "16px 0 8px" }}>
              {tr("Priorities")} <span className="mute small">{tr("how engineers split their time on {{name}}", { name: p.name })}</span>
            </h4>
            {(() => {
              const keys = ["features", "bugs", "debt", ...(p.mig ? ["mig"] : []), ...(p.stage !== "dev" ? ["ops"] : [])] as (
                | "features"
                | "bugs"
                | "debt"
                | "mig"
                | "ops"
              )[];
              // nothing to do in a bucket (no feature to build, no bugs, little debt): it gets 0% until there is
              const idle: Record<string, string | false> = {
                features: !(p.tasks ?? []).some((t) => t.done < t.total) && tr("nothing to build"),
                bugs: p.bugs < 0.5 && tr("no open bugs"),
                debt: p.debt <= 0.5 && tr("no tech debt"),
                mig: !p.mig?.tasks.some((t) => t.done < t.total) && tr("nothing to move"),
                ops: false,
              };
              const val = (k: string) =>
                  k === "mig" ? (p.priorities.mig ?? 0.5) : k === "ops" ? (p.priorities.ops ?? 0.08) : p.priorities[k as "features"],
                tot = keys.reduce((a, k) => a + (idle[k] ? 0 : val(k)), 0);
              const lbl = {
                features: tr("New features"),
                bugs: tr("Fixing bugs"),
                debt: tr("Refactoring"),
                mig: tr("Moving to {{v0}}", { v0: p.mig ? (tx(stackOpt(p.mig.g, p.mig.to)?.short) ?? "") : "" }),
                ops: tr("Keeping it running"),
              };
              return keys.map((k) => (
                <label key={k} className="hbar">
                  <span className={k === "mig" ? "" : "mute"}>{lbl[k]}</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={val(k) * 100}
                    style={idle[k] ? { opacity: 0.4 } : undefined}
                    title={idle[k] ? tr("0% now: {{v0}}. Your setting applies again when there's work.", { v0: idle[k] }) : undefined}
                    onChange={(e) => dispatch({ t: "priorities", id: p.id, [k]: +e.target.value / 100 })}
                    aria-label={lbl[k]}
                  />
                  <span className="num r" title={idle[k] || undefined}>
                    {idle[k] ? <span className="dim">0%</span> : `${Math.round((100 * val(k)) / Math.max(0.01, tot))}%`}
                  </span>
                </label>
              ));
            })()}
            {(() => {
              const all = !(p.tasks ?? []).some((t) => t.done < t.total) && p.bugs < 0.5 && p.debt <= 0.5 && !p.mig;
              return all && p.stage !== "dev" ? (
                <span className="dim tiny">{tr("Nothing to build, fix or move: the engineers help with support and operations.")}</span>
              ) : null;
            })()}
            {p.stage !== "dev" && (
              <span className="dim tiny">
                {tr(
                  "“Keeping it running”: watching the servers and fixing outages. Engineers without ops skills do it more slowly, so outages last longer and come more often than with an ops engineer.",
                )}
              </span>
            )}
            {p.mig && (
              <span className="dim tiny">
                {tr(
                  "Raise “{{v0}}” to finish the move sooner: features slow down meanwhile. Only engineers who can do the move's tasks work on it.",
                  { v0: tr("Moving to {{short}}", { short: tx(stackOpt(p.mig.g, p.mig.to)?.short) ?? "" }) },
                )}
              </span>
            )}
          </div>
          <div className="card">
            <div className="cardh">
              <h3>{tr("People on it today")}</h3>
              <button className="btn sm ghost" onClick={() => go("team")}>
                {tr("Teams")}
              </button>
            </div>
            {crew.length ? (
              <div className="product-people">
                {crew.map(({ p: x, a }, i) => {
                  const team = s.teams.find((t) => t.members.includes(x.id));
                  return (
                    <div key={i} className="product-person small">
                      <Av p={x} />
                      <span>
                        {x.founder ? tr("You") : x.name}
                        {team ? <span className="mute"> · {teamLabel(team)}</span> : null}
                        <div className="dim tiny">{activityLabel(a, true)}</div>
                      </span>
                      <span className="num dim">{Math.round(a.share * 100)}%</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="empty">{tr("No activity recorded today for {{name}}.", { name: p.name })}</div>
            )}
          </div>
        </div>
      )}
      {tab === "backlog" && (
        <div className="card">
          <div className="cardh">
            <h3>{tr("Backlog")}</h3>
            <label className="row small">
              <input type="checkbox" checked={p.autoPick} onChange={(e) => dispatch({ t: "autoPick", id: p.id, v: e.target.checked })} />
              {tr("Build the most-wanted next")}
            </label>
          </div>
          <div className="scroll">
            <SortableTable className="table">
              <thead>
                <tr>
                  <th>{tr("Feature")}</th>
                  <th>{tr("Source")}</th>
                  <th className="r">{tr("Votes")}</th>
                  <th>{tr("Tested")}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {wip && (
                  <tr>
                    <td>
                      <b>{tx(wip.name)}</b>
                    </td>
                    <td>
                      <Pill k="info">{tr("In progress")}</Pill>
                    </td>
                    <td className="r num">{wip.votes}</td>
                    <td>
                      <TestPill s={s} f={wip} />
                    </td>
                    <td></td>
                  </tr>
                )}
                {todo.map((f) => (
                  <tr key={f.id}>
                    <td>{tx(f.name)}</td>
                    <td>
                      {f.origin === "request" ? (
                        <Pill k="acc">{tr("User request")}</Pill>
                      ) : f.origin === "mvp" ? (
                        <Pill>{tr("MVP")}</Pill>
                      ) : f.origin === "compliance" ? (
                        <Pill k="warn">{tr("Required by law")}</Pill>
                      ) : (
                        <Pill>{tr("Planned")}</Pill>
                      )}
                    </td>
                    <td className="r num">{f.votes}</td>
                    <td>
                      <TestPill s={s} f={f} />
                    </td>
                    <td className="r">
                      <button className="btn sm" onClick={() => dispatch({ t: "pickFeature", id: p.id, feature: f.id })}>
                        {tr("Build next")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </SortableTable>
          </div>
          <p className="mute small" style={{ marginTop: 10 }}>
            {tr(
              "Value delivered {{v0}} vs. what the market expects {{v1}}. Expectations rise every year and new features stop delighting over time, so a product that stops shipping loses its rating.",
              { v0: deliveredValue(s, p).toFixed(1), v1: expectedFeatures(s, p).toFixed(1) },
            )}
          </p>
        </div>
      )}
      {(tab === "sales" || tab === "history") && !CATS[p.cat].b2b && <Sponsorships s={s} p={p} />}
      {tab === "market" && <MarketView s={s} p={p} />}
      {(tab === "market" || tab === "sales") && (
        <div className="grid g2">
          {tab === "sales" && (
            <div className="card stack">
              <h3>{tr("Go-to-market today")}</h3>
              {(
                [
                  [tr("Marketing"), "marketing", tr("new-user rate ×{{v0}}", { v0: p.fx.p.toFixed(2) })],
                  [
                    tr("Sales"),
                    "sales",
                    // [#224] whole sentences: business accounts or sponsorships, one deal or many
                    CATS[p.cat].b2b
                      ? p.deals === 1
                        ? tr("paid conversion ×{{conv}} · 1 deal so far · ≈ {{rate}} a month now (business accounts)", {
                            conv: p.fx.conv.toFixed(2),
                            rate: ((p.fx.deals ?? 0) * 30).toFixed(1),
                          })
                        : tr("paid conversion ×{{conv}} · {{deals}} deals so far · ≈ {{rate}} a month now (business accounts)", {
                            conv: p.fx.conv.toFixed(2),
                            deals: p.deals,
                            rate: ((p.fx.deals ?? 0) * 30).toFixed(1),
                          })
                      : p.deals === 1
                        ? tr("paid conversion ×{{conv}} · 1 deal so far · ≈ {{rate}} a month now (sponsorships)", {
                            conv: p.fx.conv.toFixed(2),
                            rate: ((p.fx.deals ?? 0) * 30).toFixed(1),
                          })
                        : tr("paid conversion ×{{conv}} · {{deals}} deals so far · ≈ {{rate}} a month now (sponsorships)", {
                            conv: p.fx.conv.toFixed(2),
                            deals: p.deals,
                            rate: ((p.fx.deals ?? 0) * 30).toFixed(1),
                          }),
                  ],
                  [
                    tr("Support"),
                    "support",
                    p.stage !== "dev" && lam > 0.3
                      ? (() => {
                          const need = Math.max(1, Math.round(supportNeed(p) * 10) / 10),
                            v = { need, wait: wait.toFixed(1), churn: p.fx.churn.toFixed(2) };
                          return need === 1
                            ? tr("needs ≈ 1 full-time person · wait {{wait}} days · churn ×{{churn}}", v)
                            : tr("needs ≈ {{need}} full-time people · wait {{wait}} days · churn ×{{churn}}", v);
                        })()
                      : tr("wait {{wait}} days · churn ×{{churn}}", { wait: wait.toFixed(1), churn: p.fx.churn.toFixed(2) }),
                  ],
                  [tr("Operations"), "ops", tr("uptime {{v0}}%", { v0: (p.uptime * 100).toFixed(1) })],
                ] as const
              ).map(([l, k, fx]) => (
                <div key={k} className="row between" style={{ borderBottom: "1px solid var(--line)", paddingBottom: 8 }}>
                  <div>
                    <b>{l}</b>
                    <div className="mute small">{fx}</div>
                  </div>
                  <div className="row" style={{ gap: 4 }}>
                    {effort(k).length ? (
                      effort(k).map(({ p: x }, i) => <Av key={i} p={x} />)
                    ) : (
                      <Pill k={p.stage === "dev" ? "" : "warn"}>{tr("Nobody")}</Pill>
                    )}
                  </div>
                </div>
              ))}
              <p className="mute small">
                {tr(
                  "Marketing and sales people never write code: their time on this product becomes effort here. Support answers {{v0}} tickets a day; {{v1}}% of waiting customers give up each day.",
                  { v0: Math.round(lam * 10) / 10, v1: Math.round(THETA * 100) },
                )}
              </p>
              {CATS[p.cat].b2b && p.stage === "live" && (
                <p className="mute small">
                  {tr(
                    "Business deals: this market has room for about {{size}} seats and your products there have {{sold}}, so deals get rarer as it fills up. Dearer contracts are fewer too: a salesperson signs about {{quota}} a year at most.",
                    {
                      size: fmtN(Math.round(seatMarket(s, p).size)),
                      sold: fmtN(Math.round(seatMarket(s, p).sold)),
                      quota: fmt$(salesQuota(s)),
                    },
                  )}
                </p>
              )}
            </div>
          )}
          {tab === "sales" && <GtmAdviceCard s={s} p={p} />}
          {tab === "market" && (
            <div className="card stack">
              <h3>{tr("Pricing and costs")}</h3>
              {p.press && (
                <div className={"alert " + (p.press.score >= 6.5 ? "tip" : p.press.score < 5 ? "bad" : "warn")}>
                  <div>
                    <b>
                      {tx(p.press.outlet)}: {p.press.score}/10
                    </b>
                    <p>
                      “{tx(p.press.quote)}”{" "}
                      {s.day - p.press.day < 30
                        ? tr("New users ×{{v0}} for another {{v1}} days.", {
                            v0: (1 + p.press.boost * (1 - (s.day - p.press.day) / 30)).toFixed(2),
                            v1: 30 - (s.day - p.press.day),
                          })
                        : ""}
                    </p>
                  </div>
                </div>
              )}
              <label className="field">
                <span className="lbl">
                  {tr("Price per {{v0}}", {
                    v0: p.model === "once" ? tr("licence") : p.model === "ads" ? tr("user per month (ad revenue)") : tr("month"),
                  })}
                </span>
                <input
                  key={p.id + ":" + p.price}
                  type="number"
                  min={0.1}
                  max={maxPrice(p)}
                  step={p.model === "ads" ? 0.05 : 0.5}
                  defaultValue={p.price}
                  onBlur={(e) => dispatch({ t: "price", id: p.id, price: +e.target.value })}
                />
              </label>
              <div className="row between small">
                <span className="mute">{p.model === "ads" ? tr("Ad load vs normal") : tr("Price vs market")}</span>
                <span className="num">
                  {p.model === "ads"
                    ? tr("normal rate {{v0}}/user · yours ×{{v1}} · churn ×{{v2}}", {
                        v0: fmt$2(refPrice(p)),
                        v1: (p.price / refPrice(p)).toFixed(2),
                        v2: adChurn(p).toFixed(2),
                      })
                    : tr("market expects {{v0}} · buyers ×{{v1}}", { v0: fmt$(refPrice(p)), v1: priceEffect(p).toFixed(2) })}
                </span>
              </div>
              {p.model === "ads" && Math.abs(p.price - bestAdRate(p)) > 0.01 && (
                <div className="row between small">
                  <span className="mute">
                    {tr("Best long-run ad rate ≈")} <b className="num">{fmt$2(bestAdRate(p))}</b>
                    {tr("/user")}
                    {p.price > bestAdRate(p)
                      ? tr(": fewer ads, users stay longer, more earned over their stay")
                      : tr(": more ads would earn more per user")}
                  </span>
                  <button className="btn sm" onClick={() => dispatch({ t: "price", id: p.id, price: bestAdRate(p) })}>
                    {tr("Set {{v0}}", { v0: fmt$2(bestAdRate(p)) })}
                  </button>
                </div>
              )}
              <div className="row between small">
                <span className="mute">{tr("Hosting")}</span>
                <span className="num">{tr("{{v0}}/mo", { v0: fmt$(hostingOf(p, s)) })}</span>
              </div>
              {(() => {
                const yr = year(s) + dateOf(s).getMonth() / 12,
                  ch = channelOf(p, yr, productAnnualRevenue(s, p)),
                  fee = p.mrr > 0 ? p.mrr * ch.feeRate : 0;
                return fee > 0 ? (
                  <div className="row between small">
                    <span className="mute">{tr("Store and platform fees")}</span>
                    <span className="num">−{tr("{{v0}}/mo", { v0: fmt$(fee) })}</span>
                  </div>
                ) : null;
              })()}
              {p.model === "ads" &&
                (() => {
                  const yr = year(s) + dateOf(s).getMonth() / 12,
                    pu = perUserCost(p, yr),
                    fixed = hostBill({ ...p, users: 0 }, yr).total,
                    per = p.price - pu,
                    cost = teamCostOf(s, p.id) + fixed,
                    be = per > 0 ? cost / per : Infinity;
                  return (
                    <div
                      className="row between small"
                      title={tr(
                        "Each active user brings {{v0}} a month and costs about {{v1}} in hosting; the team on this product and the base hosting cost {{v2}} a month. Sponsorships sold by sales come on top.",
                        { v0: fmt$2(p.price), v1: fmt$2(pu), v2: fmt$(cost) },
                      )}
                    >
                      <span className="mute">{tr("Break-even")}</span>
                      <span className={"num " + (p.users >= be ? "good" : "warn")}>
                        {tr("≈ {{v0}} active users · now {{v1}}", { v0: Number.isFinite(be) ? fmtN(be) : "never", v1: fmtN(p.users) })}
                      </span>
                    </div>
                  );
                })()}
              <div className="row between small">
                <span className="mute">{tr("Enterprise contracts")}</span>
                <span className="num">{tr("{{v0}}/mo", { v0: fmt$(p.bonusMrr) })}</span>
              </div>
              <div className="small">{eraReadout(s, p.stack)}</div>
              <div className="row between small">
                <span className="mute">{tr("Market potential")}</span>
                <span className="num">{fmtN(CATS[p.cat].M * hypeFactor(s, p.cat))}</span>
              </div>
            </div>
          )}
        </div>
      )}
      {tab === "rating" && <Quality s={s} p={p} go={go} setTab={setTab} />}
      {tab === "quality" && <Tech s={s} p={p} />}
      {(tab === "reliability" || tab === "security") && p.stage === "dev" && (
        <div className="card">
          <div className="empty">{tr("Nothing to show until it's in beta: no users, no incidents, no data to protect yet.")}</div>
        </div>
      )}
      {tab === "reliability" && p.stage !== "dev" && <Reliability s={s} p={p} />}
      {tab === "security" && p.stage !== "dev" && (
        <div className="grid g2">
          <SecurityCard s={s} p={p} />
          <PrivacyCard s={s} />
        </div>
      )}
      {tab === "history" && (
        <div className="grid g2">
          <History s={s} p={p} />
          <div className="card" style={{ gridColumn: "1 / -1" }}>
            <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
              <h3>{tr("Changelog")}</h3>
              <span className="mute small">{tr("{{length}} shipped changes", { length: done.length })}</span>
            </div>
            <div className="stack" style={{ gap: 4, marginTop: 8 }}>
              {(allChanges ? done : done.slice(0, 12)).map((f) => (
                <div key={f.id} className="row small">
                  <span className="num dim" style={{ width: 70 }}>
                    {f.ver ?? tr("pre-1.0")}
                  </span>
                  <span>{tx(f.name)}</span>
                  {f.origin === "request" && <Pill k="acc">{tr("requested")}</Pill>}
                </div>
              ))}
              {!done.length && <span className="mute small">{tr("Nothing shipped yet.")}</span>}
              {p.acquired != null && !!p.changelog?.length && (
                <>
                  <h4 style={{ margin: "8px 0 0" }}>{tr("Before you bought it")}</h4>
                  {[...p.changelog]
                    .sort((a, b) => a.agoDays - b.agoDays)
                    .map((h, i) => (
                      <HistoryEvent key={`${h.kind}-${h.agoDays}-${i}`} s={s} h={h} on={p.acquired} />
                    ))}
                </>
              )}
              {done.length > 12 && (
                <button
                  type="button"
                  className="btn sm ghost"
                  style={{ alignSelf: "flex-start" }}
                  onClick={() => setAllChanges(!allChanges)}
                >
                  {allChanges ? tr("Show fewer changes") : tr("Show all {{length}} changes", { length: done.length })}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
  return (
    <div className="stack" style={{ gap: 14 }}>
      {header}
      <div className="product-nav">
        <div className="tabs product-groups" role="tablist" aria-label={tr("Product section")}>
          {groups.map((g, index) => (
            <button
              key={g.id}
              type="button"
              id={`${navId}-group-${g.id}`}
              role="tab"
              data-product-group={g.id}
              aria-selected={group.id === g.id}
              aria-controls={g.subs.length > 1 ? `${navId}-group-panel-${g.id}` : `${navId}-panel-${g.subs[0]}`}
              tabIndex={group.id === g.id ? 0 : -1}
              onClick={() => pickGroup(g.id)}
              onKeyDown={(e) =>
                cycle(
                  e,
                  index,
                  groups.map((x) => x.id),
                  pickGroup,
                  `${navId}-group-`,
                )
              }
            >
              {g.label}
            </button>
          ))}
        </div>
        {group.subs.length > 1 && (
          <div className="subtabs" style={{ marginBottom: 12 }}>
            <div className="tabs" role="tablist" aria-label={tr("Product view")}>
              {group.subs.map((id, index) => (
                <button
                  key={id}
                  type="button"
                  id={`${navId}-tab-${id}`}
                  role="tab"
                  data-product-view={id}
                  aria-selected={tab === id}
                  aria-controls={`${navId}-panel-${id}`}
                  tabIndex={tab === id ? 0 : -1}
                  onClick={() => setTab(id)}
                  onKeyDown={(e) => cycle(e, index, group.subs, (v) => setTab(v as PTab), `${navId}-tab-`)}
                >
                  {labelOf(id)}
                </button>
              ))}
            </div>
          </div>
        )}
        <label className="row small">
          {tr("Product view")}
          <select value={tab} onChange={(e) => setTab(e.target.value as PTab)}>
            {groups.map((g) => (
              <optgroup key={g.id} label={g.label}>
                {g.subs.map((id) => (
                  <option key={id} value={id}>
                    {labelOf(id)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      </div>
      {groups.map((g) =>
        g.id !== group.id ? null : g.subs.length > 1 ? (
          <div key={g.id} id={`${navId}-group-panel-${g.id}`} role="tabpanel" aria-labelledby={`${navId}-group-${g.id}`}>
            {g.subs.map((id) => (
              <div
                key={id}
                className="product-panel"
                id={`${navId}-panel-${id}`}
                role="tabpanel"
                aria-labelledby={`${navId}-tab-${id}`}
                hidden={tab !== id}
              >
                {tab === id ? panel : null}
              </div>
            ))}
          </div>
        ) : (
          <div
            key={g.id}
            className="product-panel"
            id={`${navId}-panel-${g.subs[0]}`}
            role="tabpanel"
            aria-labelledby={`${navId}-group-${g.id}`}
            hidden={tab !== g.subs[0]}
          >
            {tab === g.subs[0] ? panel : null}
          </div>
        ),
      )}
    </div>
  );
}

const fmt$2 = (v: number) => fmtMoney(v, 2);
/** [#99] hosting side by side: this month's bill at your traffic, expected outages, and the effort to move */
export function HostPicker({
  s,
  p,
  opts,
  to,
  setTo,
}: {
  s: GameState;
  p: Product;
  opts: { v: string; l: string; rl: number }[];
  to: string;
  setTo: (v: string) => void;
}) {
  const yr = year(s) + dateOf(s).getMonth() / 12;
  const rows = [{ v: p.stack.host ?? "", l: stackOpt("host", p.stack.host ?? "")?.l ?? "", rl: 0 }, ...opts].map((o) => ({
    ...o,
    bill: hostBill(p, yr, o.v).total,
    out: failRate(s, { ...p, stack: { ...p.stack, host: o.v } }) * 30,
    cur: o.v === p.stack.host,
  }));
  const offline = isOfflineProduct(p),
    appStore = appStoreProduct(p, yr);
  return (
    <div className="scroll">
      {offline && (
        <p className="small mute" style={{ marginBottom: 8 }}>
          {appStore
            ? tr("Distributed by app stores: there are no servers to host.")
            : tr("Runs on the customer's device: this only pays for the download and update site.")}
        </p>
      )}
      <table className="table">
        <caption className="sr-only">{tr("Hosting options")}</caption>
        <thead>
          <tr>
            <th>{tr("Hosting")}</th>
            <th className="r">{tr("Bill a month")}</th>
            <th className="r">{tr("Outages a month")}</th>
            <th>
              <span className="sr-only">{tr("Pick")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.v}>
              <td>
                {tx(o.l)} {o.cur && <Pill k="info">{tr("now")}</Pill>}
              </td>
              <td className="r num">{fmt$(o.bill)}</td>
              <td className="r num">{o.out.toFixed(2)}</td>
              <td>
                {!o.cur && (
                  <button className="btn sm" aria-pressed={to === o.v} onClick={() => setTo(o.v)}>
                    {to === o.v ? tr("Picked") : tr("Pick")}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Sponsorships({ s, p }: { s: GameState; p: Product }) {
  const payments = p.sponsorships ?? [];
  return (
    <section className="card stack" data-sponsors="">
      <h3>{tr("Sponsorships")}</h3>
      <span className="mute small">
        {tr("Each sponsorship pays once on the date shown. There is no expiry date or recurring payment.")}
      </span>
      {!p.deals && tr("No sponsorships sold yet.")}
      {payments.length < p.deals && (
        <span className="warn">
          {tr("This save has payment details for {{n}} of {{total}} sponsorships.", { n: payments.length, total: p.deals })}
        </span>
      )}
      {payments.length > 0 && (
        <div className="scroll" style={{ maxHeight: 280 }}>
          <SortableTable className="table" aria-label={tr("Sponsorships")}>
            <thead>
              <tr>
                <th>{tr("Payment date")}</th>
                <th className="r">{tr("One-time payment")}</th>
              </tr>
            </thead>
            <tbody>
              {payments
                .slice()
                .reverse()
                .map((v) => (
                  <tr key={v.day}>
                    <td data-sort={v.day}>{tr("{{date}} {{year}}", { date: shortDate(s, v.day), year: year(s, v.day) })}</td>
                    <td className="r num" data-sort={v.amount}>
                      {fmt$(v.amount)}
                    </td>
                  </tr>
                ))}
            </tbody>
            <tfoot>
              <tr>
                <td>{tr("Recorded payments")}</td>
                <td className="r num">
                  <b>{fmt$(payments.reduce((sum, v) => sum + v.amount, 0))}</b>
                </td>
              </tr>
            </tfoot>
          </SortableTable>
        </div>
      )}
    </section>
  );
}

export function Products({ s, go }: Props) {
  const [sel, setSel0] = useState<string>(() => sessionStorage.getItem("sf.prod") || hashParam("prod") || s.products[0]?.id || "new");
  const setSel = (v: string) => {
    setSel0(v);
    setHashParam("prod", v);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, to put the product in the address
  useEffect(() => {
    sessionStorage.removeItem("sf.prod");
    if (sel !== "new") setHashParam("prod", sel);
  }, []);
  // A deep link to a product also works while Products is already mounted.
  useEffect(() => {
    const follow = () => {
      const id = sessionStorage.getItem("sf.prod");
      if (!id) return;
      sessionStorage.removeItem("sf.prod");
      setSel0(id);
      setHashParam("prod", id);
    };
    addEventListener("sf:deep", follow);
    return () => removeEventListener("sf:deep", follow);
  }, []);
  const p = s.products.find((x) => x.id === sel);
  const receipts = productReceipts(s);
  const monthly = s.products.reduce((a, x) => a + x.mrr, 0);
  if (!s.products.length || sel === "new")
    return (
      <>
        <div className="head">
          <div>
            <h1>{tr("Design a product")}</h1>
            <p>
              {tr("Category, features, stack and model shape how fast you build, how buggy it is, what it costs to run and who buys it.")}
            </p>
          </div>
        </div>
        <Designer s={s} done={(id) => setSel(id ?? s.products[0]?.id ?? "new")} />
      </>
    );
  return (
    <>
      <div className="head">
        <div>
          <h1>{tr("Products")}</h1>
          <p>{tr("Products never stand still: users ask for features, bugs surface with use, and the market expects more every year.")}</p>
        </div>
        <button className="btn primary" onClick={() => setSel("new")}>
          {tr("New product")}
        </button>
      </div>
      <div className="split">
        <div className="plist">
          {s.products.length > 1 && (
            <button className="pitem" aria-current={sel === "all"} onClick={() => setSel("all")}>
              <div className="row between">
                <b>{tr("All products")}</b>
                <Pill k="info">{s.products.length}</Pill>
              </div>
              <div className="row small mute" style={{ gap: 10, flexWrap: "wrap" }}>
                <span>{tr("{{v0}} users", { v0: fmtN(s.products.reduce((a, x) => a + x.users, 0)) })}</span>
                <span className="good num">{tr("{{v0}}/mo", { v0: fmtK(monthly) })}</span>
                <span className="dim num">{tr("{{amount}} this month", { amount: fmtK(receipts.total) })}</span>
              </div>
            </button>
          )}
          {s.products.map((x) => (
            <button key={x.id} className="pitem" aria-current={x.id === sel} onClick={() => setSel(x.id)}>
              <div className="row between">
                <b>{tx(x.name)}</b>
                <Pill k={x.stage === "live" ? "good" : x.stage === "beta" ? "info" : ""}>{stageLabel(x)}</Pill>
              </div>
              <div className="row small mute" style={{ gap: 10 }}>
                <span>{tr("{{v0}} users", { v0: fmtN(x.users) })}</span>
                {x.model === "once" && x.stage === "live" && (
                  <span className="good num">{tr("{{amount}} this month", { amount: fmtK(oneOffSales(s, x.name).total) })}</span>
                )}
                {x.model !== "once" && x.mrr > 0 && <span className="good num">{tr("{{v0}}/mo", { v0: fmtK(x.mrr) })}</span>}
                <Stars r={x.rating} />
              </div>
              {x.tasks && <Bar v={featurePct(x)} />}
            </button>
          ))}
        </div>
        {sel === "all" && s.products.length > 1 ? (
          <Portfolio s={s} pick={setSel} />
        ) : p ? (
          <Detail s={s} p={p} go={go} />
        ) : (
          <div className="empty">{tr("Pick a product.")}</div>
        )}
      </div>
    </>
  );
}

const PART: Record<string, [string, string]> = perLang(() => ({
  features: [
    tr("Features vs what users expect"),
    tr("Keep shipping: expectations rise every year, and new features stop delighting after a while."),
  ],
  quality: [
    tr("Code quality"),
    tr("Set by the technology you built on, minus technical debt. Refactor, or move a layer to better technology."),
  ],
  bugs: [tr("Bugs"), tr("Open bugs per user. Raise ‘Fixing bugs’ in Work priorities.")],
  support: [tr("Support wait"), tr("Customers waiting for answers. Put someone on Support (Market tab).")],
  outages: [
    tr("Outages"),
    tr("Downtime brings angry reviews: the longer it's down, the more. Ops people on call and better hosting prevent and shorten them."),
  ],
}));
function Quality({ s, p, setTab }: { s: GameState; p: Product; go: Props["go"]; setTab: (t: PTab) => void }) {
  const { now, n, parts } = ratingParts(s, p);
  const worst = parts.filter((x) => x.stars < -0.05).sort((a, b) => a.stars - b.stars)[0];
  const detail: Record<string, string> = {
    features: tr("{{v0}} delivered vs {{v1}} expected", { v0: deliveredValue(s, p).toFixed(1), v1: expectedFeatures(s, p).toFixed(1) }),
    quality: tr("{{v0}} (technology {{stackQuality}}{{v2}})", {
      v0: Math.round(n.quality),
      stackQuality: p.stackQuality,
      v2: Math.round(0.25 * p.debt) > 0 ? `, debt −${Math.round(0.25 * p.debt)}` : "",
    }),
    bugs: tr("{{v0}} open · {{v1}} per 2,000 users", { v0: Math.round(p.bugs), v1: n.density.toFixed(1) }),
    support: tr("{{v0}}% of the worst", { v0: Math.round(n.waitPen * 100) }),
    outages: p.outageDays > 0 ? tr("an outage right now") : tr("{{v0}}% up in 30 days", { v0: (availability(s, p, 30) * 100).toFixed(2) }),
  };
  const lever: Record<string, [string, () => void] | null> = {
    features: [tr("Backlog"), () => setTab("backlog")],
    quality: null,
    bugs: [tr("Priorities"), () => setTab("now")],
    support: [tr("Support"), () => setTab("sales")],
    outages: null,
  };
  return (
    <div className="grid g2">
      <div className="card">
        <div className="cardh">
          <h3>{tr("Why {{v0}}★", { v0: p.rating ? p.rating.toFixed(1) : "—" })}</h3>
          <span className="mute small">{tr("today's reviews ≈ {{v0}}★", { v0: now.toFixed(1) })}</span>
        </div>
        {p.stage === "dev" && (
          <p className="mute small">{tr("Nobody reviews it before the beta. This is what reviewers would say today.")}</p>
        )}
        <div className="stack" style={{ gap: 8 }}>
          {parts.map(({ k, stars }) => (
            <div
              key={k}
              className="row between"
              style={{ borderBottom: "1px solid var(--line)", paddingBottom: 6, flexWrap: "nowrap" }}
              title={PART[k][1]}
            >
              <div style={{ minWidth: 0 }}>
                <b className="small">{PART[k][0]}</b>
                <div className="dim tiny">{detail[k]}</div>
              </div>
              <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
                <span className={"num " + (stars > 0.05 ? "good" : stars < -0.05 ? "bad" : "mute")}>
                  {Math.abs(stars) < 0.05 ? "±" : stars > 0 ? "+" : "−"}
                  {Math.abs(stars).toFixed(1)}★
                </span>
                {lever[k] && (
                  <button className="btn sm ghost" onClick={lever[k]![1]}>
                    {lever[k]![0]}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        <p className="small" style={{ marginTop: 10 }}>
          {worst ? (
            <>
              <b>{tr("Biggest drag: {{v0}}.", { v0: PART[worst.k][0].toLowerCase() })}</b> {PART[worst.k][1]}
            </>
          ) : (
            tr("Nothing is dragging the rating down right now.")
          )}
        </p>
        <p className="dim tiny">
          {tr("The rating averages recent reviews (old ones count half after ≈6 months), so it follows today's score slowly.")}
        </p>
      </div>
    </div>
  );
}
/** [#125] the old version of the app after a client rewrite: who's still on it, what it costs, and switching it off */
function LegacyPanel({ s, p }: { s: GameState; p: Product }) {
  const l = p.legacy!,
    o = stackOpt("client", l.from),
    users = legacyUsers(p);
  return (
    <div className="alert" style={{ marginBottom: 10 }}>
      <div style={{ flex: 1 }} className="stack small">
        <b>{tr("The old {{v0}} app is still running", { v0: tx(o?.short) ?? l.from })}</b>
        <div className="row" style={{ gap: 8, alignItems: "center" }}>
          <span className="num" style={{ minWidth: 54 }}>{`${Math.round(l.share * 100)}%`}</span>
          <div style={{ flex: 1 }}>
            <Bar v={l.share * 100} c="var(--warn)" title={tr("{{v0}} users on the old version", { v0: users })} />
          </div>
        </div>
        <span>
          {tr("{{v0}} users haven't moved to the new version yet. Fixing two codebases means {{v1}}% more bugs from them.", {
            v0: users,
            v1: Math.round(LEGACY_MAINT * 100),
          })}
        </span>
        <span className="mute">
          {l.off != null
            ? tr("Switching off in {{v0}} days: then about {{v1}}% of those still on it leave rather than upgrade.", {
                v0: Math.max(0, l.off - s.day),
                v1: Math.round(LEGACY_CHURN * 100),
              })
            : tr("You can switch it off with {{v0}} days' notice; about {{v1}}% of those still on it then leave rather than upgrade.", {
                v0: LEGACY_NOTICE,
                v1: Math.round(LEGACY_CHURN * 100),
              })}
        </span>
      </div>
      {l.off == null && (
        <button type="button" className="btn sm" onClick={() => dispatch({ t: "sunsetLegacy", id: p.id })}>
          {tr("Switch it off")}
        </button>
      )}
    </div>
  );
}
function HostCosts({ s, p }: { s: GameState; p: Product }) {
  const yr = year(s) + dateOf(s).getMonth() / 12;
  const bill = hostBill(p, yr);
  const ch = channelOf(p, yr, productAnnualRevenue(s, p));
  const feeNow = p.mrr > 0 ? p.mrr * ch.feeRate : 0;
  const rows: [string, string][] = [];
  if (bill.mode === "hosted") {
    if (p.stack.host === "serverless") rows.push([tr("Serverless base"), fmt$(bill.base)]);
    else rows.push([tr("App servers ({{n}})", { n: bill.servers }), fmt$(bill.base)]);
    if (bill.traffic > 0.005) rows.push([tr("Traffic ({{gb}} GB)", { gb: bill.gb.toFixed(1) }), fmt$(bill.traffic)]);
    if (bill.licence > 0) rows.push([tr("Server licences"), fmt$(bill.licence)]);
    if (bill.ai > 0) rows.push([tr("AI inference"), fmt$(bill.ai)]);
    if (bill.requests > 0.005) rows.push([tr("Per-request charges"), fmt$(bill.requests)]);
    if (bill.serverless > 0) rows.push([tr("Serverless requests"), fmt$(bill.serverless)]);
  } else if (bill.mode === "distribution") {
    rows.push([tr("Download and update site"), fmt$(bill.base)]);
    if (bill.traffic > 0.005) rows.push([tr("Downloads and updates ({{gb}} GB)", { gb: bill.gb.toFixed(1) }), fmt$(bill.traffic)]);
  }
  const notes: string[] = [];
  if (bill.mode === "none") notes.push(tr("No servers: it runs on the customer's device; the app store distributes it."));
  else if (bill.mode === "distribution") notes.push(tr("No app servers: it runs on the customer's device."));
  if (ch.appStore) {
    if (ch.platformRate === 0) notes.push(tr("Ads sold directly: no app store fee."));
    else notes.push(tr("App store fee ({{rate}}%)", { rate: Math.round(ch.platformRate * 100) }));
  } else if (p.cat === "game") {
    if (ch.boxedShare > 0.001)
      notes.push(
        tr("Boxed retail: {{share}}% of copies · {{retail}}% retail cut + {{media}} per box", {
          share: Math.round(ch.boxedShare * 100),
          retail: Math.round(ch.retailRate * 100),
          media: fmt$(ch.mediaPerCopy),
        }),
      );
    if (ch.platformRate > 0) notes.push(tr("Digital platform fee ({{rate}}%)", { rate: Math.round(ch.platformRate * 100) }));
    if (ch.feeRate === 0) notes.push(tr("Direct sales: no store fee."));
  } else if (p.cat === "desktop") {
    if (ch.boxedShare > 0.001)
      notes.push(
        tr("Boxed retail: {{share}}% of copies · {{retail}}% retail cut + {{media}} per box", {
          share: Math.round(ch.boxedShare * 100),
          retail: Math.round(ch.retailRate * 100),
          media: fmt$(ch.mediaPerCopy),
        }),
      );
    else if (p.model === "once") notes.push(tr("Direct downloads: no store fee."));
  }
  if (p.model === "once" && bill.mode !== "hosted") notes.push(tr("One-off licence: no recurring server cost per user."));
  return (
    <div className="stack" style={{ gap: 6, marginTop: 12, borderTop: "1px solid var(--line)", paddingTop: 10 }} data-host-costs="">
      <div className="row between small">
        <b>{tr("Hosting and distribution")}</b>
        <span className="num">{tr("{{v0}}/mo", { v0: fmt$(bill.total) })}</span>
      </div>
      {rows.length > 0 && (
        <div className="stack small" style={{ gap: 3 }}>
          {rows.map(([l, v]) => (
            <div key={l} className="row between">
              <span className="mute">{l}</span>
              <span className="num">{v}</span>
            </div>
          ))}
        </div>
      )}
      {notes.map((n, i) => (
        <div key={`${i}-${n}`} className="small mute">
          {n}
        </div>
      ))}
      {feeNow > 0 && (
        <div className="row between small">
          <span className="mute">{tr("Store fees on current revenue")}</span>
          <span className="num">−{tr("{{v0}}/mo", { v0: fmt$(feeNow) })}</span>
        </div>
      )}
    </div>
  );
}
export function Tech({ s, p }: { s: GameState; p: Product }) {
  const [g, setG] = useState<StackGroup | null>(null),
    [to, setTo] = useState("");
  const m = p.mig,
    opts = g ? migrationOptions(s, p, g) : [];
  return (
    <div className="card">
      <div className="cardh">
        <h3>{tr("Technology")}</h3>
        <span className="mute small">{tr("code quality {{stackQuality}}", { stackQuality: p.stackQuality })}</span>
      </div>
      {m && (
        <div className="alert tip" style={{ marginBottom: 10 }}>
          <div style={{ flex: 1 }}>
            <b>{tr("Moving the {{v0}} to {{l}}", { v0: GROUPS.find(([x]) => x === m.g)?.[1].toLowerCase(), l: stackOpt(m.g, m.to)?.l })}</b>
            {m.tasks.map((t) => {
              const pct = Math.min(100, Math.round((100 * t.done) / Math.max(0.01, t.total)));
              return (
                <div key={t.id} className="stack small" style={{ gap: 3, marginTop: 6 }}>
                  <div className="row between" style={{ gap: 8 }}>
                    <span>
                      {m.g === "host"
                        ? t.kind === "QA"
                          ? tr("Checking it all works after the switch")
                          : tr("Copying the site and database, pointing the domain")
                        : t.kind}
                      {t.tech && <span className="dim"> · {t.tech}</span>}
                    </span>
                    <b className="num">{pct === 100 ? tr("done") : `${pct}%`}</b>
                  </div>
                  <Bar
                    v={pct}
                    c="var(--info)"
                    title={tr("{{a}} of {{b}} person-days", { a: (Math.round(t.done * 10) / 10).toString(), b: t.total.toString() })}
                  />
                </div>
              );
            })}
            <p className="small mute">
              {tr(
                "Built alongside feature work by the engineers on {{name}}; its share is set in Work → Priorities. Switches over when done.",
                { name: p.name },
              )}
            </p>
          </div>
          <button className="btn sm ghost" onClick={() => dispatch({ t: "cancelMigration", id: p.id })}>
            {tr("Abandon")}
          </button>
        </div>
      )}
      {p.legacy && <LegacyPanel s={s} p={p} />}
      <div className="stack" style={{ gap: 6 }}>
        {GROUPS.filter(([x]) => p.stack[x] && p.stack[x] !== "none").map(([x, l]) => {
          const o = stackOpt(x, p.stack[x]);
          return (
            <div key={x} className="row between small" style={{ flexWrap: "nowrap" }}>
              <span>
                <span className="mute">{l}</span> · <b>{tx(o?.l)}</b> <span className="dim tiny">{tr("since {{d}}", { d: o?.yr })}</span>
              </span>
              <button
                className="btn sm"
                disabled={!!m || !migrationOptions(s, p, x).length}
                onClick={() => {
                  setG(x);
                  setTo("");
                }}
              >
                {g === x ? tr("Choosing…") : tr("Move")}
              </button>
            </div>
          );
        })}
      </div>
      <HostCosts s={s} p={p} />
      {g && !m && (
        <div className="stack" style={{ gap: 8, marginTop: 12, borderTop: "1px solid var(--line)", paddingTop: 10 }}>
          {g === "host" && <HostPicker s={s} p={p} opts={opts} to={to} setTo={setTo} />}
          <select aria-label={tr("New technology")} value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">{tr("Move the {{v0}} to…", { v0: GROUPS.find(([x]) => x === g)?.[1].toLowerCase() })}</option>
            {opts.map((o) => (
              <option key={o.v} value={o.v}>
                {tr("{{l}} ({{yr}}) · quality {{v2}}", { l: o.l, yr: o.yr, v2: qualityWith(p, g, o.v) })}
              </option>
            ))}
          </select>
          {to &&
            (() => {
              const o = stackOpt(g, to)!,
                z = migrationSize(p, g),
                q = qualityWith(p, g, to),
                know = s.people.some((x) => x.techs.includes(o.skill));
              return (
                <>
                  <p className="small">{tx(o.note)}</p>
                  <p className="small">
                    {tr("Code quality")}{" "}
                    <b>
                      {p.stackQuality} → <span className={q > p.stackQuality ? "good" : q < p.stackQuality ? "bad" : ""}>{q}</span>
                    </b>{" "}
                    · ≈ <b>{tr("{{d}} person-days", { d: Math.round(z.main + z.qa) })}</b>{" "}
                    {tr("for {{v0}} shipped features{{v1}} · a few regressions after the switch.", {
                      v0: shipped(p),
                      v1: g !== "host" ? tr(" · sheds much of the debt") : "",
                    })}
                    {!know && (
                      <span className="warn">
                        {" "}
                        {tr("Nobody on the team knows {{skill}} yet: slower until they learn.", { skill: o.skill })}
                      </span>
                    )}
                  </p>
                  <div className="row">
                    <button
                      className="btn primary sm"
                      onClick={() => {
                        dispatch({ t: "migrate", id: p.id, g, to });
                        setG(null);
                      }}
                    >
                      {tr("Start moving")}
                    </button>
                    <button className="btn sm ghost" onClick={() => setG(null)}>
                      {tr("Cancel")}
                    </button>
                  </div>
                </>
              );
            })()}
        </div>
      )}
      <p className="dim tiny" style={{ marginTop: 10 }}>
        {tr(
          'One layer at a time, while the product keeps running (the "strangler fig" pattern), rather than a risky rewrite from scratch.',
        )}
      </p>
    </div>
  );
}

const PCOL = ["var(--good)", "var(--info)", "var(--warn)", "var(--purple, #a78bfa)", "var(--cyan, #67e8f9)", "var(--bad)"];
/** Weekly history of a product: range picker, headline changes, hover any chart for the exact week. */
function History({ s, p }: { s: GameState; p: Product }) {
  const [range, setRange] = useState<"q" | "y" | "all">("y");
  const weeks = range === "q" ? 13 : range === "y" ? 52 : Infinity;
  const H = p.hist.slice(-Math.min(p.hist.length, weeks));
  if (H.length < 2)
    return (
      <div className="card empty" style={{ gridColumn: "1 / -1" }}>
        <b>{tr("Not enough history yet")}</b>
        {tr("A point is recorded every week. Come back in a couple of weeks.")}
      </div>
    );
  const when = (d: number) => `${shortDate(s, d)} ${year(s, d)}`,
    xl = (i: number) => tr("Week of {{v0}}", { v0: when(H[i].d) });
  const labels: [string, string] = [when(H[0].d), when(H[H.length - 1].d)];
  const sub = p.model !== "once",
    a = H[0],
    b = H[H.length - 1];
  // no sign when the change rounds to zero (no "−0.00")
  const ch = (x: number, y: number, f: (v: number) => string, good = 1) => {
    const d = y - x,
      z = f(Math.abs(d)) === f(0);
    return (
      <span className={z ? "mute" : d * good > 0 ? "good" : "bad"}>
        {z ? "" : d >= 0 ? "+" : "−"}
        {f(Math.abs(d))}
      </span>
    );
  };
  const col = (k: string) => H.map((h) => (h as unknown as Record<string, number | undefined>)[k] ?? 0);
  const others = s.products.filter((x) => x.stage !== "dev" && x.hist.length > 1);
  const card = (title: string, head: React.ReactNode, chart: React.ReactNode, wide = false) => (
    <div className="card" style={wide ? { gridColumn: "1 / -1" } : undefined}>
      <div className="row between">
        <h3>{title}</h3>
        <span className="small">{head}</span>
      </div>
      {chart}
    </div>
  );
  return (
    <>
      <div className="row between" style={{ gridColumn: "1 / -1" }}>
        <span className="mute small">{tr("Recorded every week since launch. Hover a chart to see a week's numbers.")}</span>
        <div className="seg" role="group" aria-label={tr("Time range")}>
          {(
            [
              ["q", tr("3 months")],
              ["y", tr("1 year")],
              ["all", tr("All")],
            ] as const
          ).map(([k, l]) => (
            <button key={k} aria-pressed={range === k} onClick={() => setRange(k)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {sub &&
        card(
          "MRR",
          <>
            {fmt$(b.mrr)} · {ch(a.mrr, b.mrr, fmtK)}
          </>,
          <Chart xl={xl} labels={labels} series={[{ v: col("mrr"), c: "var(--good)", name: "MRR", area: true }]} fmt={(v) => fmtK(v)} />,
          true,
        )}
      {card(
        tr("Users"),
        <>
          {fmtN(b.users)} · {ch(a.users, b.users, fmtN)}
        </>,
        <Chart
          xl={xl}
          labels={labels}
          series={[
            { v: col("users"), c: "var(--info)", name: tr("Users"), area: true },
            ...(sub && H.some((h) => h.paying != null) ? [{ v: col("paying"), c: "var(--good)", name: tr("Paying") }] : []),
          ]}
          fmt={(v) => fmtN(v)}
        />,
      )}
      {card(
        tr("Rating"),
        <>
          {b.rating.toFixed(2)}★ · {ch(a.rating, b.rating, (v) => v.toFixed(2))}
        </>,
        <Chart
          xl={xl}
          labels={labels}
          lo={1}
          hi={5}
          series={[{ v: col("rating"), c: "var(--warn)", name: tr("Rating") }]}
          fmt={(v) => v.toFixed(1) + "★"}
        />,
      )}
      {card(
        tr("Support"),
        <>{tr("{{v0}} d wait · {{v1}} tickets/day", { v0: (b.wait ?? 0).toFixed(1), v1: (b.tickets ?? 0).toFixed(1) })}</>,
        <Chart
          xl={xl}
          labels={labels}
          series={[
            { v: col("wait"), c: "var(--bad)", name: tr("Wait (days)") },
            { v: col("tickets"), c: "var(--info)", name: tr("Tickets/day"), dash: true },
          ]}
          fmt={(v) => v.toFixed(1)}
        />,
      )}
      {card(
        tr("Bugs and tech debt"),
        <>
          {b.bugs === 1 ? tr("1 bug") : tr("{{n}} bugs", { n: b.bugs })} · {ch(a.bugs, b.bugs, (v) => String(Math.round(v)), -1)}
        </>,
        <Chart
          xl={xl}
          labels={labels}
          series={[
            { v: col("bugs"), c: "var(--bad)", name: tr("Open bugs") },
            { v: col("debt"), c: "var(--warn)", name: tr("Tech debt %"), dash: true },
          ]}
          fmt={(v) => v.toFixed(0)}
        />,
      )}
      {sub &&
        card(
          tr("Churn"),
          <>{tr("{{v0}}% a month", { v0: (b.churn ?? 0).toFixed(1) })}</>,
          <Chart
            xl={xl}
            labels={labels}
            series={[{ v: col("churn"), c: "var(--bad)", name: tr("Churn %/month"), area: true }]}
            fmt={(v) => v.toFixed(1) + "%"}
          />,
        )}
      {card(
        tr("Team effort on growth"),
        <span className="mute">{tr("10-day average")}</span>,
        <Chart
          xl={xl}
          labels={labels}
          series={[
            { v: col("mkt"), c: "var(--info)", name: tr("Marketing") },
            { v: col("sales"), c: "var(--good)", name: tr("Sales") },
          ]}
          fmt={(v) => v.toFixed(2)}
        />,
      )}
      {others.length > 1 &&
        sub &&
        (() => {
          const n = Math.min(weeks, Math.max(...others.map((x) => x.hist.length))),
            last = others.reduce((m, x) => Math.max(m, x.hist[x.hist.length - 1].d), 0);
          const days = Array.from({ length: n }, (_, k) => last - (n - 1 - k) * 7);
          return card(
            tr("MRR, all products"),
            <span className="mute">{tr("{{n}} products", { n: others.length })}</span>,
            <Chart
              xl={(i) => tr("Week of {{v0}}", { v0: when(days[i]) })}
              labels={[when(days[0]), when(days[n - 1])]}
              series={others.map((x, k) => ({
                v: days.map((d) => x.hist.find((h) => h.d === d)?.mrr ?? 0),
                c: PCOL[k % PCOL.length],
                name: x.name + (x.id === p.id ? tr(" (this)") : ""),
              }))}
              fmt={(v) => fmtK(v)}
            />,
            true,
          );
        })()}
    </>
  );
}

/** Monthly people cost each product carries: every team's payroll (with employer tax) split by its time shares. */
function teamCostOf(s: GameState, pid: string) {
  let c = 0;
  for (const t of s.teams) {
    const a = t.alloc.find((x) => x.target.kind === "product" && x.target.id === pid);
    if (!a) continue;
    const tot = t.alloc.reduce((q, x) => q + x.share, 0) || 1;
    const pay = t.members.reduce((q, id) => {
      const m = s.people.find((x) => x.id === id);
      return q + (!m || (m.founder && !s.company) ? 0 : m.salary * (m.founder ? 1 : 1 + employerSS(s, m)));
    }, 0);
    c += (pay * a.share) / tot;
  }
  return c;
}
/** All products together: totals, a breakdown per product and combined charts. */
function productReceipts(s: GameState) {
  const names = [...new Set(s.products.map((p) => p.name))];
  const entries = names.map((name) => ({ name, ...oneOffSales(s, name) }));
  const licences = entries.reduce((a, e) => a + e.licences, 0),
    sponsors = entries.reduce((a, e) => a + e.sponsors, 0);
  const total = names.reduce(
    (a, name) => a + (s.books.rev["Subscriptions|" + name] ?? 0) + (s.books.rev["Advertising|" + name] ?? 0),
    licences + sponsors,
  );
  return { entries, licences, sponsors, total };
}
function Portfolio({ s, pick }: { s: GameState; pick: (id: string) => void }) {
  const [range, setRange] = useState<"q" | "y" | "all">("y");
  const [view, setView] = useState<"overview" | "teams">("overview");
  const receipts = productReceipts(s);
  const P = s.products,
    live = P.filter((x) => x.stage !== "dev");
  const users = P.reduce((a, x) => a + x.users, 0),
    paying = P.reduce((a, x) => a + x.paying, 0),
    MRR = P.reduce((a, x) => a + x.mrr, 0);
  const rating = users
    ? live.reduce((a, x) => a + x.rating * x.users, 0) /
      Math.max(
        1,
        live.reduce((a, x) => a + x.users, 0),
      )
    : 0;
  const tickets = live.reduce((a, x) => a + (x.users / 400) * (1 + x.bugs / 25), 0),
    bugs = P.reduce((a, x) => a + x.bugs, 0);
  const rows = P.map((x) => {
    const host = hostingOf(x, s),
      team = teamCostOf(s, x.id),
      rev = x.mrr;
    return { x, host, team, rev, net: rev - host - team };
  });
  const hostT = rows.reduce((a, r) => a + r.host, 0),
    teamT = rows.reduce((a, r) => a + r.team, 0);
  const weeks = range === "q" ? 13 : range === "y" ? 52 : Infinity;
  const withH = P.filter((x) => x.hist.length > 1);
  const n = Math.min(weeks, Math.max(2, ...withH.map((x) => x.hist.length))),
    last = withH.reduce((m, x) => Math.max(m, x.hist[x.hist.length - 1].d), 0);
  const days = Array.from({ length: n }, (_, k) => last - (n - 1 - k) * 7);
  const at = (x: Product, d: number) => x.hist.find((h) => h.d === d);
  const when = (d: number) => `${shortDate(s, d)} ${year(s, d)}`,
    xl = (i: number) => tr("Week of {{v0}}", { v0: when(days[i]) }),
    labels: [string, string] = [when(days[0]), when(days[n - 1])];
  const per = (k: "mrr" | "users" | "rating") =>
    withH.map((x, i) => ({
      v: days.map((d) => at(x, d)?.[k] ?? (k === "rating" ? NaN : 0)).filter((v) => !Number.isNaN(v)),
      c: PCOL[i % PCOL.length],
      name: x.name,
    }));
  const total = (k: "mrr" | "users") => days.map((d) => withH.reduce((a, x) => a + (at(x, d)?.[k] ?? 0), 0));
  return (
    <div className="stack" style={{ gap: 14, minWidth: 0 }}>
      <Tabs
        tabs={[
          ["overview", tr("Overview")],
          ["teams", tr("Teams")],
        ]}
        cur={view}
        set={setView}
      />
      {view === "teams" ? (
        <ProductTeams
          s={s}
          products={P}
          portfolio
          pick={(id) => {
            setHashParam("prodtab", "teams");
            pick(id);
          }}
        />
      ) : (
        <>
          <div className="grid g4">
            <Kpi
              l={tr("Product revenue this month")}
              v={fmt$(receipts.total)}
              sub={tr("Licences {{licences}} · Sponsorships {{sponsors}}", {
                licences: fmt$(receipts.licences),
                sponsors: fmt$(receipts.sponsors),
              })}
              c="var(--good)"
            />
            <Kpi l={tr("Users")} v={fmtN(users)} sub={tr("{{v0}} paying", { v0: fmtN(paying) })} />
            <Kpi l={tr("Rating")} v={rating ? rating.toFixed(2) : "—"} sub={tr("weighted by users")} />
            <Kpi l={tr("Support")} v={`${tickets.toFixed(1)}/day`} sub={tr("{{v0}} open bugs", { v0: fmtN(bugs) })} />
          </div>
          {(P.some((x) => x.model === "once") || receipts.sponsors > 0) && (
            <div className="card scroll">
              <h3>{tr("One-time payments this month")}</h3>
              <SortableTable className="table" data-receipts="">
                <thead>
                  <tr>
                    <th>{tr("Product")}</th>
                    <th className="r">{tr("Licence sales")}</th>
                    <th className="r">{tr("Sponsorships")}</th>
                  </tr>
                </thead>
                <tbody>
                  {receipts.entries.map((e) => (
                    <tr key={e.name}>
                      <td>{tx(e.name)}</td>
                      <td className="r num" data-sort={e.licences}>
                        {fmt$(e.licences)}
                      </td>
                      <td className="r num" data-sort={e.sponsors}>
                        {fmt$(e.sponsors)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </SortableTable>
            </div>
          )}
          <div className="card scroll">
            <div className="cardh">
              <h3>{tr("Recurring revenue and monthly costs")}</h3>
              <span>{tr("MRR {{mrr}} · ARR {{arr}}", { mrr: fmt$(MRR), arr: fmtK(MRR * 12) })}</span>
              <span className="mute small">{tr("Team cost = each team's salaries split by the time it gives the product")}</span>
            </div>
            <SortableTable className="table">
              <thead>
                <tr>
                  <th>{tr("Product")}</th>
                  <th className="r">{tr("Users")}</th>
                  <th className="r">{tr("MRR")}</th>
                  <th className="r">{tr("Share")}</th>
                  <th className="r">{tr("Rating")}</th>
                  <th className="r">{tr("Hosting")}</th>
                  <th className="r">{tr("Team")}</th>
                  <th className="r">{tr("MRR less costs")}</th>
                </tr>
              </thead>
              <tbody>
                {rows
                  .sort((a, b) => b.rev - a.rev)
                  .map((r) => (
                    <tr key={r.x.id} className="click" onClick={() => pick(r.x.id)}>
                      <td>
                        <b>{tx(r.x.name)}</b>
                        <div className="dim tiny">
                          {stageLabel(r.x)} · {tr(CATS[r.x.cat].l)}
                        </div>
                      </td>
                      <td data-sort={r.x.users} className="r num">
                        {fmtN(r.x.users)}
                      </td>
                      <td data-sort={r.rev} className="r num">
                        {r.x.model === "once" ? "—" : fmt$(r.rev)}
                      </td>
                      <td data-sort={r.rev} className="r" style={{ minWidth: 90 }}>
                        <Bar v={MRR ? (100 * r.rev) / MRR : 0} />
                        <span className="dim tiny">{MRR ? Math.round((100 * r.rev) / MRR) : 0}%</span>
                      </td>
                      <td className="r num">{r.x.stage === "dev" ? "—" : r.x.rating.toFixed(2)}</td>
                      <td className="r num">−{fmt$(r.host)}</td>
                      <td className="r num">−{fmt$(r.team)}</td>
                      <td data-sort={r.net} className={"r num " + (r.net >= 0 ? "good" : "bad")}>
                        <b>
                          {r.net >= 0 ? "+" : "−"}
                          {fmt$(Math.abs(r.net))}
                        </b>
                      </td>
                    </tr>
                  ))}
                <tr data-fixed>
                  <td>
                    <b>{tr("Total")}</b>
                  </td>
                  <td data-sort={users} className="r num">
                    {fmtN(users)}
                  </td>
                  <td data-sort={MRR} className="r num">
                    <b>{fmt$(MRR)}</b>
                  </td>
                  <td></td>
                  <td></td>
                  <td className="r num">−{fmt$(hostT)}</td>
                  <td className="r num">−{fmt$(teamT)}</td>
                  <td className={"r num " + (MRR - hostT - teamT >= 0 ? "good" : "bad")}>
                    <b>
                      {MRR - hostT - teamT >= 0 ? "+" : "−"}
                      {fmt$(Math.abs(MRR - hostT - teamT))}
                    </b>
                  </td>
                </tr>
              </tbody>
            </SortableTable>
            <p className="dim tiny" style={{ marginBottom: 0 }}>
              {tr("This comparison excludes licence sales and sponsorships.")}{" "}
              {tr(
                "Rent, perks and people not on a product (client work, new business) aren't included. Click a product to open it; from its page you can sell it or shut it down.",
              )}
            </p>
          </div>
          {(s.retired ?? []).length > 0 && (
            <div className="card">
              <h3>{tr("Past products")}</h3>
              {s.retired!.map((r, i) => (
                <div key={i} className="row between small">
                  <span>{tx(r.name)}</span>
                  <span className="mute">
                    {tr("{{v0}}–{{v1}} · earned {{v2}}", { v0: year(s, r.from), v1: year(s, r.to), v2: fmt$(r.revenue) })}
                  </span>
                </div>
              ))}
            </div>
          )}
          {withH.length > 0 && (
            <>
              <div className="row between">
                <span className="mute small">{tr("Weekly, all products. Hover a chart to see a week's numbers.")}</span>
                <div className="seg" role="group" aria-label={tr("Time range")}>
                  {(
                    [
                      ["q", tr("3 months")],
                      ["y", tr("1 year")],
                      ["all", tr("All")],
                    ] as const
                  ).map(([k, l]) => (
                    <button key={k} aria-pressed={range === k} onClick={() => setRange(k)}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>
              <div className="card">
                <h3>{tr("MRR")}</h3>
                <Chart
                  xl={xl}
                  labels={labels}
                  series={[{ v: total("mrr"), c: "var(--text, #e5e7eb)", name: tr("Total"), area: true }, ...per("mrr")]}
                  fmt={(v) => fmtK(v)}
                />
              </div>
              <div className="grid g2">
                <div className="card">
                  <h3>{tr("Users")}</h3>
                  <Chart
                    xl={xl}
                    labels={labels}
                    series={[{ v: total("users"), c: "var(--text, #e5e7eb)", name: tr("Total"), dash: true }, ...per("users")]}
                    fmt={(v) => fmtN(v)}
                  />
                </div>
                <div className="card">
                  <h3>{tr("Rating")}</h3>
                  <Chart xl={xl} labels={labels} lo={1} hi={5} series={per("rating")} fmt={(v) => v.toFixed(1) + "★"} />
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

/** Sell or shut down, each behind a confirmation. */
function EndOf({ s, p }: { s: GameState; p: Product }) {
  const [ask, setAsk] = useState<"" | "sell" | "shut">("");
  if (p.closing || p.sale) return null;
  if (ask)
    return (
      <div className="row" style={{ gap: 6 }}>
        <span className="small mute">
          {ask === "sell"
            ? tr("Find a buyer? Offers around {{v0}}.", { v0: fmt$(saleValue(s, p)) })
            : p.stage === "dev"
              ? tr("Cancel it?")
              : tr("Shut it down? {{v0}} users lose it; reputation takes a hit.", { v0: fmtN(p.users) })}
        </span>
        <button
          className={"btn sm " + (ask === "shut" ? "danger" : "primary")}
          onClick={() => {
            dispatch({ t: ask === "sell" ? "sellProduct" : "shutDown", id: p.id });
            setAsk("");
          }}
        >
          {ask === "sell" ? tr("Put it up for sale") : tr("Shut it down")}
        </button>
        <button className="btn sm ghost" onClick={() => setAsk("")}>
          {tr("Cancel")}
        </button>
      </div>
    );
  return (
    <div className="row" style={{ gap: 4 }}>
      {p.stage !== "dev" && (
        <button className="btn sm ghost" onClick={() => setAsk("sell")}>
          {tr("Sell…")}
        </button>
      )}
      <button className="btn sm ghost" onClick={() => setAsk("shut")}>
        {p.stage === "dev" ? tr("Cancel…") : tr("Shut down…")}
      </button>
    </div>
  );
}

/** [M106] Reliability: availability, incidents, MTTR/MTBF, the SLA you promise and its error budget. */
export function Reliability({ s, p }: { s: GameState; p: Product }) {
  const inc = p.incidents ?? [],
    slo = sloOf(p),
    eb = errorBudget(s, p),
    b2b = CATS[p.cat].b2b;
  const a30 = availability(s, p, 30),
    a365 = availability(s, p, 365),
    mttr = inc.length ? inc.reduce((x, i) => x + i.h, 0) / inc.length : null,
    mtbf = mtbfDays(p),
    cover = opsCover(p);
  const nines = (a: number) => (a >= 0.999995 ? "100%" : `${(a * 100).toFixed(a > 0.999 ? 3 : 2)}%`);
  const platform = s.teams.find((t) => t.duties?.includes("ops"));
  return (
    <div className="card stack" style={{ gap: 8, gridColumn: "1 / -1" }}>
      <div className="cardh">
        <h3>{tr("Reliability")}</h3>
        <span className="mute small">
          {tr("{{length}} incident{{v1}} recorded", { length: inc.length, v1: inc.length === 1 ? "" : "s" })}
        </span>
      </div>
      <div className="kpis">
        <Kpi
          l={tr("Uptime, 30 days")}
          v={nines(a30)}
          c={slo && a30 < slo ? "var(--bad)" : "var(--good)"}
          sub={slo ? tr("promise {{v0}}", { v0: sloL(slo) }) : tr("no SLA")}
        />
        <Kpi l={tr("Uptime, 12 months")} v={nines(a365)} sub={tr("{{v0}} down", { v0: fmtH(downHours(s, p, 365)) })} />
        <Kpi
          l={tr("Time to restore (MTTR)")}
          v={mttr != null ? fmtH(mttr) : "—"}
          sub={tr("typical now ≈ {{v0}}", { v0: fmtH(mttrMedian(p)) })}
        />
        <Kpi
          l={tr("Between incidents (MTBF)")}
          v={mtbf != null ? tr("{{n}} days", { n: Math.round(mtbf) }) : "—"}
          sub={tr("risk now ≈ {{v0}}/month", { v0: (failRate(s, p) * 30).toFixed(2) })}
        />
        <Kpi
          l={tr("On-call coverage")}
          v={`${Math.round(cover * 100)}%`}
          c={cover < 0.3 ? "var(--bad)" : cover < 0.7 ? "var(--warn)" : "var(--good)"}
          sub={tr("ops effort {{v0}} of {{v1}} needed", { v0: opsEffort(p).toFixed(2), v1: opsNeedEffort(p).toFixed(2) })}
        />
      </div>
      {(() => {
        const on = [
          ...new Map(
            peopleOn(s, { kind: "product", id: p.id })
              .filter((x) => x.a.task === "Run" || x.a.detail?.kind === "ops")
              .map((x) => [x.p.id, x.p]),
          ).values(),
        ];
        return (
          <div className="small mute">
            {tr(
              "On call today: {{v0}}{{v1}}. Coverage is the ops effort on this product (averaged over working days; new hires ramp up over their first weeks) against what an on-call rota needs at {{v2}} users.",
              {
                v0: on.length ? on.map((x) => x.name.split(" ")[0]).join(", ") : "nobody",
                v1: platform ? tr(" · {{name}} covers ops", { name: platform.name }) : "",
                v2: Math.round(p.users).toLocaleString(),
              },
            )}
          </div>
        );
      })()}
      {opsNeed(s, p) && (
        <div className="alert warn">
          <div style={{ width: "100%" }}>
            <div className="row between">
              <b>{tr("Needs operations")}</b>
              {s.company ? (
                <button
                  className="btn sm primary"
                  onClick={() => {
                    sessionStorage.setItem("sf.jobpos", "ops");
                    openDeep("team", { team: "hiring" });
                  }}
                >
                  {tr("Hire an ops engineer")}
                </button>
              ) : (
                <button
                  className="btn sm primary"
                  disabled={(p.priorities.ops ?? 0.08) >= 0.5}
                  onClick={() => dispatch({ t: "priorities", id: p.id, ops: Math.min(0.5, (p.priorities.ops ?? 0.08) + 0.15) })}
                >
                  {tr("Give it more of your time")}
                </button>
              )}
            </div>
            <p style={{ margin: 0 }}>{opsNeed(s, p)}.</p>
            {!s.company && (
              <p className="small mute" style={{ margin: "4px 0 0" }}>
                {tr(
                  "No company yet, so nobody to hire: you're the one on call. Give it more of your time (Work → Priorities: Keeping it running), or move it to more reliable hosting (Technology → Hosting → Move).",
                )}
              </p>
            )}
          </div>
        </div>
      )}
      {eb && (
        <div className="stack" style={{ gap: 3 }}>
          <div className="row between small">
            <span>
              {tr("Error budget this month:")} <b>{fmtH(Math.max(0, eb.left))}</b> {tr("left of {{v0}}", { v0: fmtH(eb.budget) })}
            </span>
            <span className={eb.left < 0 ? "bad" : "mute"}>
              {eb.left < 0
                ? tr("spent: credits are likely, ship carefully")
                : tr("{{v0}}% used", { v0: Math.round((eb.used / eb.budget) * 100) })}
            </span>
          </div>
          <div className="pbar">
            <i
              style={{
                width: `${Math.min(100, (eb.used / eb.budget) * 100)}%`,
                background: eb.left < 0 ? "var(--bad)" : eb.used / eb.budget > 0.7 ? "var(--warn)" : "var(--good)",
              }}
            />
          </div>
        </div>
      )}
      <OnCall s={s} p={p} />
      <div className="row small" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span className="mute">{tr("Uptime you promise customers (SLA):")}</span>
        <div className="seg" role="group" aria-label={tr("SLA")}>
          {SLOS.map((v) => (
            <button key={v} aria-pressed={slo === v} onClick={() => dispatch({ t: "slo", id: p.id, v })}>
              {sloL(v)}
            </button>
          ))}
        </div>
      </div>
      <p className="dim tiny" style={{ margin: 0 }}>
        {tr(
          "{{v0}} Outages come more often with load, tech debt and fresh releases; ops people on call cut the time to restore from hours to minutes. A Platform team (Team → Teams, Responsible for: Ops) covers every product.",
          {
            v0: b2b
              ? tr(
                  "Businesses buy promises: a higher SLA closes more paid deals (+8% conversion per step; none at all costs 10%). Miss it in a month and customers get service credits: 10% of that month's revenue, 25% under 99%, 50% under 95%.",
                )
              : tr(
                  "Consumers don't read SLAs: a promise here only sets your error budget. What they notice are the outages: angry reviews and some leave, more the longer it's down.",
                ),
          },
        )}
      </p>
      {inc.length > 0 && (
        <SortableTable className="table small">
          <thead>
            <tr>
              <th>{tr("When")}</th>
              <th>{tr("Down for")}</th>
              <th>{tr("Cause")}</th>
              <th className="r">{tr("Users hit")}</th>
              <th className="r">{tr("Credits")}</th>
            </tr>
          </thead>
          <tbody>
            {inc
              .slice()
              .reverse()
              .slice(0, 8)
              .map((i, k) => (
                <tr key={k}>
                  <td data-sort={i.d} className="num dim">
                    {shortDate(s, i.d)} {year(s, i.d)}
                  </td>
                  <td data-sort={i.h} className={i.h >= 4 ? "bad" : ""}>
                    {fmtH(i.h)}
                  </td>
                  <td>{tx(i.cause)}</td>
                  <td data-sort={i.users} className="r num">
                    {i.users.toLocaleString()}
                  </td>
                  <td className="r num">{i.credit ? fmt$(i.credit) : "—"}</td>
                </tr>
              ))}
          </tbody>
        </SortableTable>
      )}
    </div>
  );
}

/** [#36] The error-budget policy, and how the on-call rota is holding up. */
function OnCall({ s, p }: { s: GameState; p: Product }) {
  const sre = [
    ...new Set(
      s.people
        .filter((x) => x.activities.some((a) => a.target?.kind === "product" && a.target.id === p.id && a.detail?.kind === "sre"))
        .map((x) => x.name.split(" ")[0]),
    ),
  ];
  const r = rota(s, p),
    pg = pages(s, p),
    n = [...pg.values()].reduce((a, x) => a + x, 0),
    eb = errorBudget(s, p);
  return (
    <div className="stack small" style={{ gap: 4 }}>
      {p.ebHalt != null && (
        <div className="alert bad">
          {tr(
            "Feature releases stopped {{v0}} days ago: the team works on bugs, debt and keeping it running until the error budget recovers.",
            {
              v0: s.day - p.ebHalt,
            },
          )}
        </div>
      )}
      {eb && (
        <label className="row" style={{ gap: 6 }}>
          <input type="checkbox" checked={ebPolicyOn(p)} onChange={(e) => dispatch({ t: "ebPolicy", id: p.id, on: e.target.checked })} />
          {tr("Error-budget policy: stop feature releases while the budget is spent")}
        </label>
      )}
      {p.stage !== "dev" && (
        <span>
          {tr(
            "SRE maturity {{v0}}%: about {{v1}}% of releases cause trouble (DORA: about half with no reliability engineering, 7.5% at the best). Doing SRE work: {{v2}}. An SRE team (Team → duties) does it on every live product.",
            { v0: Math.round(sreLevel(p) * 100), v1: Math.round(cfrOf(p) * 100), v2: sre.length ? sre.join(", ") : tr("nobody") },
          )}
        </span>
      )}
      {p.stage !== "dev" && (
        <span className={r.length && r.length < ROTA_MIN && n ? "warn" : "mute"}>
          {tr(
            "People on call: {{v0}} · night pages in 30 days: {{v1}}{{v2}}. About 3 in 4 incidents happen out of hours; Google's SRE book wants at least {{v3}} people in a rota so nobody is on call more than a week in four.",
            {
              v0: r.length,
              v1: n,
              v2: n
                ? ` (${[...pg.entries()].map(([id, k]) => `${s.people.find((x) => x.id === id)?.name.split(" ")[0] ?? "?"} ${k}`).join(", ")})`
                : "",
              v3: ROTA_MIN,
            },
          )}
        </span>
      )}
    </div>
  );
}
