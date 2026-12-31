// [#267] Living offices: per-office local time, presence and remote grouping for the animated office scenes.
// Local time is approximated from city longitude (UTC ≈ round(lon / 15 h), no DST or political timezone database):
// enough for sky, daylight and "are they at their desks", not a clock for appointments. Presence uses the existing
// engine states (sick, holiday, armed service, training away, notice, work mode and schedule); no new save fields.
import { tr } from "../i18n/core";
import type { GameState, Office, Person } from "../engine/types";
import { CNAME } from "../engine/data/people";
import { CITY_COORDS } from "../engine/data/cityCoords";
import { citiesIn } from "../engine/data/offices";
import { dow } from "../engine/core";
import { onVacation } from "../engine/people";
import { SCHED_DAYS } from "../engine/people";

/** Tenant desks in an office: sublet desks (or the whole office when let). */
export interface OfficeTenant {
  who: string;
  desks: number;
  whole: boolean;
}
export function officeTenant(o: Pick<Office, "desks"> & { sublet?: Office["sublet"] }): OfficeTenant | null {
  if (!o.sublet) return null;
  const desks = Math.max(1, Math.round(o.desks || 1)),
    n = Math.max(0, Math.min(desks, Math.round(o.sublet.desks || 0)));
  if (n <= 0) return null;
  return { who: o.sublet.who, desks: n, whole: !!o.sublet.whole || n >= desks };
}

/** Shape of a generated living-office scene: more m² expands the floor, and every desk is drawn. */
export interface OfficeSceneShape {
  gw: number;
  gh: number;
  cols: number;
  rows: number;
  desks: number;
  /** Desks reserved for a subtenant (whole-office lets count every desk). */
  subletDesks: number;
  /** Desks our own staff can use. */
  ownDesks: number;
  m2: number;
  tenant: OfficeTenant | null;
}
export function officeSceneShape(o: Pick<Office, "kind" | "m2" | "desks"> & { sublet?: Office["sublet"] }): OfficeSceneShape {
  const desks = Math.max(1, Math.round(o.desks || 1)),
    m2 = Math.max(20, Math.round(o.m2 || 80)),
    tenant = officeTenant(o),
    subletDesks = tenant?.desks ?? 0,
    ownDesks = Math.max(0, desks - subletDesks),
    cols = Math.max(1, Math.ceil(Math.sqrt(desks * (o.kind === "cowork" ? 1.25 : 1.45)))),
    rows = Math.ceil(desks / cols),
    deskW = 2.7,
    deskH = 3,
    needW = cols * deskW + 4,
    needH = rows * deskH + 4,
    // m² adds floor space around the desks so two same-sized teams in bigger offices get a visibly bigger scene.
    extra = Math.max(1, Math.sqrt((m2 * 1.1) / (needW * needH)));
  return {
    gw: Math.max(12, Math.ceil(needW * extra)),
    gh: Math.max(9, Math.ceil(needH * extra)),
    cols,
    rows,
    desks,
    subletDesks,
    ownDesks,
    m2,
    tenant,
  };
}

/** UTC offset in whole hours from a city's longitude (solar-time approximation; ambience only). */
export function cityOffset(cityId: string): number {
  const lon = CITY_COORDS[cityId]?.[1] ?? 0;
  return Math.max(-12, Math.min(14, Math.round(lon / 15)));
}
/** UTC offset for a country's first mapped city; used for remote groups by country/timezone. */
export function countryOffset(cc: string): number {
  const c = citiesIn(cc).find((x) => CITY_COORDS[x.id]);
  return c ? cityOffset(c.id) : 0;
}
/** The packed game work window from the schedule preference (same thresholds as the Overview office). */
export function scheduleWindow(hours: number): [number, number] {
  return hours >= 12 ? [8, 21] : hours >= 10 ? [9, 20] : hours >= 8 ? [9, 18] : [9, 15];
}
export interface OfficeLocalTime {
  offset: number;
  hour: number;
  minutes: number;
  clock: string;
  weekday: number;
  workday: boolean;
  working: boolean;
  hours: [number, number];
}
/** Local clock, local weekday and working state at a UTC offset for the current game moment. */
export function offsetLocalTime(s: GameState, offset: number, hour = s.acc * 24): OfficeLocalTime {
  const raw = hour + offset,
    dayShift = Math.floor(raw / 24),
    local = raw - dayShift * 24,
    h = Math.floor(local),
    minutes = Math.floor((local - h) * 60),
    weekday = (((dow(s) + dayShift) % 7) + 7) % 7,
    hours = scheduleWindow(s.sched.hours),
    workday = (SCHED_DAYS[s.sched.days].d as readonly number[]).includes(weekday),
    working = workday && local >= hours[0] && local < hours[1];
  return {
    offset,
    hour: local,
    minutes,
    clock: `${String(h).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`,
    weekday,
    workday,
    working,
    hours,
  };
}
/** Local time for an office in `cityId`. */
export const officeLocalTime = (s: GameState, cityId: string, hour = s.acc * 24) => offsetLocalTime(s, cityOffset(cityId), hour);

export type PresenceKind = "onsite" | "hybrid" | "remote" | "sick" | "vacation" | "notice" | "service" | "course" | "off";
export type PresenceTone = "good" | "info" | "warn" | "bad" | "mute";
export interface LivingStatus {
  kind: PresenceKind;
  label: string;
  /** Physically at a desk in the office scene right now. */
  atDesk: boolean;
  tone: PresenceTone;
}
const onCourse = (s: GameState, p: Person) =>
  !!p.training && p.training.kind !== "books" && s.day >= p.training.from && s.day <= p.training.until;
/** Whether someone works remotely or from home: explicit remote mode, or no offices at all (except the founder at home). */
export const isRemotePerson = (s: GameState, p: Person) => (p.mode ?? "onsite") === "remote" || (!s.offices.length && !p.founder);
/** Human presence state in the living office, combining mode, local working hours and existing absence rules. */
export function livingStatus(s: GameState, p: Person, working: boolean): LivingStatus {
  const mode = p.mode ?? "onsite";
  if (mode === "remote" || isRemotePerson(s, p)) {
    if (p.sick > 0) return { kind: "remote", label: tr("Remote · sick"), atDesk: false, tone: "bad" };
    if (onVacation(s, p)) return { kind: "remote", label: tr("Remote · on holiday"), atDesk: false, tone: "info" };
    if (p.service != null) return { kind: "remote", label: tr("Remote · armed forces"), atDesk: false, tone: "warn" };
    if (onCourse(s, p))
      return {
        kind: "remote",
        label: p.training!.kind === "conf" ? tr("Remote · at a conference") : tr("Remote · on a course"),
        atDesk: false,
        tone: "info",
      };
    return { kind: "remote", label: tr("Remote"), atDesk: false, tone: "info" };
  }
  if (p.sick > 0) return { kind: "sick", label: tr("Sick"), atDesk: false, tone: "bad" };
  if (onVacation(s, p)) return { kind: "vacation", label: tr("On holiday"), atDesk: false, tone: "info" };
  if (p.service != null) return { kind: "service", label: tr("Serving in the armed forces"), atDesk: false, tone: "warn" };
  if (onCourse(s, p))
    return {
      kind: "course",
      label: p.training!.kind === "conf" ? tr("At a conference") : tr("On a course"),
      atDesk: false,
      tone: "info",
    };
  if (p.notice != null) return { kind: "notice", label: tr("Working notice"), atDesk: working, tone: "warn" };
  if (!working) return { kind: "off", label: tr("After hours"), atDesk: false, tone: "mute" };
  if (mode === "hybrid") return { kind: "hybrid", label: tr("Hybrid · shared desk"), atDesk: true, tone: "info" };
  return { kind: "onsite", label: tr("On-site"), atDesk: true, tone: "good" };
}

export interface LivingPerson {
  p: Person;
  status: LivingStatus;
}
export interface OfficeSummary {
  office: Office;
  local: OfficeLocalTime;
  occupants: Person[];
  /** On-site or hybrid occupants seated in the scene (remote staff are separated into the remote strip). */
  localStaff: Person[];
  remote: Person[];
  roster: LivingPerson[];
  atDesk: LivingPerson[];
  away: LivingPerson[];
  off: LivingPerson[];
  /** Sublet desks, or the whole office when let, and the tenant's name. */
  tenant: OfficeTenant | null;
}
/** Everything the living office scene and its accessible text alternative show for one office. */
export function officeSummary(s: GameState, o: Office, hour = s.acc * 24): OfficeSummary {
  const local = officeLocalTime(s, o.city, hour),
    occupants = s.people.filter((p) => (p.office ?? s.hq) === o.id),
    remote = occupants.filter((p) => isRemotePerson(s, p)),
    localStaff = occupants.filter((p) => !isRemotePerson(s, p)),
    roster = localStaff.map((p) => ({ p, status: livingStatus(s, p, local.working) })),
    atDesk = roster.filter((x) => x.status.atDesk),
    away = roster.filter((x) => !x.status.atDesk && x.status.kind !== "off"),
    off = roster.filter((x) => x.status.kind === "off");
  return { office: o, local, occupants, localStaff, remote, roster, atDesk, away, off, tenant: officeTenant(o) };
}

export interface RemoteGroup {
  key: string;
  cc: string;
  country: string;
  offset: number;
  local: OfficeLocalTime;
  members: LivingPerson[];
}
/** Remote staff across the company, grouped by country and local timezone. */
export function remoteGroups(s: GameState, hour = s.acc * 24): RemoteGroup[] {
  const groups = new Map<string, RemoteGroup>();
  for (const p of s.people) {
    if (!isRemotePerson(s, p)) continue;
    const cc = p.cc || "ES",
      offset = countryOffset(cc),
      key = `${cc}@${offset}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        key,
        cc,
        country: CNAME[cc] ?? cc,
        offset,
        local: offsetLocalTime(s, offset, hour),
        members: [],
      };
      groups.set(key, g);
    }
    g.members.push({ p, status: livingStatus(s, p, false) });
  }
  return [...groups.values()].sort((a, b) => a.offset - b.offset || a.country.localeCompare(b.country));
}

/** Short schedule suffix used in labels and tests ("09:00", "UTC+2"). */
export const utcLabel = (offset: number) => `UTC${offset >= 0 ? "+" : "−"}${Math.abs(offset)}`;
