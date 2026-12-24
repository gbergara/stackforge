// Media and the other missing business sections, from the same Eurostat table as the first nine.
import { describe, expect, it } from "vitest";
import { INDUSTRIES } from "./data/industries";

const ent = 32255105,
  avg = 10062452.82 / ent; // € million per enterprise, EU-27 business economy 2022
const check = (id: string, firms: number, vaM: number) => {
  const i = INDUSTRIES.find((x) => x.id === id)!;
  expect(i.share).toBeCloseTo(firms / ent, 3);
  expect(i.value).toBeCloseTo(vaM / firms / avg, 1);
};

describe("industries from Eurostat sbs_ovw_act (EU-27, 2022)", () => {
  it("the new sections are computed exactly like the old ones", () => {
    check("retail", 5843496, 1591575.51); // the existing one, as a cross-check
    check("admin", 1828408, 580812.87);
    check("personal", 197991 + 1564364, 9098.52 + 59573.79);
    check("realestate", 1561900, 275133.3);
    check("utilities", 187624 + 81486, 285442.83 + 111662.12);
    expect(INDUSTRIES.find((x) => x.id === "media")!.share).toBeCloseTo((105168 + 181633 + 8815) / ent, 3);
    expect(INDUSTRIES.find((x) => x.id === "media")!.value).toBeCloseTo((28129.61 + 14535.16) / (181633 + 8815) / avg, 1);
  });
  it("NIS2 binds suppliers to energy and water from October 2024, as a compliance feature", () => {
    const r = INDUSTRIES.find((x) => x.id === "utilities")!.rules[0];
    expect(r.from).toBe(2024);
    expect(r.f).toBe("NIS2 security measures");
  });
});
