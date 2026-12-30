// [#95] [#390] Career → My job: your job read as a contract, and resigning with the country's notice.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, newGame, type FeedItem } from "../engine/index";
import { tick } from "../engine/tick";
import { jobContract } from "../engine/jobContract";
import { contractType } from "../engine/data/contractLaw";
import { setLang } from "../i18n/core";
import { Career } from "./screens/Career";
import { Life } from "./screens/Life";
import { careerTabOf } from "./careerTabs";
import { JobPage } from "./jobPage";
import { linkOf } from "./links";

const mem = new Map<string, string>();
const store = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
} as Storage;
Object.defineProperty(globalThis, "sessionStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
beforeEach(() => mem.clear());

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

describe("[#166] the job contract as a paper document", () => {
  afterEach(() => setLang("en"));
  it("draws the contract with its country's own type, law, terms and both signatures", () => {
    const s = employed();
    const me = s.people.find((p) => p.founder)!;
    const html = renderToStaticMarkup(createElement(JobPage, { s }));
    const paper = html.match(/<article class="deed"[\s\S]*?<\/article>/)![0];
    for (const t of [
      "Contrato indefinido",
      "Estatuto de los Trabajadores",
      "Madrid, Spain",
      "Employer",
      "Acme",
      "Start date",
      "Place of work",
      "Gross a year",
      "Hours",
      "Probation",
      "Paid holidays",
      "Your notice to resign",
      "On probation",
      me.name,
    ])
      expect(paper, t).toContain(t);
    // actions live beside the paper, never inside it
    expect(paper).not.toContain("<button");
    expect(html).toContain("Payslip");
    expect(html).toContain("Ask for a promotion");
  });
  it("shows the contract in Spanish with translated labels and local legal terms", () => {
    setLang("es");
    const html = renderToStaticMarkup(createElement(JobPage, { s: employed() }));
    for (const t of [
      "Contrato de trabajo",
      "Contrato indefinido",
      "Estatuto de los Trabajadores",
      "Fecha de inicio",
      "Empresa: Acme",
      "Empleado",
      "Vacaciones pagadas",
      "Nómina",
    ])
      expect(html, t).toContain(t);
    expect(html).not.toContain("Employment contract");
  });
  it("names the contract type and its law by country and year", () => {
    expect(contractType("ES", 2010, false)).toEqual({
      name: "Contrato indefinido",
      law: "Estatuto de los Trabajadores",
      lang: "es",
    });
    expect(contractType("ES", 2010, true).name).toBe("Contrato de prácticas");
    expect(contractType("DE", 1999, false).law).toBe("BGB");
    expect(contractType("DE", 2001, false).law).toBe("BGB · TzBfG");
    expect(contractType("ZZ", 2010, false).name).toBe("Open-ended contract");
    setLang("es");
    expect(contractType("ZZ", 2010, true)).toEqual({ name: "Contrato de prácticas", law: "Ley laboral local" });
  });
});

describe("[#390] Career screen and links", () => {
  const html = (s: ReturnType<typeof newGame>) => renderToStaticMarkup(createElement(Career, { s }));

  it("opens on My job when employed and on Jobs for you otherwise, with all three tabs", () => {
    let out = html(employed());
    expect(out).toContain('aria-selected="true">My job<');
    for (const tab of ["Jobs for you (", "My CV"]) expect(out).toContain(tab);
    expect(out).toContain("Employment contract");

    out = html(newGame(7, "mad", undefined, 2010));
    expect(out).toContain('aria-selected="true">Jobs for you (');
    expect(out).not.toContain('aria-selected="true">My job<');
  });

  it("keeps deep links to My CV and the job board, and maps the old Personal tab names", () => {
    mem.set("sf.deep.career", "cv");
    expect(html(employed())).toContain('aria-selected="true">My CV<');
    mem.set("sf.deep.career", "jobs");
    expect(html(employed())).toContain('aria-selected="true">Jobs for you (');
    expect(careerTabOf("job")).toBe("job");
    expect(careerTabOf("jobs")).toBe("jobs");
    expect(careerTabOf("cv")).toBe("cv");
    expect(careerTabOf("homes")).toBeNull();
  });

  it("removes the job, job board and CV from Personal", () => {
    const out = renderToStaticMarkup(createElement(Life, { s: employed() } as never));
    for (const tab of ["My job", "Jobs for you", "My CV"]) expect(out).not.toContain(tab);
    for (const tab of ["Overview", "Bank account", "Homes", "Car"]) expect(out).toContain(tab);
  });

  it("[#160] shows an internship's length in the job board", () => {
    const s = newGame(7, "mad", undefined, 2010);
    s.jobBoard = [
      {
        id: "j",
        company: "Acme",
        ctype: "insurer",
        role: "IT support intern",
        lvl: 0,
        salary: 900,
        need: 0,
        expires: s.day + 10,
        remote: false,
        intern: true,
        track: 0,
        city: "mad",
      },
    ];
    mem.set("sf.deep.career", "jobs");
    const html = renderToStaticMarkup(createElement(Career, { s }));
    expect(html).toContain("4-month internship");
  });

  it("sends job notices to Career's job board, which shows your job and any offer above it", () => {
    const notice: FeedItem = { id: "n", day: 0, type: "good", title: "You joined Acme", text: "" };
    expect(linkOf(employed(), notice)).toEqual({ l: "Open your job", go: "career", tabs: { career: "jobs" } });
    expect(linkOf(newGame(7, "mad", undefined, 2010), { ...notice, title: "Acme wants to hire you full time" })).toEqual({
      l: "Open your job",
      go: "career",
      tabs: { career: "jobs" },
    });
  });
});
