// [#23] Income tax and net pay follow the country you live in and the year, with their real rate changes.
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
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
      for (let g = 500; g < 20000; g += 250) expect(netMonthly(cc, 2024, g + 250), `${cc} ${g}`).toBeGreaterThanOrEqual(netMonthly(cc, 2024, g));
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
    const es = newGame(1, "bcn", undefined, 2024), uk = newGame(1, "lon", undefined, 2024);
    expect(netPay(3000, es)).toBe(netMonthly("ES", 2024, 3000));
    expect(netPay(3000, uk)).toBe(netMonthly("GB", 2024, 3000));
    expect(netPay(3000, uk)).toBeGreaterThan(netPay(3000, es));
    expect(DOCS.find((d) => d.id === "pit")!.ref).toMatch(/Taxing Wages/);
  });
});
