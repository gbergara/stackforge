// [#126] Each person's sex is recorded; candidates come at the country's real share of women in ICT.
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { genApp, makePerson } from "../engine/hiring";
import { deserialize, serialize } from "../engine";
import { FEMALE } from "../engine/data/people";
import { sexOfName, womenShare } from "../engine/sex";

describe("[#126] sex", () => {
  it("shares follow Eurostat from 2011 and hold the 2011 value before", () => {
    expect(womenShare("ES", 2024)).toBeCloseTo(0.196, 3);
    expect(womenShare("CZ", 2000)).toBeCloseTo(womenShare("CZ", 2011), 5);
    expect(womenShare("UA", 2023)).toBeCloseTo(0.24, 5);
    expect(womenShare("JP", 2024)).toBeCloseTo(womenShare("EU", 2024), 5);
  });

  it("candidates come at about that share, their name matches, and a hire keeps it", () => {
    const s = newGame(4, undefined, undefined, 2020);
    const j = { id: "j1", role: "backend", lvl: 2, chan: "board", apps: [], remote: "onsite", posted: s.day } as never;
    let f = 0;
    const n = 2000;
    for (let i = 0; i < n; i++) {
      s.day = i;
      const a = genApp(s, j);
      expect(a.sex).toBe(FEMALE.has(a.name.split(" ")[0]) ? "f" : "m");
      if (a.sex === "f") f++;
    }
    expect(f / n).toBeGreaterThan(0.12);
    expect(f / n).toBeLessThan(0.3);
    const a = genApp(s, j);
    expect(makePerson(s, a, "backend" as never, 3000).sex).toBe(a.sex);
  });

  it("an old save gets each person's sex from their first name", () => {
    const s = newGame(4, undefined, undefined, 2020);
    const p = makePerson(s, { name: "Maria Lopez", cc: "ES", sk: [50, 40, 40, 40], techs: [], trait: "Calm" }, "backend" as never, 3000);
    p.sex = undefined;
    s.people.push(p);
    const back = deserialize(serialize(s));
    expect(back.people.find((x) => x.id === p.id)!.sex).toBe(sexOfName("Maria Lopez"));
  });
});
