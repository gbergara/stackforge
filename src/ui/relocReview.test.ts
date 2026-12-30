// [#280] The relocation review is visible in Leadership and Finance, translated, and linked from its mail.
import { act } from "../testPlay";
import { FEATURES } from "../engine/features";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame, type GameState, type Person, type RoleId, type Sk } from "../engine";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { relocReviewTick } from "../engine/relocationReview";
import { setLang } from "../i18n";
import { linkOf } from "./links";
import { RelocReview } from "./RelocReview";
import { Leadership } from "./screens/Leadership";
import { Finance } from "./screens/Finance";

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
globalThis.localStorage ??= store;
globalThis.sessionStorage ??= store;
globalThis.location ??= { hash: "" } as Location;

const SK: Sk = [60, 60, 60, 60];
function setup(seed = 280) {
  const s = newGame(seed, "mad", "Testco", 2012);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 2_000_000;
  act(s, { t: "bank" });
  s.offices = [
    {
      id: "of-es",
      city: "mad",
      kind: "office",
      name: "Madrid HQ",
      m2: 100,
      desks: 10,
      cond: 80,
      own: false,
      rent: 2000,
      value: 0,
      deposit: 0,
      since: 0,
      loan: null,
    },
    {
      id: "of-pl",
      city: "krk",
      kind: "office",
      name: "Kraków office",
      m2: 80,
      desks: 4,
      cond: 80,
      own: false,
      rent: 1200,
      value: 0,
      deposit: 0,
      since: 0,
      loan: null,
    },
  ];
  s.hq = "of-es";
  s.entities = [
    { cc: "ES", kind: "hq", opened: 0, ready: 0 },
    { cc: "PL", kind: "sub", opened: 0, ready: 0 },
  ];
  return s;
}
function hire(s: GameState, role: RoleId, extra: Partial<Person> = {}) {
  const p = makePerson(
    s,
    {
      name: `P${s.people.length} ${role}`,
      cc: "ES",
      sk: SK,
      techs: ["PHP", "MySQL", "HTML/CSS", "JavaScript", "Linux"],
      trait: "Calm",
    },
    role,
    4000,
  );
  Object.assign(p, { hired: s.day - 200, office: "of-es", mode: "onsite", eng: "employee", ...extra });
  s.people.push(p);
  return p;
}
function ready() {
  const s = setup();
  hire(s, "accountant", { track: "mgr", level: 7, lead: 100, sk: [40, 40, 100, 100] as Sk, salary: 5000 });
  const emp = hire(s, "backend", { salary: 15_000 });
  relocReviewTick(s);
  return { s, emp };
}

afterEach(() => setLang("en"));

FEATURES.cfoRelocationAdvice = true;
FEATURES.cfoFootprintReview = true;

describe("[#280] relocation review UI", () => {
  it("shows the advisor, candidate, costs, risks and actions in the card", () => {
    const { s, emp } = ready();
    const html = renderToStaticMarkup(createElement(RelocReview, { s }));
    for (const text of [
      "Relocation review",
      "CFO",
      "Quarterly review",
      emp.name,
      "Kraków",
      "Now ",
      "Saves ",
      "payback",
      "Estimated chance they say yes",
      "risk",
      "Ask ",
      "to move",
      "Dismiss",
      "Ask selected moves",
      "Move a whole team or compare offices",
      "Compare budget cuts",
      "Hide relocation reviews for 6 months",
    ])
      expect(html, text).toContain(text);
    expect(html).toContain('type="checkbox"');
    // The card appears in Leadership and Finance overview
    expect(renderToStaticMarkup(createElement(Leadership, { s }))).toContain("Relocation review");
    expect(renderToStaticMarkup(createElement(Finance, { s, go: () => {} }))).toContain("Relocation review");
  });

  it("is translated into Spanish and not shown without an advisor", () => {
    const { s } = ready();
    setLang("es");
    const es = renderToStaticMarkup(createElement(RelocReview, { s }));
    expect(es).toContain("Revisión de reubicación");
    expect(es).toContain("Pedir a");
    expect(es).toContain("Ocultar revisiones de reubicación durante 6 meses");
    const empty = setup(281);
    expect(renderToStaticMarkup(createElement(RelocReview, { s: empty }))).toBe("");
  });

  it("the review mail links to Leadership", () => {
    const { s } = ready();
    const mail = s.feed.find((f) => /relocation review/i.test(f.title))!;
    expect(linkOf(s, mail)).toEqual({ l: "Open Leadership", go: "company", tabs: { company: "lead" } });
  });
});
