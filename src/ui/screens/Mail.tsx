import { displayFeed } from "../../engine/feedText";
import { tr, tx } from "../../i18n";
import { afterChoice } from "../links";
import { openDeep } from "../kit";
import { GoLink, WhoLinks } from "../kit";
import { useState } from "react";
import { shortDate, year, type GameState } from "../../engine";
import { MAIL_CATS, mailCat, type MailCat } from "../../engine/core";
import { dispatch } from "../store";
import { Attention } from "./Inbox";
import { insights } from "../../engine/insights";

/** Important messages as email: decisions, money, people. Kept after the news feed moves on. */
export function Mail({ s, go }: { s: GameState; go?: (x: string) => void }) {
  const [f, setF] = useState<"all" | "unread" | "decide">("all"),
    [sel, setSel] = useState("");
  // [M120] folders: one category at a time, combined with All / Unread / To decide
  const [cat, setCat] = useState<MailCat | "">("");
  const all = s.feed
    .filter((x) => !x.quiet)
    .map(displayFeed)
    .map((x) => (x.done && !x.read ? { ...x, read: true } : x));
  const quiet = s.feed.filter((x) => x.quiet && s.day - x.day < 7).map(displayFeed);
  const alerts = insights(s);
  const goTo = go ?? ((x: string) => (typeof location !== "undefined" ? (location.hash = x) : undefined));
  const decide = (x: (typeof all)[number]) => !!x.choices?.length && !x.done;
  const byF = all.filter((x) => f === "all" || (f === "unread" ? !x.read : decide(x)));
  const list = byF.filter((x) => !cat || mailCat(x) === cat);
  const cats = MAIL_CATS.map((c) => {
    const xs = byF.filter((x) => mailCat(x) === c);
    return { c, n: xs.length, un: xs.filter((x) => !x.read).length };
  }).filter((x) => x.n || x.c === cat);
  const cur = all.find((x) => x.id === sel) ?? list[0];
  const open = (id: string) => {
    setSel(id);
    const m = all.find((x) => x.id === id);
    if (m && !m.read && !decide(m)) dispatch({ t: "readMail", id });
  };
  const unread = all.filter((x) => !x.read).length,
    pend = all.filter(decide).length;
  return (
    <>
      <div className="head slim">
        <div>
          <div className="eyebrow">
            {tr("{{unread}} unread · {{pend}} waiting for your decision · {{alerts}} alerts", {
              unread,
              pend,
              alerts: alerts.length,
            })}
          </div>
          <h1>{tr("Inbox")}</h1>
          <p className="small mute" style={{ margin: 0 }}>
            {tr("Mail, decisions, important news and money/people alerts in one place.")}
          </p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <div className="seg" role="group" aria-label={tr("Filter")}>
            {(
              [
                ["all", tr("All ({{length}})", { length: all.length })],
                ["unread", tr("Unread ({{unread}})", { unread })],
                ["decide", tr("To decide ({{pend}})", { pend })],
              ] as const
            ).map(([k, l]) => (
              <button key={k} aria-pressed={f === k} onClick={() => setF(k)}>
                {l}
              </button>
            ))}
          </div>
          <button
            className="btn sm ghost"
            disabled={!unread}
            onClick={() =>
              cat
                ? list.filter((x) => !x.read && !decide(x)).forEach((x) => dispatch({ t: "readMail", id: x.id }))
                : dispatch({ t: "readMail", id: "", all: true })
            }
          >
            {cat ? tr("Mark {{cat}} read", { cat }) : tr("Mark all read")}
          </button>
        </div>
      </div>
      {!all.length ? (
        <div className="empty">
          <b>{tr("No notifications yet")}</b>
          {tr(
            "Decisions, money matters and news about your people arrive here: the pay review, budgets, resignations, offers, the bank and the tax office.",
          )}
        </div>
      ) : (
        <div className="grid" style={{ gridTemplateColumns: "minmax(280px, 380px) 1fr", gap: 14, alignItems: "start" }}>
          <div className="stack" style={{ gap: 8 }}>
            <div className="card stack" style={{ gap: 6, padding: 10 }}>
              <Attention s={s} go={goTo} items={alerts} />
            </div>
            {quiet.length > 0 && (
              <details className="card small">
                <summary>{tr("{{n}} routine updates this week", { n: quiet.length })}</summary>
                <ul className="stack" style={{ gap: 2, margin: "6px 0 0", paddingLeft: 18 }}>
                  {quiet.map((f) => (
                    <li key={f.id}>
                      <span className="dim">{shortDate(s, f.day)}</span> {tx(f.title)}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }} role="group" aria-label={tr("Category")}>
              <button className={"btn sm" + (!cat ? " primary" : " ghost")} onClick={() => setCat("")}>
                {tr("Everything ({{length}})", { length: byF.length })}
              </button>
              {cats.map(({ c, n, un }) => (
                <button
                  key={c}
                  className={"btn sm" + (cat === c ? " primary" : " ghost")}
                  onClick={() => setCat(cat === c ? "" : c)}
                  title={un ? tr("{{un}} unread", { un }) : undefined}
                >
                  {tr(c)} ({n}){un ? <b style={{ color: cat === c ? undefined : "var(--acc)" }}> ·{un}</b> : null}
                </button>
              ))}
            </div>
            <div className="card pad0" style={{ maxHeight: "70vh", overflow: "auto" }}>
              {list.map((x) => (
                <button
                  key={x.id}
                  onClick={() => open(x.id)}
                  className="mailrow"
                  aria-current={cur?.id === x.id}
                  style={{
                    display: "grid",
                    gap: 2,
                    width: "100%",
                    textAlign: "left",
                    padding: "10px 12px",
                    border: 0,
                    borderBottom: "1px solid var(--line)",
                    background: cur?.id === x.id ? "var(--panel2)" : "transparent",
                    color: "inherit",
                    cursor: "pointer",
                  }}
                >
                  <span className="row between small">
                    <span style={{ fontWeight: x.read ? 400 : 700 }}>
                      {!x.read && <span style={{ color: "var(--acc)" }}>● </span>}
                      {x.from ? tx(x.from) : tr("Stackforge")}
                    </span>
                    <span className="dim tiny">
                      {shortDate(s, x.day)}
                      {year(s, x.day) !== year(s) ? ` ${year(s, x.day)}` : ""}
                    </span>
                  </span>
                  <span className="small ell" style={{ fontWeight: x.read ? 400 : 600 }}>
                    {tx(x.title)}
                  </span>
                  <span className="dim tiny ell">
                    {!cat && <span className="mute">{tr(mailCat(x))} · </span>}
                    {decide(x)
                      ? tr("⚑ Needs your decision · ")
                      : x.expired
                        ? tr("Expired · ")
                        : x.choices?.length
                          ? tr("✓ Answered · ")
                          : ""}
                    {tx(x.text)}
                  </span>
                </button>
              ))}
              {!list.length && (
                <p className="mute small" style={{ padding: 12 }}>
                  {tr("Nothing here.")}
                </p>
              )}
            </div>
          </div>
          {cur && (
            <article className="card stack" style={{ gap: 10 }}>
              <div className="row between">
                <span className="small">
                  <span className="mute">{tr("From")}</span> <b>{cur.from ?? tr("Stackforge")}</b>
                </span>
                <span className="dim small">
                  {shortDate(s, cur.day)} {year(s, cur.day)}
                </span>
              </div>
              <h2 style={{ margin: 0 }}>{tx(cur.title)}</h2>
              <p style={{ whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{tx(cur.text)}</p>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                <WhoLinks s={s} f={cur} />
                <GoLink s={s} f={cur} />
              </div>
              {decide(cur) ? (
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  {cur.choices!.map((c, i) => (
                    <button
                      key={i}
                      className={"btn" + (i === 0 ? " primary" : "")}
                      onClick={() => {
                        const nx = afterChoice(c.action as never);
                        dispatch({ t: "resolve", feed: cur.id, choice: i });
                        if (nx && s.feed.some((item) => item.id === cur.id && item.done)) openDeep(nx.go, nx.tabs);
                      }}
                    >
                      {tx(c.label)}
                    </button>
                  ))}
                </div>
              ) : cur.expired ? (
                <span className="dim small">{tr("Expired: nobody answered in time")}</span>
              ) : cur.choices?.length ? (
                <span className="dim small">
                  {cur.answerIndex != null && cur.choices[cur.answerIndex]
                    ? tr("Your reply: {{reply}}", { reply: tx(cur.choices[cur.answerIndex].label) })
                    : tr("✓ Answered")}
                </span>
              ) : null}
            </article>
          )}
        </div>
      )}
    </>
  );
}
