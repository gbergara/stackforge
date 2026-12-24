// [#141] Every skill a person has, in one place: the name, what it does, where the value lives, and its place in the
// weekly history. The person card, the Team cards, the team comparison and the Organization table all draw from it.
import type { Person } from "../engine";
import { SKILLS } from "../engine/data/people";
import { tr } from "../i18n/core";
import { Bar } from "./kit";

export type SkillKey = "code" | "design" | "ops" | "sales" | "lead" | "care" | "rel" | "sec" | "db";
type Holder = Pick<Person, "sk"> & Partial<Pick<Person, "lead" | "care" | "rel" | "sec" | "db">>;
export interface Skill {
  k: SkillKey;
  l: string;
  tip?: string;
  v: number;
  /** its column in Person.hist after the day (older saves only have 1–4) */
  hist: number;
}
const KEYS: SkillKey[] = ["code", "design", "ops", "sales", "lead", "care", "rel", "sec", "db"];
/** The skills of a person or applicant, in history order. `lead: false` leaves leadership out (shown on its own). */
export function skillsOf(p: Holder, o: { lead?: boolean } = {}): Skill[] {
  const tips: Partial<Record<SkillKey, string>> = {
    lead: tr("Leadership: needed to lead a team; grows by leading and mentoring"),
    care: tr("Customer support: grows by answering customers; makes support faster"),
    rel: tr("Reliability (SRE): grows by keeping products running and making them reliable; sets the pace of SRE work"),
    sec: tr("Security: grows by doing security work; sets its pace"),
    db: tr("Database: the pace of database work (moving a database, database outages); grows by doing it"),
  };
  const names: Record<SkillKey, string> = {
    code: tr(SKILLS[0]),
    design: tr(SKILLS[1]),
    ops: tr(SKILLS[2]),
    sales: tr(SKILLS[3]),
    lead: tr("Lead"),
    care: tr("Support"),
    rel: tr("Reliability"),
    sec: tr("Security"),
    db: tr("Database"),
  };
  const val: Record<SkillKey, number> = {
    code: p.sk[0],
    design: p.sk[1],
    ops: p.sk[2],
    sales: p.sk[3],
    lead: p.lead ?? 0,
    care: p.care ?? 0,
    rel: p.rel ?? 0,
    sec: p.sec ?? 0,
    db: p.db ?? 0,
  };
  return KEYS.filter((k) => o.lead !== false || k !== "lead").map((k) => ({
    k,
    l: names[k],
    tip: tips[k],
    v: val[k],
    hist: KEYS.indexOf(k) + 1,
  }));
}
/** The default bar colour: the name beside a bar says which skill it is, so colour isn't needed to tell them apart. */
export const SKILL_BAR = "var(--info)";
/** One row per skill: name, bar, value. `color` lets a chart give its skills their line colours. */
export function SkillRows({ p, sm, color }: { p: Holder; sm?: boolean; color?: (k: SkillKey) => string | undefined }) {
  return (
    <>
      {skillsOf(p).map((x) => (
        <div key={x.k} className={sm ? "skrow sm" : "skrow"} title={x.tip}>
          <span>{x.l}</span>
          <Bar v={x.v} c={color?.(x.k) ?? SKILL_BAR} />
          <b className="num r">{Math.round(x.v)}</b>
        </div>
      ))}
    </>
  );
}
