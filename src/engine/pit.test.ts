// [#23] Income tax and net pay follow the country you live in and the year, with their real rate changes.
import { makePerson, newGame, registerNow } from "../testPlay";
import { describe, expect, it } from "vitest";
import { pitNote, netPay, taxesOn } from "./life";
import { DOCS } from "./docs";

const s = newGame(1, "bcn", undefined, 2024);
const netMonthly = (cc: string, y: number, gross: number) => Math.round(taxesOn(s, gross * 12, cc, y).net / 12);
const levy = (cc: string, y: number) => taxesOn(s, 30000, cc, y).levy;

describe("[#23] personal income tax by country", () => {
  it("matches published take-home pay at €3,000 a month in 2024 (±6%)", () => {
    const want: Record<string, number> = { ES: 2300, DE: 2050, GB: 2500, IE: 2480, NL: 2520, IT: 2050 };
    for (const [cc, v] of Object.entries(want)) expect(Math.abs(netMonthly(cc, 2024, 3000) / v - 1), cc).toBeLessThan(0.06);
  });
  it("is progressive: a raise never lowers take-home pay", () => {
    for (const cc of ["ES", "PT", "FR", "DE", "IT", "GB", "IE", "NL", "PL", "EE", "US", "UA", "BR"])
      for (let g = 500; g < 20000; g += 250)
        expect(netMonthly(cc, 2024, g + 250), `${cc} ${g}`).toBeGreaterThanOrEqual(netMonthly(cc, 2024, g));
  });
  it("carries real rate changes: Ukraine's military levy", () => {
    expect(levy("UA", 2013)).toBe(0);
    expect(levy("UA", 2020)).toBeCloseTo(450, 0); // 1.5%
    expect(levy("UA", 2025)).toBeCloseTo(1500, 0); // 5% from Dec 2024
  });
  it("other countries use Spain's structure at local pay, and say so", () => {
    expect(taxesOn(s, 36000, "BR").own).toBe(false);
    expect(pitNote(s, "BR")).toMatch(/Spain/);
    expect(taxesOn(s, 36000, "ES").own).toBe(true);
    expect(pitNote(s, "ES")).toBe("");
  });
  it("your payslip uses where you live and the year you're in", () => {
    const es = newGame(1, "bcn", undefined, 2024),
      uk = newGame(1, "lon", undefined, 2024);
    expect(netPay(es, 3000)).toBe(netMonthly("ES", 2024, 3000));
    expect(netPay(uk, 3000)).toBe(netMonthly("GB", 2024, 3000));
    expect(netPay(uk, 3000)).toBeGreaterThan(netPay(es, 3000));
    expect(DOCS.find((d) => d.id === "pit")!.ref).toMatch(/Taxing Wages/);
  });
});

describe("[#23] self-employed contributions by country", async () => {
  const { books } = await import("./ledger");
  it("a founder registered in Berlin pays the German scheme, not Spain's", () => {
    const s = newGame(9, "ber", undefined, 2024);
    s.savings += 5000;
    registerNow(s, "Testco", "sole");
    s.people[0].salary = 4000;
    expect(books(s).own).toBeCloseTo(4000 * 0.197, -1);
  });
});

describe("[#23] companies and probation by country", async () => {
  const { formLabel, registering } = await import("./incorporation");
  const { abroad } = await import("./employment");
  const { staffRow } = await import("./people");
  /** the days before and after which someone stops being on probation */
  const ends = (s: ReturnType<typeof newGame>, p: ReturnType<typeof makePerson>, days: number) => {
    s.people.push(p);
    s.day = 400;
    return [days - 1, days].map((d) => {
      p.hired = s.day - d;
      return staffRow(s, p.id).probation;
    });
  };
  it("registration fees follow the country; Spain keeps its own", () => {
    const s = newGame(4, "lon", undefined, 2024),
      fee = (g: typeof s, cc: string) => abroad(g, cc).forms[1];
    expect(fee(s, "ES")).toBe(500);
    expect(fee(s, "GB")).toBe(60);
    expect(fee(s, "IT")).toBe(2000);
    expect(fee(newGame(4, "lon", undefined, 2010), "DE")).toBeLessThan(800); // 2024 euros moved back with German pay
    expect(registering(s).paths.GB.llc.fee).toBe(60);
  });
  it("the legal form shows its local name", () => {
    expect(formLabel(newGame(4, "ber", undefined, 2024), "llc", "DE")).toBe("Limited company (GmbH)");
    expect(formLabel(newGame(4, "bcn", undefined, 2024), "corp", "ES")).toMatch(/^Corporation \(.*S\.?A/);
  });
  it("probation lasts as long as the law where they work allows", () => {
    const s = newGame(4, "bcn", undefined, 2024);
    const p = makePerson(s, { name: "Ana Test", cc: "ES", sk: [50, 50, 50, 50], techs: [], trait: "Calm" }, "backend", 3000);
    expect(ends(s, p, 182)).toEqual([true, false]); // Spain: 6 months for qualified technical staff (ET art. 14)
    const n = newGame(4, "ams", undefined, 2024),
      q = makePerson(n, { name: "Jan Test", cc: "NL", sk: [50, 50, 50, 50], techs: [], trait: "Calm" }, "backend", 3000);
    expect(ends(n, q, 61)).toEqual([true, false]); // Netherlands: 2 months
  });
});
