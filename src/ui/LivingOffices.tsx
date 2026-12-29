import { useState } from "react";
import { useClock } from "./store";
import { tr, tx } from "../i18n";
import { Av, Pill, Tabs, useDeepTab } from "./kit";
import { Flag, openPerson } from "./face";
import { Office } from "./office";
import { officeName } from "../engine/offices";
import { CNAME } from "../engine/data/people";
import { cityById, homeCityOf } from "../engine/data/offices";
import { livingStatus, officeLocalTime, officeSceneShape, officeSummary, remoteGroups, utcLabel } from "../engine/livingOffice";
import type { PresenceKind, PresenceTone } from "../engine/livingOffice";
import { titleOf } from "../engine/people";
import { gearById, PERKS } from "../engine/data/gear";
import { engOf } from "../engine/ledger";
import { ENG_L } from "../engine/employment";
import { fmt$ } from "../engine";
import type { GameState, Office as OfficeRec, Person } from "../engine";

const toneK = (t: PresenceTone) => (t === "good" ? "good" : t === "warn" ? "warn" : t === "bad" ? "bad" : t === "info" ? "info" : "");
const kindOf = (s: GameState, o: OfficeRec) =>
  s.hq === o.id
    ? tr("HQ")
    : o.leaseTo != null
      ? tr("Acquired office")
      : o.kind === "cowork"
        ? tr("Coworking")
        : o.own
          ? tr("Owned office")
          : tr("Branch");
const perkIcon = (group: string) =>
  group === "coffee"
    ? "☕"
    : group === "plants"
      ? "🌿"
      : group === "games"
        ? "🎮"
        : group === "library"
          ? "📚"
          : group === "ac"
            ? "❄️"
            : group === "booths"
              ? "☎️"
              : "✦";
const gearLine = (p: Person) => {
  const pc = gearById(p.gear.pc),
    mon = gearById(p.gear.mon),
    desk = gearById(p.gear.desk),
    chair = gearById(p.gear.chair);
  const screen = `${p.gear.monN > 1 ? `${p.gear.monN} × ` : ""}${mon.brand} ${tx(mon.name)}`;
  return [p.gear.pc ? `${pc.brand} ${tx(pc.name)}` : "", screen, tx(desk.name), tx(chair.name)].filter(Boolean).join(" · ");
};
const STATUS_ORDER: Record<PresenceKind, number> = {
  onsite: 0,
  hybrid: 1,
  notice: 2,
  course: 3,
  sick: 4,
  vacation: 5,
  service: 6,
  off: 7,
  remote: 8,
};

function PersonRow({
  s,
  p,
  status,
}: {
  s: GameState;
  p: Person;
  status?: { label: string; tone: PresenceTone; atDesk: boolean; kind: PresenceKind };
}) {
  const team = s.teams.find((t) => t.members.includes(p.id));
  const name = p.founder ? tr("You") : p.name;
  const gear = gearLine(p);
  const eng = engOf(s, p);
  const engTag = eng === "employee" ? null : eng === "eor" ? tr("EOR") : tx(ENG_L[eng]);
  return (
    <button
      type="button"
      className={"living-person" + (status && !status.atDesk ? " away" : "")}
      onClick={() => openPerson(p.id)}
      title={`${tr("{{name}}: open card", { name })} — ${gear}`}
    >
      <Av p={p} plain shirt={team?.color} />
      <span className="who">
        <b>{name}</b>
        <small>{titleOf(p)}</small>
        <small className="gear">{gear}</small>
      </span>
      {(status || engTag) && (
        <span className="living-tags">
          {engTag && <Pill k={eng === "eor" ? "info" : "warn"}>{engTag}</Pill>}
          {status && <Pill k={toneK(status.tone)}>{status.label}</Pill>}
        </span>
      )}
    </button>
  );
}

/** [#267] Living offices: one animated scene per office, local time, real avatars, desks/gear and remote strip. */
export function LivingOffices({ s }: { s: GameState }) {
  useClock();
  const [sel, setSel] = useState("");
  const [view, setView] = useDeepTab<"offices" | "remote">("livingoffice", "offices");
  const [paused, setPaused] = useState(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const hour = s.acc * 24;
  const office = s.offices.find((o) => o.id === sel) ?? s.offices.find((o) => o.id === s.hq) ?? s.offices[0] ?? null;
  const summary = office ? officeSummary(s, office, hour) : null;
  const homeLocal = officeLocalTime(s, homeCityOf(s), hour);
  const founder = s.people.find((p) => p.founder);
  const homeRoster = !office && founder ? [{ p: founder, status: livingStatus(s, founder, homeLocal.working) }] : [];
  const roster = summary?.roster ?? homeRoster;
  const sortedRoster = [...roster].sort((a, b) => STATUS_ORDER[a.status.kind] - STATUS_ORDER[b.status.kind]);
  const local = summary?.local ?? homeLocal;
  const present = roster.filter((x) => x.status.atDesk).length;
  const away = roster.filter((x) => !x.status.atDesk && x.status.kind !== "off").length;
  const off = roster.filter((x) => x.status.kind === "off").length;
  const remotes = remoteGroups(s, hour);
  const remoteCount = remotes.reduce((a, g) => a + g.members.length, 0);
  const shape = office ? officeSceneShape(office) : null;
  const tenant = summary?.tenant ?? null;
  const seats = shape ? shape.ownDesks : 1;
  const overflow = Math.max(0, present - seats);
  const tenantLabel = tenant
    ? tenant.whole
      ? tr("Let to {{who}} · {{desks}} desks", { who: tenant.who, desks: tenant.desks })
      : tr("{{desks}} desks sublet to {{who}}", { desks: tenant.desks, who: tenant.who })
    : "";
  const city = cityById(office ? office.city : homeCityOf(s));
  const kind = office ? kindOf(s, office) : tr("Home office");
  const sceneName = office ? tx(officeName(office)) : tr("Home office");
  const ownedPerks = PERKS.filter((k) => s.perks.includes(k.id));
  const period = !local.workday ? tr("Weekend") : local.working ? tr("Working hours") : tr("After hours");
  const sceneLabel = tr("Living office scene for {{name}}: {{present}} at desks, local time {{time}}", {
    name: sceneName,
    present,
    time: local.clock,
  });
  return (
    <div className="stack living" style={{ gap: 12 }}>
      <div className="subtabs" style={{ marginBottom: 0 }}>
        <Tabs
          tabs={[
            ["offices", tr("Office scenes")],
            ["remote", tr("Remote team ({{n}})", { n: remoteCount })],
          ]}
          cur={view}
          set={setView}
        />
      </div>
      {view === "offices" ? (
        <>
          {s.offices.length > 0 && (
            <div className="living-switch" role="group" aria-label={tr("Choose an office")}>
              {s.offices.map((o) => {
                const c = cityById(o.city);
                return (
                  <button
                    key={o.id}
                    type="button"
                    className="living-officebtn"
                    aria-pressed={office?.id === o.id}
                    onClick={() => setSel(o.id)}
                  >
                    <Flag cc={c.cc} />
                    <span className="living-officetext">
                      <b>{tx(officeName(o))}</b>
                      <small>
                        {tx(c.l)} · {kindOf(s, o)}
                        {o.sublet
                          ? ` · ${
                              o.sublet.whole
                                ? tr("Let to {{who}} · {{desks}} desks", { who: o.sublet.who, desks: o.sublet.desks })
                                : tr("{{desks}} desks sublet to {{who}}", { desks: o.sublet.desks, who: o.sublet.who })
                            }`
                          : ""}
                      </small>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          <section className="card pad0 living-scene-card" aria-label={tr("Living office scene")} data-living-office={office?.id ?? "home"}>
            <div className="living-scene-head">
              <div>
                <div className="eyebrow">
                  <Flag cc={city.cc} /> {tx(city.l)} · {tx(CNAME[city.cc] ?? city.cc)} · {kind}
                </div>
                <h3 style={{ margin: "2px 0" }}>{sceneName}</h3>
                <span className="small mute">
                  {tr("Local time {{time}} · {{tz}} · {{period}}", {
                    time: local.clock,
                    tz: utcLabel(local.offset),
                    period,
                  })}
                </span>
              </div>
              <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                {tenant && <Pill k="info">{tenantLabel}</Pill>}
                <Pill k={local.working ? "good" : ""}>{local.working ? tr("Open now") : tr("Closed")}</Pill>
                <button type="button" className="btn sm" aria-pressed={paused} onClick={() => setPaused((p) => !p)}>
                  {paused ? tr("Play animation") : tr("Pause animation")}
                </button>
              </div>
            </div>
            <div className="living-scene">
              <Office officeId={office?.id} home={!office} paused={paused} onPerson={openPerson} label={sceneLabel} />
            </div>
            <div className="living-counts">
              {office && <span>{tr("{{m2}} m² · {{desks}} desks", { m2: Math.round(office.m2), desks: office.desks })}</span>}
              {tenant && <span className="good">{tenantLabel}</span>}
              <span>{tr("{{n}} at desks", { n: present })}</span>
              <span>{tr("{{n}} away", { n: away })}</span>
              {off > 0 && <span>{tr("{{n}} after hours", { n: off })}</span>}
              <span>{tr("{{n}} remote", { n: remoteCount })}</span>
              {overflow > 0 && (
                <span className="warn">
                  {tr("Showing {{shown}} of {{total}} at desks; everyone is listed below.", {
                    shown: seats,
                    total: present,
                  })}
                </span>
              )}
            </div>
            {tenant && office?.sublet && (
              <div className="living-sublet">
                <b>{tenantLabel}</b>
                <span className="good">{tr("+{{v0}}/month", { v0: fmt$(office.sublet.rent) })}</span>
                {office.sublet.kind ? <span className="dim">{office.sublet.kind}</span> : null}
              </div>
            )}
            <div className="living-perks">
              <div className="eyebrow">{tr("Perks in this office")}</div>
              {ownedPerks.length ? (
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  {ownedPerks.map((k) => (
                    <Pill key={k.id} k="acc" title={tx(k.note)}>
                      {perkIcon(k.group)} {tx(k.name)} · +{k.morale}
                    </Pill>
                  ))}
                </div>
              ) : (
                <span className="small mute">{tr("No office perks yet.")}</span>
              )}
            </div>
          </section>
          <section className="card stack living-roster-card">
            <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
              <div>
                <h3 style={{ margin: 0 }}>
                  {office
                    ? tr("People in this office ({{n}})", { n: roster.length })
                    : tr("Home office team ({{n}})", { n: roster.length })}
                </h3>
                <span className="small mute">{tr("Click anyone to open their card.")}</span>
              </div>
              <span className="dim tiny">{tr("Current equipment and presence for this office.")}</span>
            </div>
            {sortedRoster.length ? (
              <div className="living-roster">
                {sortedRoster.map(({ p, status }) => (
                  <PersonRow key={p.id} s={s} p={p} status={status} />
                ))}
              </div>
            ) : (
              <p className="mute small" style={{ margin: 0 }}>
                {tr("Nobody is assigned to this office yet.")}
              </p>
            )}
          </section>
        </>
      ) : (
        <section className="card stack living-remote" aria-label={tr("Remote team")}>
          <div>
            <h3 style={{ margin: 0 }}>{tr("Remote team ({{n}})", { n: remoteCount })}</h3>
            <span className="small mute">{tr("Grouped by country and timezone, outside the office desks.")}</span>
          </div>
          {remotes.length ? (
            remotes.map((g) => (
              <div key={g.key} className="living-remote-group">
                <div className="living-remote-head">
                  <Flag cc={g.cc} />
                  <b>{tx(g.country)}</b>
                  <span className="dim tiny">{tr("{{tz}} · local time {{time}}", { tz: utcLabel(g.offset), time: g.local.clock })}</span>
                  <span className="dim tiny">· {tr("{{n}} remote", { n: g.members.length })}</span>
                </div>
                <div className="living-remote-people">
                  {g.members.map(({ p, status }) => (
                    <PersonRow key={p.id} s={s} p={p} status={status} />
                  ))}
                </div>
              </div>
            ))
          ) : (
            <p className="mute small" style={{ margin: 0 }}>
              {tr("No remote staff yet.")}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
