import { useState } from "react";
import { tr, tx } from "../i18n";
import { Av, Pill } from "./kit";
import { Flag, openPerson } from "./face";
import { Office } from "./office";
import { officeName } from "../engine/offices";
import { CNAME } from "../engine/data/people";
import { cityById, homeCityOf } from "../engine/data/offices";
import { livingStatus, officeLocalTime, officeSummary, remoteGroups, SCENE_SEATS, utcLabel } from "../engine/livingOffice";
import type { PresenceKind, PresenceTone } from "../engine/livingOffice";
import { titleOf } from "../engine/people";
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
  compact = false,
}: {
  s: GameState;
  p: Person;
  status?: { label: string; tone: PresenceTone; atDesk: boolean; kind: PresenceKind };
  compact?: boolean;
}) {
  const team = s.teams.find((t) => t.members.includes(p.id));
  const name = p.founder ? tr("You") : p.name;
  const visibleStatus = status && !(compact && status.kind === "remote" && status.label === tr("Remote")) ? status : null;
  return (
    <button
      type="button"
      className={"living-person" + (compact ? " compact" : "") + (status && !status.atDesk ? " away" : "")}
      onClick={() => openPerson(p.id)}
      title={tr("{{name}}: open card", { name })}
    >
      <Av p={p} plain shirt={team?.color} />
      <span className="who">
        <b>{name}</b>
        {!compact && <small>{titleOf(p)}</small>}
      </span>
      {visibleStatus && <Pill k={toneK(visibleStatus.tone)}>{visibleStatus.label}</Pill>}
    </button>
  );
}

/** [#267] Living offices: one animated scene per office, local time, real avatars, desks/gear and remote strip. */
export function LivingOffices({ s }: { s: GameState }) {
  const [sel, setSel] = useState("");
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
  const layout = office ? (office.kind === "cowork" ? "cowork" : "office") : "home";
  const seats = SCENE_SEATS[layout];
  const overflow = Math.max(0, present - seats);
  const city = cityById(office ? office.city : homeCityOf(s));
  const kind = office ? kindOf(s, office) : tr("Home office");
  const sceneName = office ? officeName(office) : tr("Home office");
  const period = !local.workday ? tr("Weekend") : local.working ? tr("Working hours") : tr("After hours");
  const sceneLabel = tr("Living office scene for {{name}}: {{present}} at desks, local time {{time}}", {
    name: sceneName,
    present,
    time: local.clock,
  });
  return (
    <div className="stack living" style={{ gap: 12 }}>
      {s.offices.length > 0 && (
        <div className="living-switch" role="group" aria-label={tr("Choose an office")}>
          {s.offices.map((o) => {
            const c = cityById(o.city);
            return (
              <button key={o.id} type="button" className="living-officebtn" aria-pressed={office?.id === o.id} onClick={() => setSel(o.id)}>
                <Flag cc={c.cc} />
                <span className="living-officetext">
                  <b>{officeName(o)}</b>
                  <small>
                    {tx(c.l)} · {kindOf(s, o)}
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
            <span className="small mute">{tr("Local time {{time}} · {{period}}", { time: local.clock, period })}</span>
          </div>
          <div className="row" style={{ gap: 8, alignItems: "center" }}>
            <Pill k={local.working ? "good" : ""}>{local.working ? tr("Open") : tr("Closed")}</Pill>
            <button type="button" className="btn sm" aria-pressed={paused} onClick={() => setPaused((p) => !p)}>
              {paused ? tr("Play animation") : tr("Pause animation")}
            </button>
          </div>
        </div>
        <div className="living-scene">
          <Office officeId={office?.id} home={!office} paused={paused} onPerson={openPerson} label={sceneLabel} />
        </div>
        <div className="living-counts">
          <span>{tr("{{n}} at desks", { n: present })}</span>
          <span>{tr("{{n}} away", { n: away })}</span>
          {off > 0 && <span>{tr("{{n}} after hours", { n: off })}</span>}
          <span>{tr("{{n}} remote", { n: remoteCount })}</span>
          {overflow > 0 && (
            <span className="warn">
              {tr("Showing {{shown}} of {{total}} at desks; everyone is listed below.", { shown: seats, total: present })}
            </span>
          )}
        </div>
      </section>
      <div className="living-columns">
        <section className="card stack living-roster-card">
          <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
            <div>
              <h3 style={{ margin: 0 }}>
                {office ? tr("People in this office ({{n}})", { n: roster.length }) : tr("Home office team ({{n}})", { n: roster.length })}
              </h3>
              <span className="small mute">{tr("Click anyone to open their card.")}</span>
            </div>
            <span className="dim tiny">{tr("On-site and hybrid staff; remote staff are below.")}</span>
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
                    <PersonRow key={p.id} s={s} p={p} status={status} compact />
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
      </div>
    </div>
  );
}
