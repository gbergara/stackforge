// [#141] Every skill a person has, in one place: the name, what it does, where the value lives, and its place in the
// weekly history. The person card, the Team cards, the team comparison and the Organization table all draw from it.
import { SKILL_DEF, SKILL_IDS, skillsOf as engineSkills, type SkillId } from "../engine/data/skills";
import { tr, tx } from "../i18n/core";
import { Bar } from "./kit";

export type SkillKey = SkillId;
type Holder = Parameters<typeof engineSkills>[0];
export interface Skill {
  k: SkillKey;
  l: string;
  tip?: string;
  v: number;
  /** its column in Person.hist after the day: a kept skill's own, a convertible one's family (older saves only have 1–4) */
  hist: number;
  /** a convertible skill follows its family's history line, scaled to today's value */
  scale: number;
}
// [#183] the weekly history keeps [day, Code, Design, Ops, Sales, lead, care, rel, sec, db]
const HIST: Partial<Record<SkillKey, number>> = { mgmt: 5, serv: 6, rel: 7, sec: 8, db: 9 };
/** The thirteen skills of a person or applicant (O*NET-rated, Engine → Skills), strongest first. `lead: false`
 *  leaves people management out (shown on its own). */
export function skillsOf(p: Holder, o: { lead?: boolean } = {}): Skill[] {
  const tips: Partial<Record<SkillKey, string>> = {
    mgmt: tr("Leadership: needed to lead a team; grows by leading and mentoring"),
    serv: tr("Customer support: grows by answering customers; makes support faster"),
    rel: tr("Reliability (SRE): grows by keeping products running and making them reliable; sets the pace of SRE work"),
    sec: tr("Security: grows by doing security work; sets its pace"),
    db: tr("Database: the pace of database work (moving a database, database outages); grows by doing it"),
  };
  const sx = engineSkills(p);
  return SKILL_IDS.filter((k) => o.lead !== false || k !== "mgmt").map((k) => {
    const f = SKILL_DEF[k].fam,
      fam = p.sk[f] ?? 0;
    return {
      k,
      l: tr(SKILL_DEF[k].l),
      tip: tips[k],
      v: sx[k],
      hist: HIST[k] ?? f + 1,
      scale: HIST[k] ? 1 : fam > 0 ? sx[k] / fam : 0,
    };
  });
}
/** The default bar colour: the name beside a bar says which skill it is, so colour isn't needed to tell them apart. */
export const SKILL_BAR = "var(--info)";
/** One row per skill: name, bar, value. `color` lets a chart give its skills their line colours. */
export function SkillRows({ p, sm, color }: { p: Holder; sm?: boolean; color?: (k: SkillKey) => string | undefined }) {
  return (
    <>
      {skillsOf(p).map((x) => (
        <div key={x.k} className={sm ? "skrow sm" : "skrow"} title={x.tip ?? x.l}>
          <span>{tx(x.l)}</span>
          <Bar v={x.v} c={color?.(x.k) ?? SKILL_BAR} />
          <b className="num r">{Math.round(x.v)}</b>
        </div>
      ))}
    </>
  );
}
