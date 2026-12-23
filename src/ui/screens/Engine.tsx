import { tr } from "../../i18n";
import { DOCS } from "../../engine/docs";
import { useState } from "react";
import { Tabs } from "../kit";
import type { Props } from "../kit";

export function Engine({ s }: Props) {
  const groups = [...new Set(DOCS.map((d) => d.grp))];
  const [g0, setG] = useState(groups[0]), [q, setQ] = useState("");
  const shown = q ? groups : [g0];
  const match = (d: (typeof DOCS)[number]) => !q || (d.name + d.drives + d.ref + d.f).toLowerCase().includes(q.toLowerCase());
  return <>
    <div className="head slim"><div><div className="eyebrow">{tr("{{length}} models, each with its source", { length: DOCS.length })}</div><h1>{tr("Engine")}</h1></div><input type="search" placeholder={tr("Search formulas…")} value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 240 }} aria-label={tr("Search formulas")} /></div>
    {!q && <Tabs tabs={groups.map((g) => [g, `${g} (${DOCS.filter((d) => d.grp === g).length})`] as [string, string])} cur={g0} set={setG} />}
    <div className="stack" style={{ gap: 22, marginTop: 12 }}>{shown.map((g) => DOCS.some((d) => d.grp === g && match(d)) && <section key={g} className="stack">{q && <h2>{g}</h2>}<div className="docs">{DOCS.filter((d) => d.grp === g && match(d)).map((d) => <article key={d.id} className="card doc">
      <div className="stack" style={{ gap: 6 }}><h3>{d.name}</h3><p className="mute small">{d.drives}</p>{d.p.length > 0 && <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{d.p.map(([k, v]) => <li key={k}><b>{k}</b>: {v}</li>)}</ul>}<p className="dim tiny">{d.ref}</p>{d.links && <div className="row tiny" style={{ gap: 10 }}><span className="mute">{tr("Learn more:")}</span>{d.links.map(([l, u]) => <a key={u} href={u} target="_blank" rel="noreferrer">{l}</a>)}</div>}{d.live && <span className="live">{d.live(s)}</span>}</div>
      <pre>{d.f}</pre></article>)}</div></section>)}</div>
  </>;
}
