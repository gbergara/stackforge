// [#23] Income tax and net pay follow the country you live in and the year, with their real rate changes.
import { makePerson, newGame, registerNow } from "../testPlay";
import { describe, expect, it } from "vitest";
import { personalTax, netMonthly, pitOf, hasOwnPit } from "./pit";
import { netPay } from "./life";
import { DOCS } from "./docs";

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
  it("carries real rate changes: Ukraine's military levy, Estonia's flat rate, UK National Insurance", () => {
    expect(personalTax("UA", 2013, 30000).levy).toBe(0);
    expect(personalTax("UA", 2020, 30000).levy).toBeCloseTo(450, 0); // 1.5%
    expect(personalTax("UA", 2025, 30000).levy).toBeCloseTo(1500, 0); // 5% from Dec 2024
    expect(pitOf("EE", 2000).pit.br![0][1]).toBe(0.26);
    expect(pitOf("EE", 2020).pit.br![0][1]).toBe(0.2);
    expect(pitOf("GB", 2020).pit.ss[0].rate).toBe(0.12);
    expect(pitOf("GB", 2024).pit.ss[0].rate).toBe(0.08);
    expect(pitOf("DE", 2010).pit.onTax).toBe(0.055);
    expect(pitOf("DE", 2022).pit.onTax).toBeUndefined();
  });
  it("other countries use Spain's structure at local pay, and say so", () => {
    expect(hasOwnPit("BR")).toBe(false);
    expect(personalTax("BR", 2024, 36000).own).toBe(false);
    expect(personalTax("ES", 2024, 36000).own).toBe(true);
  });
  it("your payslip uses where you live and the year you're in", () => {
    const es = newGame(1, "bcn", undefined, 2024),
      uk = newGame(1, "lon", undefined, 2024);
    expect(netPay(3000, es)).toBe(netMonthly("ES", 2024, 3000));
    expect(netPay(3000, uk)).toBe(netMonthly("GB", 2024, 3000));
    expect(netPay(3000, uk)).toBeGreaterThan(netPay(3000, es));
    expect(DOCS.find((d) => d.id === "pit")!.ref).toMatch(/Taxing Wages/);
  });
});

describe("[#23] self-employed contributions by country", async () => {
  const { selfMonthly } = await import("./pit");
  const { books } = await import("./ledger");
  it("follow each country's scheme, its floor and start relief", () => {
    expect(selfMonthly("DE", 2024, 1000)).toBe(230); // the health-insurance floor
    expect(selfMonthly("DE", 2024, 4000)).toBeCloseTo(4000 * 0.197, -1);
    expect(selfMonthly("PT", 2024, 2000, 3)).toBe(0); // first 12 months free
    expect(selfMonthly("PT", 2024, 2000)).toBeCloseTo(2000 * 0.214 * 0.7, -1);
    expect(selfMonthly("FR", 2008, 3000)).toBeGreaterThan(selfMonthly("FR", 2010, 3000)!); // micro-entrepreneur from 2009
    expect(selfMonthly("BR", 2024, 3000)).toBeNull();
  });
  it("a founder registered in Berlin pays the German scheme, not Spain's", () => {
    const s = newGame(9, "ber", undefined, 2024);
    s.savings += 5000;
    registerNow(s, "Testco", "sole");
    s.people[0].salary = 4000;
    expect(books(s).own).toBe(selfMonthly("DE", 2024, 4000, 0));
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
