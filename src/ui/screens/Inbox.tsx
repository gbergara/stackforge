import { displayFeed } from "../../engine/feedText";
import { tr, tx } from "../../i18n";
import { afterChoice } from "../links";
import { openDeep } from "../kit";
import { GoLink, WhoLinks } from "../kit";
import type { GameState } from "../../engine";
import { shortDate } from "../../engine";
import { alertKey, unseen, ACK_DAYS, type Insight } from "../../engine/insights";
import { useState } from "react";
import { dispatch } from "../store";
import type { Go } from "../kit";

export function Attention({ s, go, items }: { s: GameState; go: Go; items: Insight[] }) {
  const [showAll, setShowAll] = useState(false);
  const fresh = unseen(s, items),
    hidden = items.length - fresh.length;
  const list = showAll ? items : fresh;
  const ack = (i: Insight) => dispatch({ t: "ack", key: alertKey(i), level: i.level });
  return (
    <section className="stack" aria-label={tr("Needs attention")}>
      <div className="railh">
        <h3>{tr("Needs attention")}</h3>
        <span className={"badge" + (fresh.length ? "" : " mute")}>{fresh.length}</span>
      </div>
      {list.length ? (
        list.slice(0, 8).map((i) => {
          const seen = !fresh.includes(i);
          return (
            <div key={i.title} className={"alert " + i.level} style={seen ? { opacity: 0.6 } : undefined}>
              <div>
                <b>{tx(i.title)}</b>
                <p>{tx(i.text)}</p>
              </div>
              <div className="stack" style={{ gap: 4 }}>
                {i.go && (
                  <button
                    className="btn sm"
                    onClick={() => {
                      ack(i);
                      go(i.go!);
                    }}
                  >
                    {tr("Open")}
                  </button>
                )}
                {!seen && (
                  <button
                    className="btn sm ghost"
                    aria-label={tr("Dismiss: {{title}}", { title: i.title })}
                    title={tr("Hide for {{ACK_DAYS}} days, or until it gets worse", { ACK_DAYS })}
                    onClick={() => ack(i)}
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>
          );
        })
      ) : (
        <p className="mute small">{hidden ? tr("You've seen everything.") : tr("Nothing urgent. Keep an eye on cash and customers.")}</p>
      )}
      {hidden > 0 && (
        <button className="btn sm ghost" style={{ justifySelf: "start" }} onClick={() => setShowAll(!showAll)}>
          {showAll ? tr("Hide acknowledged") : tr("{{hidden}} acknowledged, still true", { hidden })}
        </button>
      )}
    </section>
  );
}

export function Inbox({ s, open, limit = 25 }: { s: GameState; open: number; limit?: number }) {
  const items = [...s.feed.filter((f) => f.choices && !f.done), ...s.feed.filter((f) => !(f.choices && !f.done) && !f.quiet)]
    .slice(0, limit)
    .map(displayFeed);
  // [#31] routine news from the last week, grouped
  const quiet = s.feed.filter((f) => f.quiet && s.day - f.day < 7).map(displayFeed);
  return (
    <section className="stack" aria-label={tr("News")}>
      <div className="railh">
        <h3>{tr("Inbox")}</h3>
        {open ? <span className="badge">{tr("{{open}} to decide", { open })}</span> : null}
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
      <div className="feed">
        {items.map((f) => (
          <article key={f.id} className={"news " + (f.choices && !f.done ? "decision" : f.type)}>
            <div className="t">
              <span>{tx(f.title)}</span>
              <time>{shortDate(s, f.day)}</time>
            </div>
            <p style={{ whiteSpace: "pre-line" }}>{tx(f.text)}</p>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {f.choices && !f.done && <WhoLinks s={s} f={f} />}
              <GoLink s={s} f={f} />
            </div>
            {f.choices && !f.done && (
              <div className="acts">
                {f.choices.map((c, i) => (
                  <button
                    key={i}
                    className={"btn sm" + (i === 0 ? " primary" : "")}
                    onClick={() => {
                      const nx = afterChoice(c.action as never);
                      dispatch({ t: "resolve", feed: f.id, choice: i });
                      if (nx && s.feed.some((item) => item.id === f.id && item.done)) openDeep(nx.go, nx.tabs);
                    }}
                  >
                    {tx(c.label)}
                  </button>
                ))}
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
