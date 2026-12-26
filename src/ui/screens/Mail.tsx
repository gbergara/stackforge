import { displayFeed } from "../../engine/feedText";
import { tr, tx } from "../../i18n";
import { afterChoice } from "../links";
import { openDeep } from "../kit";
import { GoLink, WhoLinks } from "../kit";
import { useRef, useState } from "react";
import { shortDate, year, type GameState } from "../../engine";
import { MAIL_CATS, mailCat, type MailCat } from "../../engine/core";
import { dispatch } from "../store";
import { ACK_DAYS, alertKey, insights, unseen, type Insight } from "../../engine/insights";

type FeedRow = ReturnType<typeof displayFeed>;
type MailEntry =
  | { id: string; kind: "alert"; alert: Insight; key: string; unseen: boolean }
  | { id: string; kind: "mail"; item: FeedRow; decision: boolean; unread: boolean };

/** Important messages as email: decisions, money, people. Kept after the news feed moves on. */
export function Mail({ s, go }: { s: GameState; go?: (x: string) => void }) {
  const [f, setF] = useState<"all" | "unread" | "decide">("all"),
    [sel, setSel] = useState("");
  // [M120] folders: one category at a time, combined with All / Unread / To decide
  const [cat, setCat] = useState<MailCat | "alerts" | "">("");
  const [showAcked, setShowAcked] = useState(false);
  const readerRef = useRef<HTMLElement>(null);
  const all = s.feed
    .filter((x) => !x.quiet)
    .map(displayFeed)
    .map((x) => (x.done && !x.read ? { ...x, read: true } : x));
  const quiet = s.feed.filter((x) => x.quiet && s.day - x.day < 7).map(displayFeed);
  const alerts = insights(s);
  const freshAlerts = unseen(s, alerts);
  const ackedN = alerts.length - freshAlerts.length;
  const goTo = go ?? ((x: string) => (typeof location !== "undefined" ? (location.hash = x) : undefined));
  const decide = (x: FeedRow) => !!x.choices?.length && !x.done;
  const byF = all.filter((x) => f === "all" || (f === "unread" ? !x.read : decide(x)));
  const alertBase = f === "decide" ? [] : f === "all" && showAcked ? alerts : freshAlerts;
  const alertEntries: MailEntry[] = alertBase.map((a, i) => {
    const key = alertKey(a);
    return { id: `alert:${key}:${i}`, kind: "alert", alert: a, key, unseen: freshAlerts.includes(a) };
  });
  const mailEntries: MailEntry[] = byF.map((x) => ({
    id: `mail:${x.id}`,
    kind: "mail",
    item: x,
    decision: decide(x),
    unread: !x.read,
  }));
  const entries =
    cat === "alerts"
      ? alertEntries
      : cat
        ? mailEntries.filter((e) => e.kind === "mail" && mailCat(e.item) === cat)
        : [...alertEntries, ...mailEntries];
  const cur = entries.find((x) => x.id === sel) ?? entries.find((e) => e.kind === "mail") ?? entries[0];
  const cats = MAIL_CATS.map((c) => {
    const xs = byF.filter((x) => mailCat(x) === c);
    return { c, n: xs.length, un: xs.filter((x) => !x.read).length };
  }).filter((x) => x.n || x.c === cat);
  const totalByF = alertEntries.length + mailEntries.length;
  const unread = all.filter((x) => !x.read).length,
    pend = all.filter(decide).length;
  const ackAlert = (a: Insight) => dispatch({ t: "ack", key: alertKey(a), level: a.level });
  const openEntry = (e: MailEntry) => {
    if (readerRef.current) readerRef.current.scrollTop = 0;
    setSel(e.id);
    if (e.kind === "mail" && !e.item.read && !e.decision) dispatch({ t: "readMail", id: e.item.id });
    if (typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 900px)").matches)
      requestAnimationFrame(() => readerRef.current?.scrollIntoView({ block: "start" }));
  };
  return (
    <div className="mailwrap">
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
          {cat !== "alerts" && (
            <button
              className="btn sm ghost"
              disabled={!unread}
              onClick={() =>
                cat
                  ? byF.filter((x) => mailCat(x) === cat && !x.read && !decide(x)).forEach((x) => dispatch({ t: "readMail", id: x.id }))
                  : dispatch({ t: "readMail", id: "", all: true })
              }
            >
              {cat ? tr("Mark {{cat}} read", { cat }) : tr("Mark all read")}
            </button>
          )}
        </div>
      </div>
      {!all.length && !alerts.length && !quiet.length ? (
        <div className="empty">
          <b>{tr("No notifications yet")}</b>
          {tr(
            "Decisions, money matters and news about your people arrive here: the pay review, budgets, resignations, offers, the bank and the tax office.",
          )}
        </div>
      ) : (
        <div className="mailcenter">
          <div className="mailpane">
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }} role="group" aria-label={tr("Category")}>
              <button className={"btn sm" + (!cat ? " primary" : " ghost")} onClick={() => setCat("")}>
                {tr("Everything ({{length}})", { length: totalByF })}
              </button>
              {alerts.length > 0 && (alertEntries.length > 0 || cat === "alerts") && (
                <button
                  className={"btn sm mailalertfilter" + (cat === "alerts" ? " primary" : " ghost")}
                  onClick={() => setCat(cat === "alerts" ? "" : "alerts")}
                >
                  {tr("Needs attention")} ({alertEntries.length})
                </button>
              )}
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
            <div className="card pad0 maillist">
              {entries.map((e) =>
                e.kind === "alert" ? (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => openEntry(e)}
                    className={"mailrow alertrow " + e.alert.level + (e.unseen ? "" : " acked")}
                    aria-current={cur?.id === e.id}
                  >
                    <span className="row between small">
                      <span className={"mailfrom" + (e.unseen ? " unread" : "")}>
                        <span className={"alertdot " + e.alert.level} aria-hidden="true" />
                        {e.unseen && <span className="sr-only">{tr("Unread")} · </span>}
                        {tr("Needs attention")}
                      </span>
                      <span className="dim tiny">{shortDate(s, s.day)}</span>
                    </span>
                    <span className={"small ell" + (e.unseen ? " unread" : "")}>{tx(e.alert.title)}</span>
                    <span className="dim tiny ell">{tx(e.alert.text)}</span>
                  </button>
                ) : (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => openEntry(e)}
                    className={"mailrow" + (e.unread ? " unread" : "")}
                    aria-current={cur?.id === e.id}
                  >
                    <span className="row between small">
                      <span className={"mailfrom" + (e.unread ? " unread" : "")}>
                        {e.unread && <span className="unreaddot" aria-hidden="true" />}
                        {e.unread && <span className="sr-only">{tr("Unread")} · </span>}
                        {e.item.from ? tx(e.item.from) : tr("Stackforge")}
                      </span>
                      <span className="dim tiny">
                        {shortDate(s, e.item.day)}
                        {year(s, e.item.day) !== year(s) ? ` ${year(s, e.item.day)}` : ""}
                      </span>
                    </span>
                    <span className={"small ell" + (e.unread ? " unread" : "")}>{tx(e.item.title)}</span>
                    <span className="dim tiny ell">
                      {!cat && <span className="mute">{tr(mailCat(e.item))} · </span>}
                      {e.decision
                        ? tr("⚑ Needs your decision · ")
                        : e.item.expired
                          ? tr("Expired · ")
                          : e.item.choices?.length
                            ? tr("✓ Answered · ")
                            : ""}
                      {tx(e.item.text)}
                    </span>
                  </button>
                ),
              )}
              {!entries.length && (
                <p className="mute small" style={{ padding: 12 }}>
                  {tr("Nothing here.")}
                </p>
              )}
            </div>
            {f === "all" && ackedN > 0 && (
              <button className="btn sm ghost" style={{ justifySelf: "start" }} onClick={() => setShowAcked(!showAcked)}>
                {showAcked ? tr("Hide acknowledged") : tr("{{hidden}} acknowledged, still true", { hidden: ackedN })}
              </button>
            )}
            {quiet.length > 0 && (
              <details className="card small mailquiet">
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
          </div>
          {cur && cur.kind === "alert" ? (
            <article ref={readerRef} key={cur.id} className={"card stack mailreader alertdetail " + cur.alert.level}>
              <div className="row between">
                <span className="small">
                  <span className="mute">{tr("From")}</span> <b>{tr("Needs attention")}</b>
                </span>
                <span className="dim small">{shortDate(s, s.day)}</span>
              </div>
              <h2 style={{ margin: 0 }}>{tx(cur.alert.title)}</h2>
              <p className="mailbody">{tx(cur.alert.text)}</p>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {cur.alert.go && (
                  <button
                    type="button"
                    className="btn sm primary"
                    onClick={() => {
                      ackAlert(cur.alert);
                      goTo(cur.alert.go!);
                    }}
                  >
                    {tr("Open")}
                  </button>
                )}
                {cur.unseen && (
                  <button
                    type="button"
                    className="btn sm ghost"
                    aria-label={tr("Dismiss: {{title}}", { title: cur.alert.title })}
                    title={tr("Hide for {{ACK_DAYS}} days, or until it gets worse", { ACK_DAYS })}
                    onClick={() => {
                      ackAlert(cur.alert);
                      setSel("");
                    }}
                  >
                    {tr("Dismiss")}
                  </button>
                )}
              </div>
            </article>
          ) : cur ? (
            <article ref={readerRef} key={cur.id} className="card stack mailreader">
              <div className="row between">
                <span className="small">
                  <span className="mute">{tr("From")}</span> <b>{cur.item.from ?? tr("Stackforge")}</b>
                </span>
                <span className="dim small">
                  {shortDate(s, cur.item.day)} {year(s, cur.item.day)}
                </span>
              </div>
              <h2 style={{ margin: 0 }}>{tx(cur.item.title)}</h2>
              <p className="mailbody">{tx(cur.item.text)}</p>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                <WhoLinks s={s} f={cur.item} />
                <GoLink s={s} f={cur.item} />
              </div>
              {cur.decision ? (
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  {cur.item.choices!.map((c, i) => (
                    <button
                      key={i}
                      className={"btn" + (i === 0 ? " primary" : "")}
                      onClick={() => {
                        const nx = afterChoice(c.action as never);
                        dispatch({ t: "resolve", feed: cur.item.id, choice: i });
                        if (nx && s.feed.some((item) => item.id === cur.item.id && item.done)) openDeep(nx.go, nx.tabs);
                      }}
                    >
                      {tx(c.label)}
                    </button>
                  ))}
                </div>
              ) : cur.item.expired ? (
                <span className="dim small">{tr("Expired: nobody answered in time")}</span>
              ) : cur.item.choices?.length ? (
                <span className="dim small">
                  {cur.item.answerIndex != null && cur.item.choices[cur.item.answerIndex]
                    ? tr("Your reply: {{reply}}", { reply: tx(cur.item.choices[cur.item.answerIndex].label) })
                    : tr("✓ Answered")}
                </span>
              ) : null}
            </article>
          ) : null}
        </div>
      )}
    </div>
  );
}
