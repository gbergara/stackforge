import { useState } from "react";
import type { GameState, Product } from "../../engine";
import { orgOf } from "../../engine/orgs";
import { teamLabel } from "../../engine/teamNames";
import { mobileWork, DUTIES, peopleOn, covers, allProducts } from "../../engine/work";
import { tr, tx } from "../../i18n";
import { Bar, CardModal, openDeep } from "../kit";
import { SortableTable } from "../SortableTable";
import { TeamCard } from "./Team";

export function ProductTeams({
  s,
  products,
  pick,
  portfolio = false,
}: {
  s: GameState;
  products: Product[];
  pick?: (id: string) => void;
  portfolio?: boolean;
}) {
  const [id, set] = useState("");
  const selected = s.teams.find((t) => t.id === id);
  const coverage = products.map((p) => {
    const active = new Set(
      peopleOn(s, { kind: "product", id: p.id })
        .filter((x) => x.a.share > 0)
        .map((x) => x.p.id),
    );
    const rows = s.teams.flatMap((t) => {
      const a = t.alloc.find((a) => a.target.kind === "product" && a.target.id === p.id);
      if (!a) return [];
      const total = t.alloc.reduce((n, x) => n + x.share, 0);
      return [{ t, share: total ? a.share / total : 0, active: t.members.filter((m) => active.has(m)).length }];
    });
    return { p, rows };
  });
  if (portfolio)
    return (
      <section className="card pad0 scroll portfolio-teams" data-product-teams="">
        <div className="cardh" style={{ padding: "12px 14px 0" }}>
          <h3>{tr("Assigned teams")}</h3>
          <button type="button" className="alink" onClick={() => openDeep("team", { team: "teams" })}>
            {tr("Manage teams")}
          </button>
        </div>
        <SortableTable className="table portfolio-table">
          <thead>
            <tr>
              <th>{tr("Product")}</th>
              <th>{tr("Assigned teams")}</th>
              <th>{tr("Coverage")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {coverage.map(({ p, rows }) => {
              const built = rows.some(({ t, share }) => t.members.length && share > 0 && covers(t, "build"));
              return (
                <tr key={p.id}>
                  <td>
                    <button type="button" className="alink" onClick={() => pick?.(p.id)}>
                      <b>{tx(p.name)}</b>
                    </button>
                  </td>
                  <td>
                    {rows.length ? (
                      <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>
                        {rows.map(({ t, share }) => (
                          <button key={t.id} type="button" className="btn sm" onClick={() => set(t.id)}>
                            {teamLabel(t)} <b className="num">{share > 0 && share < 0.01 ? "<1%" : Math.round(share * 100) + "%"}</b>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <span className="warn small">{tr("No team assigned")}</span>
                    )}
                  </td>
                  <td className="small">
                    {!rows.length ? (
                      <span className="warn">{tr("Needs a team")}</span>
                    ) : p.frozen != null ? (
                      <span className="mute">{tr("Development frozen")}</span>
                    ) : !built ? (
                      <span className="warn">{tr("No staffed team has time allocated to building this product.")}</span>
                    ) : (
                      <span className="good">{tr("Covered")}</span>
                    )}
                  </td>
                  <td className="r">
                    <button type="button" className="btn sm ghost" onClick={() => pick?.(p.id)}>
                      {tr("Open Teams")}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </SortableTable>
        {selected && (
          <CardModal title={teamLabel(selected)} close={() => set("")}>
            <TeamCard s={s} t={selected} />
          </CardModal>
        )}
      </section>
    );
  return (
    <section className="card stack" data-product-teams="">
      <div className="cardh">
        <h3>{tr("Assigned teams")}</h3>
        <button type="button" className="alink" onClick={() => openDeep("team", { team: "teams" })}>
          {tr("Manage teams")}
        </button>
      </div>
      <span className="mute small">
        {tr("Each percentage is the share of that team’s time planned for this product. Today counts members who worked on it.")}
      </span>
      <div className="coverage-grid">
        {products.map((p) => {
          const active = new Set(
            peopleOn(s, { kind: "product", id: p.id })
              .filter((x) => x.a.share > 0)
              .map((x) => x.p.id),
          );
          const rows = s.teams.flatMap((t) => {
            const a = t.alloc.find((a) => a.target.kind === "product" && a.target.id === p.id);
            if (!a) return [];
            const total = t.alloc.reduce((n, x) => n + x.share, 0);
            return [{ t, share: total ? a.share / total : 0 }];
          });
          return (
            <div key={p.id} className="stack" style={{ minWidth: 0, gap: 6 }}>
              {pick && (
                <button type="button" className="alink" style={{ textAlign: "left" }} onClick={() => pick(p.id)}>
                  {tx(p.name)}
                </button>
              )}
              {!rows.length ? (
                <span className="warn small">{tr("No team assigned")}</span>
              ) : p.frozen != null ? (
                <span className="mute small">{tr("Development frozen")}</span>
              ) : (
                !rows.some(({ t, share }) => t.members.length && share > 0 && covers(t, "build")) && (
                  <span className="warn small">{tr("No staffed team has time allocated to building this product.")}</span>
                )
              )}
              {rows.length > 0 && (
                <div className="team-coverage-grid">
                  {rows.map(({ t, share }) => {
                    const org = orgOf(s, t);
                    const mobile =
                      t.mobileOnly ||
                      (t.members.length > 0 && t.members.every((id) => s.people.find((x) => x.id === id)?.role === "mobile"));
                    const work = mobileWork(p);
                    const n = t.members.filter((id) => active.has(id)).length;
                    return (
                      <div className="team-coverage small" key={t.id}>
                        <div className="row between">
                          <button type="button" className="alink" onClick={() => set(t.id)}>
                            {teamLabel(t)}
                          </button>
                          <b className="num">{share > 0 && share < 0.01 ? "<1%" : Math.round(share * 100) + "%"}</b>
                        </div>
                        <Bar v={share * 100} />
                        <div>
                          {mobile
                            ? tr("Mobile tasks only")
                            : t.duties?.length
                              ? DUTIES.filter((d) => t.duties?.includes(d.id))
                                  .map((d) => tr(d.l))
                                  .join(" · ")
                              : tr("All duties")}
                        </div>
                        <div className="mute">
                          {org
                            ? tr("Organization · {{name}}", { name: tx(org.name) })
                            : allProducts(t)
                              ? tr("Covers every live product")
                              : tr("Selected products")}
                        </div>
                        <div className={n ? "" : "mute"}>
                          {t.members.length
                            ? tr("Active today · {{n}} of {{total}} members", { n, total: t.members.length })
                            : tr("No members")}
                        </div>
                        {mobile && !work.feature && !work.migration && <div className="warn">{tr("No open mobile tasks")}</div>}
                        {!share && <b className="warn">{tr("No time allocated")}</b>}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {selected && (
        <CardModal title={teamLabel(selected)} close={() => set("")}>
          <TeamCard s={s} t={selected} />
        </CardModal>
      )}
    </section>
  );
}
