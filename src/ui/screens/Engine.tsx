import { refLink, splitRefs } from "../refs";
import { hashParam, useDeepTab } from "../kit";
import { tr, tx } from "../../i18n";
import { DOCS } from "../../engine/docs";
import { useState } from "react";
import { Tabs } from "../kit";
import type { Props } from "../kit";

export function Engine({ s }: Props) {
  const groups = [...new Set(DOCS.map((d) => d.grp))];
  const [g0, setG] = useDeepTab<string>("group", groups[0]),
    [q, setQ] = useState(() => DOCS.find((d) => d.id === hashParam("model"))?.name ?? "");
  const query = q.trim().toLowerCase();
  const matches = DOCS.filter((d) =>
    query
      ? [d.grp, d.id, d.name, tx(d.name), d.drives, tx(d.drives), d.ref, d.f, tx(d.f), ...d.p.flat()]
          .join(" ")
          .toLowerCase()
          .includes(query)
      : d.grp === g0,
  );

  return (
    <>
      <div className="head slim">
        <div>
          <div className="eyebrow">{tr("{{length}} models, each with its source", { length: DOCS.length })}</div>
          <h1>{tr("Engine")}</h1>
        </div>
        <input
          type="search"
          placeholder={tr("Search formulas…")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label={tr("Search formulas")}
        />
      </div>
      <section className="card stack" style={{ gap: 6, marginBottom: 12 }}>
        <h2>{tr("How the simulation works")}</h2>
        <p>
          {tr(
            "This is a read-only guide. Each day, the game updates your team, products and finances. The same starting seed and decisions produce the same results.",
          )}
        </p>
        <p className="small mute">
          {tr(
            "Choose a topic or search across all models. Open a formula to see its inputs, then follow the sources to explore the method.",
          )}
        </p>
      </section>
      {query ? (
        <button className="btn sm" onClick={() => setQ("")}>
          {tr("Clear search")}
        </button>
      ) : (
        <Tabs
          tabs={groups.map(
            (g) => [g, tr("{{v0}} ({{v1}})", { v0: tr(g), v1: DOCS.filter((d) => d.grp === g).length })] as [string, string],
          )}
          cur={g0}
          set={setG}
        />
      )}
      {!matches.length && <p role="status">{tr("No matching models. Try another term.")}</p>}
      <div className="stack" style={{ gap: 22, marginTop: 12 }}>
        {groups.map((g) => {
          const models = matches.filter((d) => d.grp === g);
          if (!models.length) return null;
          return (
            <section key={g} className="stack">
              {query && <h2>{tr(g)}</h2>}
              <div className="docs">
                {models.map((d) => (
                  <article key={d.id} className="card doc">
                    <div className="stack" style={{ gap: 6 }}>
                      <h3>{tx(d.name)}</h3>
                      <p className="small">{tx(d.drives)}</p>
                      {d.live && <span className="live">{d.live(s)}</span>}
                      <ul className="mute small refs">
                        {splitRefs(d.ref).map((r) => {
                          const u = refLink(r);
                          return (
                            <li key={r}>
                              {tx(r)}
                              {u && (
                                <>
                                  {" "}
                                  <a href={u} target="_blank" rel="noreferrer">
                                    {u.includes("scholar.google") ? tr("find it ↗") : tr("open ↗")}
                                  </a>
                                </>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                      {d.links && (
                        <div className="row small" style={{ gap: 10, flexWrap: "wrap" }}>
                          <span className="mute">{tr("Learn more:")}</span>
                          {d.links.map(([l, u]) => (
                            <a key={u} href={u} target="_blank" rel="noreferrer">
                              {tx(l)}
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                    <details open={d.id === hashParam("model") || undefined} style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                      <summary style={{ cursor: "pointer", paddingBlock: 6 }}>{tr("Formula and inputs")}</summary>
                      <pre>{tx(d.f)}</pre>
                      {d.p.length > 0 && (
                        <ul className="small" style={{ paddingLeft: 18 }}>
                          {d.p.map(([k, v]) => (
                            <li key={k}>
                              <b>{tx(k)}</b>: {typeof v === "string" ? tx(v) : v}
                            </li>
                          ))}
                        </ul>
                      )}
                    </details>
                  </article>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
