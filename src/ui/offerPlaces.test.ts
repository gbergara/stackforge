// [#305] Published job posts and sublet/letting offers show the office's city and country.
import { act, officeTick } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame, type Office } from "../engine";
import { registerNow } from "../engine/incorporation";
import { officePlace } from "../engine/offices";
import { setLang } from "../i18n";
import { renderMessage } from "../i18n/messages";
import { JobForm, Team } from "./screens/Team";

const mem = new Map<string, string>();
const store = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => void mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
} as Storage;
Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "sessionStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "location", { value: { hash: "" }, configurable: true });

function office(id: string, city: string, extra: Partial<Office> = {}): Office {
  return {
    id,
    city,
    kind: "office",
    name: `Office ${id}`,
    m2: 120,
    desks: 10,
    cond: 85,
    own: false,
    rent: 2000,
    value: 0,
    deposit: 0,
    since: 0,
    loan: null,
    ...extra,
  };
}
function setup(seed = 305) {
  const s = newGame(seed, "mad", "PlaceCo", 2012);
  s.savings += 2000;
  registerNow(s, "PlaceCo", "llc");
  s.cash = 500_000;
  act(s, { t: "bank" });
  const hq = office("of-hq", "bcn", { label: "Testco HQ", desks: 1 }),
    ber = office("of-ber", "ber", { label: "Berlin office" });
  s.offices = [hq, ber];
  s.hq = hq.id;
  const me = s.people.find((p) => p.founder)!;
  me.office = hq.id;
  me.mode = "onsite";
  return { s, hq, ber };
}
afterEach(() => {
  setLang("en");
  mem.clear();
});

describe("[#305] offers show where they are", () => {
  it("shows office, city and country on published job posts, and the country for remote posts", () => {
    const { s, hq } = setup();
    hq.desks = 5;
    const team = s.teams[0].id;
    expect(
      act(s, {
        t: "postJob",
        role: "backend",
        lvl: 1,
        sal: 3000,
        remote: "hybrid",
        lang: "",
        chan: "board",
        team,
        office: hq.id,
      } as never),
    ).toMatch(/Job posted/);
    expect(
      act(s, {
        t: "postJob",
        role: "support",
        lvl: 1,
        sal: 1500,
        remote: "remote",
        from: "DE",
        lang: "",
        chan: "board",
        team,
      } as never),
    ).toMatch(/Job posted/);
    mem.set("sf.deep.team", "hiring");
    const html = renderToStaticMarkup(createElement(Team, { s, go: () => {} } as never));
    expect(html).toContain("Testco HQ · Barcelona, Spain");
    expect(html).toContain("Remote · from Germany");
    expect(renderToStaticMarkup(createElement(JobForm, { s, close: () => {} }))).toContain("Testco HQ · Barcelona, Spain");
    setLang("es");
    mem.set("sf.deep.team", "hiring");
    const es = renderToStaticMarkup(createElement(Team, { s, go: () => {} } as never));
    expect(es).toContain("Testco HQ · Barcelona, España");
    expect(es).toContain("Remoto · desde Alemania");
  });

  it("desk sublet offers name the office, city and country", () => {
    const { s, ber } = setup(306);
    expect(renderMessage(officePlace(ber))).toBe("Berlin office · Berlin, Germany");
    let offer = s.feed.find((f) => f.title.includes("wants to sublet"));
    for (let day = 0; day < 400 && !offer; day++) {
      s.day = day;
      officeTick(s);
      offer = s.feed.find((f) => f.title.includes("wants to sublet"));
    }
    expect(offer, "desk offer arrived").toBeTruthy();
    expect(offer!.title).toContain("Berlin office · Berlin, Germany");
    expect(offer!.text).toContain("Berlin office · Berlin, Germany");
    setLang("es");
    expect(renderMessage(officePlace(ber))).toBe("Berlin office · Berlín, Alemania");
  });

  it("whole-office letting offers name the office, city and country", () => {
    const { s, ber } = setup(307);
    ber.letting = { ask: 50, since: 0 };
    let offer = s.feed.find((f) => f.title.includes("wants to rent"));
    for (let day = 0; day < 400 && !offer; day++) {
      s.day = day;
      officeTick(s);
      offer = s.feed.find((f) => f.title.includes("wants to rent"));
    }
    expect(offer, "letting offer arrived").toBeTruthy();
    expect(offer!.title).toContain("Berlin office · Berlin, Germany");
    expect(offer!.text).toContain("Berlin office · Berlin, Germany");
  });
});
