// [#279] The CFO/Finance footprint and integration review is visible in Finance, Acquisitions and Subsidiaries, translated.
import { FEATURES } from "../engine/features";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { act, newGame, type GameState, type Person, type RoleId, type Sk } from "../engine";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { footprintAfterAcquisition, footprintReview, footprintReviewTick } from "../engine/footprintReview";
import { setLang } from "../i18n";
import { linkOf } from "./links";
import { FootprintReview } from "./FootprintReview";
import { Finance } from "./screens/Finance";
import { Acquire, Subsidiaries } from "./screens/Acquire";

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
function setup(seed = 279) {
  const s = newGame(seed, "mad", "Testco", 2012);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 3_000_000;
  act(s, { t: "bank" });
  s.entities = [
    { cc: "ES", kind: "hq", opened: 0, ready: 0 },
    { cc: "UA", kind: "sub", opened: 0, ready: 0 },
  ];
  const o = (id: string, city: string, name: string, extra: Partial<GameState["offices"][number]> = {}) => ({
    id,
    city,
    kind: "office" as const,
    name,
    m2: 120,
    desks: 8,
    cond: 70,
    own: false,
    rent: 900,
    value: 0,
    deposit: 0,
    since: 0,
    loan: null,
    ...extra,
  });
  s.offices = [
    o("of-es", "mad", "Madrid HQ", { desks: 12, rent: 1200 }),
    o("of-empty", "mad", "Empty office", { desks: 6, rent: 700 }),
    o("of-kv", "iev", "Kyiv office", { desks: 8, rent: 250 }),
  ];
  s.hq = "of-es";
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
  hire(s, "accountant", {
    track: "mgr",
    level: 5,
    lead: 100,
    sk: [40, 40, 100, 100] as Sk,
    salary: 5000,
  });
  hire(s, "fullstack", { salary: 6000 });
  footprintReviewTick(s);
  return s;
}
afterEach(() => setLang("en"));

FEATURES.cfoRelocationAdvice = true;
FEATURES.cfoFootprintReview = true;

describe("[#279] footprint review UI", () => {
  it("shows advisor, variants, options, actions, history and links in Finance/Acquire/Subsidiaries", () => {
    const s = ready();
    const r = footprintReview(s)!;
    const html = renderToStaticMarkup(createElement(FootprintReview, { s }));
    for (const text of [
      "Footprint review",
      "CFO",
      "Finance review",
      "Variant:",
      "Cautious",
      "Balanced",
      "Aggressive",
      "Empty office",
      "List Empty office for rent",
      "List it",
      "Dismiss",
      "Open Offices",
      "Open Leadership",
      "Hide footprint reviews for 6 months",
    ])
      expect(html, text).toContain(text);
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('type="button"');
    // deterministic option applies through the action layer and shows in history
    const opt = r.options.find((o) => o.kind === "list")!;
    expect(opt).toBeTruthy();
    act(s, { t: "footprintReview", op: "apply", key: opt.key });
    const after = renderToStaticMarkup(createElement(FootprintReview, { s }));
    expect(after).toContain("Recent footprint decisions");
    expect(after).toContain("Done");
    // surfaces in Finance Overview, Acquisitions and Company → Subsidiaries
    expect(renderToStaticMarkup(createElement(Finance, { s, go: () => {} }))).toContain("Footprint review");
    expect(renderToStaticMarkup(createElement(Acquire, { s }))).toContain("Footprint review");
    expect(renderToStaticMarkup(createElement(Subsidiaries, { s, buy: true }))).toContain("Footprint review");
  });

  it("shows an integration review after an acquisition and links its mail to Finance", () => {
    const s = setup(280);
    hire(s, "accountant", { track: "mgr", level: 5, lead: 90, sk: [40, 40, 90, 90] as Sk, salary: 5000 });
    footprintAfterAcquisition(s, "of-empty", "TargetCo");
    const html = renderToStaticMarkup(createElement(FootprintReview, { s }));
    expect(html).toContain("Integration review");
    expect(html).toContain("Reviewing the footprint after buying TargetCo");
    const mail = s.feed.find((f) => /integration review: targetco/i.test(f.title))!;
    expect(mail).toBeTruthy();
    expect(linkOf(s, mail)).toEqual({ l: "Open Finance", go: "finance", tabs: { finance: "fc" } });
  });

  it("is translated into Spanish and hidden without a finance advisor", () => {
    const s = ready();
    setLang("es");
    const es = renderToStaticMarkup(createElement(FootprintReview, { s }));
    expect(es).toContain("Revisión de huella");
    expect(es).toContain("Revisión financiera");
    expect(es).toContain("Ocultar revisiones de huella durante 6 meses");
    expect(es).toContain("Poner Empty office en alquiler");
    const empty = setup(281);
    expect(renderToStaticMarkup(createElement(FootprintReview, { s: empty }))).toBe("");
  });
});
