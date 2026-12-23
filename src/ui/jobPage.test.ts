// [#95] Personal → My job: your job read as a contract, and resigning with the country's notice.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { act, newGame } from "../engine/index";
import { tick } from "../engine/tick";
import { jobContract } from "../engine/jobContract";
import { JobPage } from "./jobPage";

const employed = (city = "mad", y = 2010) => {
  const s = newGame(7, city, undefined, y);
  s.jobOffer = { id: "j", client: "Acme", ctype: "insurer", salary: 2500, expires: s.day + 10, sideShare: 0.2, lvl: 1 } as never;
  act(s, { t: "acceptJob" });
  return s;
};
describe("[#95] the job contract", () => {
  it("reads like a contract: probation, 14 payments in Spain, a payslip that adds up, the employer's cost", () => {
    const s = employed();
    const c = jobContract(s)!;
    expect(c.cc).toBe("ES");
    expect(c.probMonths).toBe(6);
    expect(c.onProb).toBe(true);
    expect(c.pays).toBe(14);
    expect(c.month.gross - c.month.ss - c.month.tax).toBeCloseTo(c.month.net, -1);
    expect(c.employerSS).toBeGreaterThan(0.2 * c.gross);
    const html = renderToStaticMarkup(createElement(JobPage, { s }));
    for (const t of ["Employment contract", "On probation", "Payslip", "Net pay", "Notice and leaving", "Career at Acme"])
      expect(html).toContain(t);
  });
  it("after probation, resigning gives the country's notice: you work until your last day, then you're gone", () => {
    const s = employed();
    for (let i = 0; i < 200; i++) tick(s);
    const c = jobContract(s)!;
    expect(c.onProb).toBe(false);
    expect(c.notice.days).toBe(15);
    expect(c.severance.amt).toBeGreaterThan(0);
    act(s, { t: "resign" });
    expect(s.employment?.leaving).toBe(s.day + 15);
    for (let i = 0; i < 14; i++) tick(s);
    expect(s.employment).not.toBeNull();
    for (let i = 0; i < 2; i++) tick(s);
    expect(s.employment).toBeNull();
    expect(s.cv.some((j) => j.company === "Acme" && j.to != null)).toBe(true);
  });
  it("leaving today costs the notice not worked; withdrawing it keeps the job", () => {
    const s = employed();
    for (let i = 0; i < 200; i++) tick(s);
    act(s, { t: "resign" });
    act(s, { t: "withdrawNotice" });
    expect(s.employment?.leaving).toBeUndefined();
    const before = s.savings,
      acc = s.employment!.accrued ?? 0;
    act(s, { t: "leaveNow" });
    expect(s.employment).toBeNull();
    // final pay = earned so far + unused holidays − 15 days of net pay
    expect(s.savings - before).toBeLessThan(acc + 2000);
  });
  it("a German job has four weeks' notice", () => {
    const s = employed("ber");
    for (let i = 0; i < 200; i++) tick(s);
    expect(jobContract(s)!.notice.days).toBe(28);
    expect(jobContract(s)!.pays).toBe(12);
  });
});
