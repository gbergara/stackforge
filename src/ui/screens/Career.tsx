// [#390] Career: your job (contract, pay, payslip, notice, ladder), the job board and your CV in one place.
import type { GameState } from "../../engine";
import { tr } from "../../i18n";
import { Tabs, useDeepTab } from "../kit";
import { JobPage } from "../jobPage";
import type { CareerTab } from "../careerTabs";
import { CV, JobsForYou } from "./Work";

export function Career({ s }: { s: GameState }) {
  const [tab, setTab] = useDeepTab<CareerTab>("career", s.employment ? "job" : "jobs");
  return (
    <>
      <div className="head slim">
        <div>
          <div className="eyebrow">{s.employment ? tr("Employed at {{c}}", { c: s.employment.client }) : tr("Your career")}</div>
          <h1>{tr("Career")}</h1>
        </div>
      </div>
      <Tabs
        tabs={[
          ["job", tr("My job")],
          ["jobs", tr("Jobs for you ({{length}})", { length: s.jobBoard.length })],
          ["cv", tr("My CV")],
        ]}
        cur={tab}
        set={setTab}
      />
      <div className="stack" style={{ maxWidth: 1120, gap: 14 }}>
        {tab === "job" && <JobPage s={s} />}
        {tab === "jobs" && <JobsForYou s={s} />}
        {tab === "cv" && <CV s={s} />}
      </div>
    </>
  );
}
