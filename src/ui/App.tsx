import { runway } from "../engine/runway";
import { Hints } from "./kit";
import { DecisionInbox } from "./DecisionInbox";
import { tr, perLang, tx } from "../i18n";
import { Landing } from "./Landing";

import { openDeep, hashParam } from "./kit";
import { World } from "./screens/World";
import { STAGES, fmtRank } from "../engine/ranking";
import { Research } from "./screens/Research";
import { cityById } from "../engine/data/offices";
import { PlacePicker, placeOfCity } from "./place";
import { Mail } from "./screens/Mail";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { dateOf, fmtK, shortDate, type GameState } from "../engine";
import { weekday } from "../engine/core";
import { launchEligible } from "../engine/products";
import { mrr } from "../engine/ledger";
import { insights, unseen } from "../engine/insights";
import { monthEnd } from "../engine/forecast";
import { dbGames, loadDb, storageUsage, askPersist, deleteSaved, deleteSlot, toLanding, currentGameId } from "./store";
import { onDbReady, type DbMeta } from "./idb";
import {
  onLanding,
  clockHour,
  inWorkHours,
  dispatch,
  exportSave,
  importSave,
  loadLatest,
  save,
  startNew,
  toast,
  useGame,
  useClock,
  useToast,
  saveToFile,
  importText,
  fileBackupDue,
  snoozeFile,
  lastFileDay,
  enableFiles,
  filesOn,
  slotInfo,
  loadSlot,
  SLOTS,
  useEngineMode,
  setEngineMode,
} from "./store";
import { desktop, DIR } from "./savefile";
import { Backdrop, CardModal, Icon } from "./kit";
import { Overview } from "./screens/Overview";
import { Subsidiary } from "./screens/Subsidiary";
import { WorkerPilot } from "./WorkerPilot";
import { Work } from "./screens/Work";
import { Products } from "./screens/Products";
import { Team } from "./screens/Team";
import { Company } from "./screens/Company";
import { Finance } from "./screens/Finance";
import { Countries } from "./screens/Countries";
import { Industries } from "./screens/Industries";
import { Engine } from "./screens/Engine";
import { Life } from "./screens/Life";
import { Career } from "./screens/Career";
import { HiredHost, PersonHost } from "./person";
import { t, useLang, lang } from "../i18n";
import { LangPicker, ThemePicker } from "./pickers";
import { NewerSaveModal, VersionPicker } from "./versionsUi";

const SCREENS = perLang(
  () =>
    [
      ["overview", "HQ"],
      ["mail", tr("Mail")],
      ["work", tr("Client work")],
      ["products", tr("Products")],
      ["research", tr("Research")],
      ["team", tr("Team")],
      ["company", tr("Company")],
      ["finance", tr("Finance")],
      ["world", tr("Ranking")],
      ["life", tr("Personal")],
      ["career", tr("Career")],
      ["countries", tr("Countries")],
      ["industries", tr("Industries")],
      ["engine", tr("Engine")],
    ] as const,
);
type Screen = (typeof SCREENS)[number][0] | "sub";
/** the menu in groups: what you check, what you make, the company, the world outside, you */
const NAV: { l?: () => string; k: Screen[] }[] = [
  { k: ["overview", "mail"] },
  { l: () => tr("Make and sell"), k: ["work", "products", "research"] },
  { l: () => tr("Run the company"), k: ["team", "company", "finance"] },
  { l: () => tr("Outside world"), k: ["world", "countries", "industries"] },
  { l: () => tr("You"), k: ["life", "career", "engine"] },
];
/** the four screens always at hand on a phone; the rest are under More */
const PHONE: Screen[] = ["overview", "mail", "products", "team"];
const labelOf = (k: Screen) => SCREENS.find((x) => x[0] === k)?.[1] ?? k;
const isScreen = (h: string): h is Screen => h === "sub" || SCREENS.some(([k]) => k === h);

const routeNow = (): Screen => {
  const h = location.hash.slice(1).split("?")[0];
  return isScreen(h) ? h : "overview";
};
function useRoute(): [Screen, (s: string) => void] {
  const get = routeNow;
  const [r, setR] = useState<Screen>(get);
  useEffect(() => {
    const f = () => setR(get());
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  // "screen:tab" opens a screen on a given tab (alerts use it)
  return [
    r,
    (x: string) => {
      const [sc, tab] = x.split(":");
      if (tab) sessionStorage.setItem("sf.deep." + sc, tab);
      location.hash = sc;
      if (tab) dispatchEvent(new Event("sf:deep"));
      document.querySelector(".main")?.scrollTo(0, 0);
    },
  ];
}

const SPEEDS: [number, string][] = perLang(() => [
  [0, tr("Pause")],
  [1, "1×"],
  [3, "3×"],
  [10, "10×"],
  [30, "30×"],
]);

function DayRing({ s }: { s: GameState }) {
  const h = clockHour(),
    a = (h / 24) * 2 * Math.PI;
  return (
    <svg className="dayring" viewBox="0 0 22 22" aria-hidden="true">
      <circle cx="11" cy="11" r="9" fill="none" stroke="var(--line2)" strokeWidth="2" />
      <path
        d={`M11 2 A9 9 0 ${a > Math.PI ? 1 : 0} 1 ${11 + 9 * Math.sin(a)} ${11 - 9 * Math.cos(a)}`}
        fill="none"
        stroke={s.speed ? "var(--acc)" : "var(--dim)"}
        strokeWidth="2"
      />
    </svg>
  );
}

function Top({
  s,
  openPal,
  openRep,
  openInbox,
  openMenu,
  inboxN,
}: {
  s: GameState;
  openPal: () => void;
  openRep: () => void;
  openInbox: () => void;
  openMenu: () => void;
  inboxN: number;
}) {
  useClock();
  const h = clockHour(),
    d = dateOf(s),
    q = Math.floor(d.getMonth() / 3) + 1;
  const left = runway(s);
  const due = fileBackupDue();
  const prev = s.hist.cash[Math.max(0, s.hist.cash.length - 31)] ?? s.cash;
  return (
    <header className="top">
      <div className="brand">
        <div className="logo">S</div>
        <div>
          <b>{s.company?.name ?? t("Freelancer")}</b>
          <small>
            {s.employment
              ? t("Employed at {{c}}", { c: s.employment.client })
              : s.company
                ? t(s.people.length === 1 ? "{{n}} person" : "{{n}} people", { n: s.people.length })
                : t("Unregistered")}
          </small>
        </div>
      </div>
      <div className="topstats">
        <a
          className="tstat"
          href="#life"
          title={
            s.company
              ? t("Your personal account (Life)")
              : t("Your personal account: until you register a business, all your money is here")
          }
        >
          <span>{s.company ? t("Personal") : t("You")}</span>
          <b style={{ color: s.savings < 0 ? "var(--bad)" : undefined }}>{fmtK(s.savings)}</b>
        </a>
        {s.company && (
          <a
            className="tstat"
            href="#finance"
            title={
              s.bank ? t("Your business bank account (Finance)") : t("Company cash: open a business bank account on Company → Paperwork")
            }
          >
            <span>{s.bank ? t("Business") : t("Cash")}</span>
            <b style={{ color: s.cash < 0 ? "var(--bad)" : undefined }}>{fmtK(s.cash)}</b>
          </a>
        )}
        <button
          type="button"
          className="tstat"
          title={tr(
            "Monthly recurring revenue from your products. ARR (MRR × 12) = {{v0}}: what investors judge funding rounds on (Finance → Investors)",
            { v0: fmtK(mrr(s) * 12) },
          )}
          onClick={() => openDeep("finance", { finance: "eq" })}
        >
          <span>{tr("MRR · ARR")}</span>
          <b>
            {fmtK(mrr(s))}{" "}
            <span className="dim" style={{ fontWeight: 400 }}>
              · {fmtK(mrr(s) * 12)}
            </span>
          </b>
        </button>
        {s.company && (
          <>
            <div className="tstat">
              <span>{t("Runway")}</span>
              <b className={left < 6 ? "bad" : left < 12 ? "warn" : "good"}>
                {left === Infinity ? "∞" : left > 120 ? tr("10+ yrs") : tr("{{n}} mo", { n: left.toFixed(1) })}
              </b>
            </div>
            {(() => {
              const m = monthEnd(s);
              return (
                <a
                  className="tstat"
                  href="#finance"
                  title={tr("{{label}} is expected to close at {{v1}}{{v2}}", {
                    label: m.label,
                    v1: m.net >= 0 ? "+" : "−",
                    v2: fmtK(Math.abs(m.net)),
                  })}
                >
                  <span>
                    {tr(m.label.split(" ")[0])} {t("forecast")}
                  </span>
                  <b className={m.net >= 0 ? "good" : "bad"}>
                    {m.net >= 0 ? "+" : "−"}
                    {fmtK(Math.abs(m.net)).replace("−", "")}
                  </b>
                </a>
              );
            })()}
            <div className="tstat hide-sm">
              <span>{t("30 days")}</span>
              <b className={s.cash - prev >= 0 ? "good" : "bad"}>
                {s.cash - prev >= 0 ? "+" : "−"}
                {fmtK(Math.abs(s.cash - prev)).replace("−", "")}
              </b>
            </div>
          </>
        )}
        {s.company && s.world ? (
          <a className="tstat hide-sm" href="#world" title={t("Your company's stage and world rank (by revenue, last 12 months)")}>
            <span>{tr(STAGES[Math.max(1, s.world.stage ?? 1)].l)}</span>
            <b className={s.world.rankHist.at(-1)?.[1] === 1 ? "good" : ""}>
              {s.world.rankHist.length ? fmtRank(s.world.rankHist[s.world.rankHist.length - 1][1]) : "–"}
            </b>
          </a>
        ) : null}
        <button className="tstat hide-sm linkbtn" onClick={openRep} title={t("Why reputation changed")}>
          <span>{t("Reputation")}</span>
          <b>{Math.round(s.rep)}</b>
        </button>
      </div>
      <div className="hudbtns">
        <DecisionInbox s={s} />
        <button
          className={"iconbtn" + (inboxN ? " hot" : "")}
          id="alerts-button"
          onClick={openInbox}
          aria-label={tr("Inbox, {{inboxN}} waiting", { inboxN })}
          title={t("Inbox and alerts")}
        >
          <Icon name="inbox" size={17} />
          {inboxN ? <span className="dotn">{inboxN}</span> : null}
        </button>
        <button className="iconbtn hide-sm" onClick={openPal} aria-label={t("Command palette")} title={t("Commands (⌘K)")}>
          <Icon name="search" size={16} />
        </button>
        <button
          type="button"
          id="save-menu"
          className="btn"
          onClick={openMenu}
          aria-label={due ? tr("Back up") : tr("Save & menu")}
          title={t("Save, load, new game")}
        >
          <Icon name="menu" size={17} />
          <span className="lbl">{due ? tr("Back up") : tr("Save & menu")}</span>
          {due ? <span className="dotn">!</span> : null}
        </button>
      </div>
      <div className="console" title={t("Game time")}>
        <DayRing s={s} />
        <span className="date">
          {weekday(s)} {shortDate(s)}
          {lang() === "en" ? "," : ""} {d.getFullYear()}
          <small
            title={tr("Quarter {{v0}} of {{v1}}: the leadership plan runs until {{v2}}", {
              v0: q,
              v1: d.getFullYear(),
              v2: ["Mar 31", "Jun 30", "Sep 30", "Dec 31"][q - 1],
            })}
          >
            Q{q} · {String(Math.floor(h)).padStart(2, "0")}:{String(Math.floor((h % 1) * 4) * 15).padStart(2, "0")} ·{" "}
            {s.speed ? (inWorkHours(s) ? tr("working hours") : tr("after hours")) : tr("paused")}
          </small>
        </span>
        <div className="seg" role="group" aria-label={t("Game speed")}>
          {SPEEDS.map(([v, l]) => (
            <button
              key={v}
              aria-pressed={s.speed === v}
              onClick={() => dispatch({ t: "speed", v })}
              title={tr("{{l}} (key {{v1}})", { l, v1: v === 0 ? "space" : SPEEDS.findIndex((x) => x[0] === v) })}
            >
              {v === 0 ? <Icon name="pause" size={14} /> : l}
            </button>
          ))}
        </div>
      </div>
    </header>
  );
}

function RepModal({ s, close }: { s: GameState; close: () => void }) {
  const yearAgo = s.repLog.filter((e) => s.day - e.day <= 365);
  const by: Record<string, number> = {};
  const key = (w: string) =>
    /gave .*\/10/.test(w)
      ? tr("Press reviews")
      : /^Delivered .* on time/.test(w)
        ? tr("Delivered on time")
        : /^Delivered late/.test(w)
          ? tr("Late deliveries")
          : /^Launched/.test(w)
            ? tr("Product launches")
            : /complaints/.test(w)
              ? tr("Support complaints")
              : /outage/.test(w)
                ? tr("Outages")
                : /cancelled/.test(w)
                  ? tr("Cancelled jobs")
                  : w;
  for (const e of yearAgo) by[key(e.why)] = (by[key(e.why)] || 0) + e.d;
  const rows = Object.entries(by).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const max = Math.max(1, ...rows.map((r) => Math.abs(r[1])));
  return (
    <Backdrop close={close}>
      <div className="modal" role="dialog" aria-label={t("Reputation")}>
        <div className="row between">
          <h2>
            {t("Reputation")} {Math.round(s.rep)}
          </h2>
          <button className="btn ghost" onClick={close}>
            {t("Close")}
          </button>
        </div>
        <p className="mute small">
          {t("Reputation brings clients, job applicants and better interview odds. Here's what moved it in the last 12 months.")}
        </p>
        <div className="stack" style={{ gap: 6 }}>
          {rows.map(([k, v]) => (
            <div key={k} className="hbar" style={{ gridTemplateColumns: "minmax(0, 1fr) 140px 50px" }}>
              <span className="small">{k}</span>
              <div className="bar">
                <i style={{ width: `${(100 * Math.abs(v)) / max}%`, background: v >= 0 ? "var(--good)" : "var(--bad)" }} />
              </div>
              <span className={"num r small " + (v >= 0 ? "good" : "bad")}>
                {v >= 0 ? "+" : ""}
                {v.toFixed(1)}
              </span>
            </div>
          ))}
          {!rows.length && <span className="mute small">{tr("Nothing yet. Deliver client work on time to build it.")}</span>}
        </div>
        <h3 style={{ marginTop: 12 }}>{t("Latest changes")}</h3>
        <div className="stack" style={{ gap: 3, maxHeight: 220, overflow: "auto" }}>
          {s.repLog
            .slice()
            .reverse()
            .slice(0, 40)
            .map((e, i) => (
              <div key={i} className="row between small">
                <span>
                  <span className="dim num">{shortDate(s, e.day)}</span> {tx(e.why)}
                </span>
                <span className={"num " + (e.d >= 0 ? "good" : "bad")}>
                  {e.d >= 0 ? "+" : ""}
                  {e.d.toFixed(1)}
                </span>
              </div>
            ))}
        </div>
      </div>
    </Backdrop>
  );
}

interface Cmd {
  l: string;
  hint?: string;
  run: () => void;
}
function Palette({ s, close, go }: { s: GameState; close: () => void; go: (x: string) => void }) {
  const [q, setQ] = useState(""),
    [i, setI] = useState(0);
  const cmds: Cmd[] = useMemo(
    () => [
      ...SCREENS.map(([k, l]) => ({ l: t("Go to {{l}}", { l: t(l) }), hint: "screen", run: () => go(k) })),
      ...SPEEDS.map(([v, l]) => ({ l: v ? t("Speed {{l}}", { l }) : t("Pause"), hint: "time", run: () => dispatch({ t: "speed", v }) })),
      { l: t("Save game"), hint: "file", run: () => toast(save() ? t("Saved.") : t("This browser blocked saving.")) },
      { l: t("Load latest save"), hint: "file", run: loadLatest },
      { l: t("Look for clients (prospect)"), hint: "action", run: () => dispatch({ t: "prospect" }) },
      ...s.products
        .filter(launchEligible)
        .map((p) => ({ l: t("Launch {{n}} 1.0", { n: p.name }), hint: "action", run: () => dispatch({ t: "launch", id: p.id }) })),
      ...s.products.map((p) => ({
        l: t("Open {{n}}", { n: p.name }),
        hint: "product",
        run: () => {
          sessionStorage.setItem("sf.prod", p.id);
          go("products");
        },
      })),
      ...s.people.filter((p) => !p.founder).map((p) => ({ l: t("Find {{n}}", { n: p.name }), hint: "person", run: () => go("team") })),
    ],
    [s, go],
  );
  const list = cmds.filter((c) => c.l.toLowerCase().includes(q.toLowerCase())).slice(0, 12);
  const run = (c?: Cmd) => {
    if (c) {
      c.run();
      close();
    }
  };
  return (
    <Backdrop close={close}>
      <div className="palette" role="dialog" aria-label={t("Command palette")}>
        <input
          id="palq"
          ref={(el) => el?.focus() /* the palette opened: type straight away */}
          role="combobox"
          aria-expanded={list.length > 0}
          aria-controls="pallist"
          aria-activedescendant={list.length ? `palopt${i}` : undefined}
          aria-label={t("Command palette")}
          placeholder={t("Type a command or a screen…")}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setI(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              setI(Math.min(list.length - 1, i + 1));
              e.preventDefault();
            } else if (e.key === "ArrowUp") {
              setI(Math.max(0, i - 1));
              e.preventDefault();
            } else if (e.key === "Enter") run(list[i]);
            else if (e.key === "Escape") close();
          }}
        />
        {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: an ARIA combobox: focus stays in the input above (aria-activedescendant); arrows and Enter pick */}
        <ul id="pallist" role="listbox">
          {list.map((c, k) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the options are chosen from the input with the arrow keys and Enter; a click is the mouse way
            // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the combobox input (aria-activedescendant)
            <li
              key={c.l}
              id={`palopt${k}`}
              // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: an option of the combobox's listbox
              role="option"
              aria-selected={k === i}
              onMouseEnter={() => setI(k)}
              onClick={() => run(c)}
            >
              <span>{tx(c.l)}</span>
              <span className="dim small">{tx(c.hint)}</span>
            </li>
          ))}
          {!list.length && <li className="mute">{t("Nothing matches.")}</li>}
        </ul>
      </div>
    </Backdrop>
  );
}

/** [M120] Save files: automatic in the desktop app; a button (and a yearly reminder) in the browser. */
function SaveFiles({ close }: { close: () => void }) {
  const s = useGame(),
    [inst, setInst] = useState<string>(""),
    [hasFs, setFs] = useState(false),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let on = true;
    void desktop().then(async (d) => {
      if (!on) return;
      setFs(!!d?.fs);
      setInst((await d?.install.state().catch(() => "unavailable")) ?? "unavailable");
    });
    return () => {
      on = false;
    };
  }, []);
  const lf = lastFileDay();
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <b>{t("Save files on your computer")}</b>
      {hasFs ? (
        filesOn() ? (
          <span className="small good">{tr("Saving automatically to {{DIR}}: one file per game, plus one per game year.", { DIR })}</span>
        ) : (
          <span className="row small" style={{ gap: 8 }}>
            <span className="mute">{tr("The app can save your game to {{DIR}} by itself.", { DIR })}</span>
            <button
              className="btn sm primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                toast(await enableFiles());
                setBusy(false);
              }}
            >
              {tr("Turn on automatic file saves")}
            </button>
          </span>
        )
      ) : (
        <span className="small mute">
          {tr("{{v0}} A browser can't write files by itself: {{v1}}", {
            v0: lf != null ? tr("Last file: day {{lf}} ({{v1}} days ago).", { lf, v1: s.day - lf }) : t("No file saved for this game yet."),
            v1:
              inst === "available" || inst === "installed"
                ? tr("install the game as an app and it saves itself to files.")
                : tr("save one now and then."),
          })}
        </span>
      )}
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <button className="btn" onClick={() => void saveToFile()}>
          {t("Save to file")}
        </button>
        <label className="btn" style={{ cursor: "pointer" }}>
          {t("Load from file")}
          <input
            type="file"
            accept=".json,.txt,application/json"
            style={{ display: "none" }}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f && (await importText(await f.text()))) close();
            }}
          />
        </label>
        {!hasFs && inst === "available" && (
          <button className="btn" onClick={() => void desktop().then((d) => d?.install.request())}>
            {t("Install as app (saves itself)")}
          </button>
        )}
        {!hasFs && inst === "installed" && (
          <button className="btn" onClick={() => void desktop().then((d) => d?.install.open?.())}>
            {t("Open the app")}
          </button>
        )}
      </div>
    </div>
  );
}
/** [M120] What this browser holds: each slot's game, day and size, with Load. */
function BrowserSaves({ close }: { close: () => void }) {
  const [del, setDel] = useState(""),
    readSlots = () => SLOTS.map(([k, l]) => ({ k, l, m: slotInfo(k), n: localStorage.getItem(k)?.length ?? 0 })).filter((r) => r.n),
    [rows, setRows] = useState(readSlots);
  return (
    <div className="card stack" style={{ gap: 4 }}>
      <b>{t("Saves in this browser")}</b>
      {rows.length ? (
        rows.map((r) => (
          <div key={r.k} className="row between small">
            <span>
              {tr("{{l}}: {{v1}}{{v2}} · {{v3}} MB", {
                l: r.l,
                v1: r.m?.name ?? tr("a game"),
                v2: r.m?.day != null ? tr(", day {{day}}", { day: r.m.day }) : "",
                v3: (r.n / 1e6).toFixed(2),
              })}
              {r.m?.broken ? <span className="bad"> {tr("· didn't load: {{broken}}", { broken: r.m.broken })}</span> : null}
            </span>
            <span className="row" style={{ gap: 6 }}>
              <button
                className="btn sm"
                onClick={async () => {
                  if (await loadSlot(r.k)) close();
                }}
                aria-label={`${t("Load")} ${tx(r.l)}`}
              >
                {t("Load")}
              </button>
              {/* [#165] two clicks, and never the slot of the game being played */}
              {r.m?.gameId !== currentGameId() && (
                <button
                  className={"btn sm" + (del === r.k ? " danger" : " ghost")}
                  onClick={() => {
                    if (del === r.k) {
                      setDel("");
                      deleteSlot(r.k);
                      setRows(readSlots());
                    } else setDel(r.k);
                  }}
                  onBlur={() => setDel((x) => (x === r.k ? "" : x))}
                  aria-label={del === r.k ? t("Click again to delete {{n}} for good", { n: r.l }) : `${t("Delete")} ${tx(r.l)}`}
                >
                  {del === r.k ? t("Sure? Delete") : t("Delete")}
                </button>
              )}
            </span>
          </div>
        ))
      ) : (
        <span className="small mute">{t("None yet.")}</span>
      )}
      <DbSaves close={close} />
    </div>
  );
}
/** [M127] Every game kept in the browser database (one per game, never deleted by the game), and how much room there is. */
function DbSaves({ close }: { close: () => void }) {
  const [list, setList] = useState<DbMeta[] | null>(null),
    [del, setDel] = useState(""),
    [u, setU] = useState<Awaited<ReturnType<typeof storageUsage>>>(null);
  useEffect(() => {
    let alive = true;
    const load = () => {
      void dbGames().then((l) => {
        if (alive && l) setList(l);
      });
    };
    load();
    const off = onDbReady(load);
    void storageUsage().then((v) => {
      if (alive) setU(v);
    });
    return () => {
      alive = false;
      off();
    };
  }, []);
  return (
    <div className="stack" style={{ gap: 4, marginTop: 6 }}>
      <b className="small">{t("Every game kept in the browser database")}</b>
      {list == null ? (
        <span className="small mute">{t("Looking…")}</span>
      ) : list.length ? (
        list.map((d) => (
          <div key={d.gameId} className="row between small">
            <span>
              {d.who && <b>{d.who} · </b>}
              {tr("{{name}}, {{yr}} (day {{day}}) · {{v2}} MB · saved {{v3}}", {
                name: d.name === "Freelancer" ? tr("Freelancer") : d.name,
                yr: d.yr ?? "",
                day: d.day,
                v2: (d.size / 1e6).toFixed(2),
                v3: new Date(d.at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
              })}
              {d.gameId === currentGameId() && <span className="good"> · {t("playing now")}</span>}
            </span>
            <span className="row" style={{ gap: 6 }}>
              {d.gameId !== currentGameId() && (
                <button
                  className="btn sm"
                  onClick={async () => {
                    if (await loadDb(d.gameId)) close();
                  }}
                  aria-label={`${t("Load")} ${d.who ?? d.name}`}
                >
                  {t("Load")}
                </button>
              )}
              {d.gameId !== currentGameId() && (
                <button
                  className={"btn sm" + (del === d.gameId ? " danger" : " ghost")}
                  onClick={() => {
                    if (del === d.gameId) {
                      setDel("");
                      void deleteSaved(d.gameId).then(() =>
                        dbGames().then((l) => {
                          if (l) setList(l);
                        }),
                      );
                    } else setDel(d.gameId);
                  }}
                  onBlur={() => setDel((x) => (x === d.gameId ? "" : x))}
                  aria-label={
                    del === d.gameId
                      ? t("Click again to delete {{n}} for good", { n: d.who ?? d.name })
                      : `${t("Delete")} ${d.who ?? d.name}`
                  }
                >
                  {del === d.gameId ? t("Sure? Delete") : t("Delete")}
                </button>
              )}
            </span>
          </div>
        ))
      ) : (
        <span className="small mute">{t("None yet: your next save goes here too.")}</span>
      )}
      {u && (
        <span className="tiny dim">
          {tr("Using {{v0}} MB of {{v1}} available{{v2}}", {
            v0: (u.used / 1e6).toFixed(1),
            v1: u.quota > 1e9 ? tr("{{v0}} GB", { v0: (u.quota / 1e9).toFixed(0) }) : tr("{{v0}} MB", { v0: (u.quota / 1e6).toFixed(0) }),
            v2: u.persisted
              ? tr(" · the browser keeps this storage (persistent)")
              : tr(" · the browser may clear it if the disk gets full: keep a file too"),
          })}
        </span>
      )}
      {u && !u.persisted && (
        <button
          className="btn sm ghost"
          style={{ alignSelf: "flex-start" }}
          onClick={() =>
            void askPersist().then((ok) => {
              toast(
                ok
                  ? t("The browser will keep your saves.")
                  : tr("The browser said no (it decides by how much you use the site). Keep saving to a file."),
              );
              void storageUsage().then(setU);
            })
          }
        >
          {t("Ask the browser to keep my saves")}
        </button>
      )}
    </div>
  );
}
/** [M120] Once a game year, in the browser: keep a file. */
function FileReminder() {
  useGame();
  if (!fileBackupDue()) return null;
  return (
    <div className="alert tip" style={{ marginBottom: 12 }}>
      <div>
        <b>{t("Keep a copy of your game in a file")}</b>
        <p>{t("The browser's copy can be lost if its storage is cleared. A file on your computer is safe.")}</p>
      </div>
      <span className="row" style={{ gap: 6 }}>
        <button className="btn sm primary" onClick={() => void saveToFile()}>
          {t("Save to file")}
        </button>
        <button className="btn sm ghost" onClick={snoozeFile}>
          {t("Later")}
        </button>
      </span>
    </div>
  );
}

function Menu({ close }: { close: () => void }) {
  const [imp, setImp] = useState(""),
    [armed, setArmed] = useState(false),
    [city, setCity] = useState("bcn"),
    g = useGame(),
    [exp, setExp] = useState<string | null>(null),
    expRef = useRef<HTMLTextAreaElement>(null),
    [nm, setNm] = useState(() => {
      const me = g.people.find((p) => p.founder);
      return me && me.name !== "You" ? me.name : "";
    });
  const revealExport = (text: string) => {
    const el = expRef.current;
    if (el) {
      el.focus();
      el.select();
    }
    setExp(text);
  };
  useEffect(() => {
    if (exp == null) return;
    expRef.current?.focus();
    expRef.current?.select();
  }, [exp]);
  return (
    <Backdrop close={close}>
      <div className="modal" role="dialog" aria-label={t("Game menu")}>
        <div className="row between">
          <h2>{t("Game")}</h2>
          <button className="btn ghost" onClick={close}>
            {t("Close")}
          </button>
        </div>
        <FileReminder />
        <div className="row small" style={{ gap: 8 }}>
          <span className="mute">{t("Language")}</span>
          <LangPicker />
        </div>
        <div className="row small" style={{ gap: 8 }}>
          <span className="mute">{t("Theme")}</span>
          <ThemePicker />
        </div>
        <VersionPicker />
        <div className="row small" style={{ gap: 8, flexWrap: "wrap" }}>
          <span className="mute">{t("Simulation engine")}</span>
          <span className="small">{t("Main thread")}</span>
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              close();
              void setEngineMode("worker");
            }}
          >
            {t("Open worker dashboard (experimental)")}
          </button>
        </div>
        <p className="mute small">
          {t("The game saves itself in this browser every month and when you leave. Saves stay on this device.")}
        </p>
        <div className="row">
          <button className="btn" onClick={() => toast(save() ? t("Saved.") : t("This browser blocked saving."))}>
            {t("Save now")}
          </button>
          <button
            className="btn"
            onClick={() => {
              loadLatest().catch(() => toast(t("Couldn't read the saved games in this browser.")));
              close();
            }}
          >
            {t("Load latest save")}
          </button>
          <span className="row" style={{ gap: 6 }}>
            <span
              title={tr(
                "Where you grow up: prices, salaries, holidays, taxes and the first offices are local. Money is always shown in euros.",
              )}
            >
              <PlacePicker all={false} value={placeOfCity(city)} onChange={(p) => p.city && setCity(p.city)} />
            </span>
            <span className="tiny dim">{tr("prices {{v0}}% of Barcelona's", { v0: Math.round(cityById(city).pay * 100) })}</span>
            <input
              aria-label={t("Your name")}
              placeholder={t("Your name")}
              value={nm}
              onChange={(e) => setNm(e.target.value)}
              style={{ width: 150 }}
            />
            <button
              className={"btn" + (armed ? " primary" : "")}
              onClick={() => {
                if (armed) {
                  startNew(city, nm);
                  close();
                } else setArmed(true);
              }}
            >
              {armed ? t("Click again to start over (this game stays in your saves)") : t("New game")}
            </button>
          </span>
        </div>
        {nm.trim() && nm.trim() !== g.people.find((p) => p.founder)?.name && (
          <button className="btn sm" onClick={() => dispatch({ t: "myName", v: nm })}>
            {tr("Use “{{v0}}” as my name in this game", { v0: nm.trim() })}
          </button>
        )}
        <SaveFiles close={close} />
        <BrowserSaves close={close} />
        <button
          className="btn"
          style={{ alignSelf: "flex-start" }}
          onClick={() => {
            toLanding();
            close();
          }}
        >
          {t("Main menu (title screen)")}
        </button>
        {exp == null ? (
          <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => revealExport(exportSave())}>
            {t("Show export text")}
          </button>
        ) : (
          <div className="field">
            <label htmlFor="exp">{t("Export (copy this text to keep a backup)")}</label>
            <textarea ref={expRef} id="exp" readOnly rows={3} value={exp} onFocus={(e) => e.target.select()} />
          </div>
        )}
        <button
          className="btn"
          onClick={() => {
            const text = exp ?? exportSave();
            if (!navigator.clipboard?.writeText) {
              revealExport(text);
              toast(t("Select the text and copy it."));
              return;
            }
            navigator.clipboard.writeText(text).then(
              () => toast(t("Copied.")),
              () => {
                revealExport(text);
                toast(t("Select the text and copy it."));
              },
            );
          }}
        >
          {t("Copy save")}
        </button>
        <div className="field">
          <label htmlFor="imp">{t("Import a save")}</label>
          <textarea id="imp" rows={3} value={imp} onChange={(e) => setImp(e.target.value)} placeholder={t("Paste a save here")} />
        </div>
        <button
          className="btn"
          disabled={!imp.trim()}
          onClick={() => {
            if (importSave(imp)) close();
          }}
        >
          {t("Import")}
        </button>
      </div>
    </Backdrop>
  );
}

export function App() {
  const s = useGame();
  const engineMode = useEngineMode();
  useLang();
  const tst = useToast();
  const [route, go] = useRoute();
  const [pal, setPal] = useState(false),
    [menu, setMenu] = useState(false),
    [more, setMore] = useState(false),
    [rep, setRep] = useState(false);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (engineMode === "worker") return;
      if (document.querySelector("dialog[open]")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPal((x) => !x);
        return;
      }
      const tag = (e.target as HTMLElement).tagName;
      if (/INPUT|TEXTAREA|SELECT/.test(tag) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === " " && tag !== "BUTTON") {
        e.preventDefault();
        dispatch({ t: "speed", v: s.speed ? 0 : 1 });
      }
      const n = +e.key;
      if (n >= 1 && n <= 4) dispatch({ t: "speed", v: SPEEDS[n][0] });
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [s.speed, engineMode]);
  if (onLanding())
    return (
      <>
        <Landing
          pickers={
            <>
              <LangPicker />
              <ThemePicker />
            </>
          }
        />
        <NewerSaveModal />
      </>
    );
  if (engineMode === "worker")
    return (
      <>
        <WorkerPilot />
        <NewerSaveModal />
      </>
    );
  const ins = insights(s);
  const badge: Record<string, number> = {
    mail: s.feed.filter((f) => f.mail && !f.read && !f.done).length,
    work: s.offers.length,
    team: s.inbound.length + s.jobs.reduce((a, j) => a + j.apps.length, 0),
  };
  const body = {
    mail: <Mail s={s} go={go} />,
    overview: <Overview s={s} go={go} />,
    work: <Work s={s} go={go} />,
    products: <Products s={s} go={go} />,
    research: <Research s={s} go={go} />,
    world: <World s={s} go={go} />,
    team: <Team s={s} go={go} />,
    company: <Company s={s} go={go} />,
    finance: <Finance s={s} go={go} />,
    life: <Life s={s} go={go} />,
    career: <Career s={s} />,
    countries: <Countries s={s} />,
    industries: <Industries s={s} />,
    engine: <Engine s={s} go={go} />,
    sub: <Subsidiary key={hashParam("sub") ?? ""} s={s} subId={hashParam("sub") ?? ""} go={go} />,
  }[route];
  return (
    <div className="app">
      <Top
        s={s}
        openPal={() => setPal(true)}
        openRep={() => setRep(true)}
        openInbox={() => go("mail")}
        openMenu={() => setMenu(true)}
        inboxN={unseen(s, ins).filter((i) => i.level !== "tip").length}
      />
      <nav className="nav" aria-label={t("Screens")}>
        {NAV.map((g) => (
          <Fragment key={g.k[0]}>
            {g.l && <div className="navh">{g.l()}</div>}
            {g.k.map((k) => (
              <a key={k} href={"#" + k} aria-current={route === k ? "page" : undefined}>
                <Icon name={k} />
                {t(labelOf(k))}
                {badge[k] ? <span className="badge mute">{badge[k]}</span> : null}
              </a>
            ))}
          </Fragment>
        ))}
        <div className="navfoot">
          <Hints items={[t("Space pauses"), t("1–4 change the speed"), t("⌘K opens commands"), `v${__APP_VERSION__}`]} />
          <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <LangPicker />
            <ThemePicker />
          </div>
        </div>
      </nav>
      <main className="main" id="main">
        {body}
        <footer className="mapattr">
          {tr("Maps")} ©{" "}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer noopener">
            {tr("OpenStreetMap contributors")}
          </a>
        </footer>
      </main>

      <nav className="mobilebar" aria-label={t("Screens")}>
        {PHONE.map((k) => (
          <a key={k} href={"#" + k} aria-current={route === k ? "page" : undefined}>
            <Icon name={k} size={21} />
            {t(labelOf(k))}
            {k === "mail" && badge.mail ? <span className="dotn">{badge.mail > 99 ? "99+" : badge.mail}</span> : null}
          </a>
        ))}
        <button
          type="button"
          className={"mbtn" + (PHONE.includes(route) ? "" : " on")}
          aria-haspopup="dialog"
          aria-expanded={more}
          onClick={() => setMore(true)}
        >
          <Icon name="more" size={21} />
          {tr("More")}
        </button>
      </nav>
      {more && (
        <CardModal title={tr("All screens")} close={() => setMore(false)}>
          <nav className="moregrid" aria-label={tr("All screens")}>
            {SCREENS.map(([k, l]) => (
              <a key={k} href={"#" + k} aria-current={route === k ? "page" : undefined} onClick={() => setMore(false)}>
                <Icon name={k} size={21} />
                {t(l)}
              </a>
            ))}
            <button
              type="button"
              onClick={() => {
                setMore(false);
                setPal(true);
              }}
            >
              <Icon name="search" size={21} />
              {tr("Search")}
            </button>
            <button
              type="button"
              onClick={() => {
                setMore(false);
                setMenu(true);
              }}
            >
              <Icon name="menu" size={21} />
              {tr("Save & menu")}
            </button>
          </nav>
        </CardModal>
      )}
      {pal && <Palette s={s} close={() => setPal(false)} go={go} />}
      {menu && <Menu close={() => setMenu(false)} />}
      {rep && <RepModal s={s} close={() => setRep(false)} />}
      <PersonHost s={s} go={go} />
      <HiredHost s={s} />
      <NewerSaveModal />
      {tst && (
        <div className="toast" role="status" key={tst.id}>
          {tx(tst.text)}
        </div>
      )}
    </div>
  );
}
