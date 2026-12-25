import { useState } from "react";
import type { GameState, Product } from "../../engine";
import { orgOf } from "../../engine/orgs";
import { teamLabel } from "../../engine/teamNames";
import { mobileWork, DUTIES, peopleOn, covers, allProducts } from "../../engine/work";
import { tr, tx } from "../../i18n";
import { Bar, CardModal, openDeep } from "../kit";
import { TeamCard } from "./Team";

export function ProductTeams({ s, products, pick }: { s: GameState; products: Product[]; pick?: (id: string) => void }) {
  const [id, set] = useState("");
  const selected = s.teams.find((t) => t.id === id);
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
