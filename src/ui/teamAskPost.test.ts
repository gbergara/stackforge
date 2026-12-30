// [#304] Quick job posts from a team's ask (and headcount approvals) must find an office with room when HQ is full.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame, type Office } from "../engine";
import { registerNow } from "../engine/incorporation";
import { createProduct } from "../engine/products";
import { approveHeadcount, teamAsks, teamLead } from "../engine/leadership";
import { Team } from "./screens/Team";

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

const STACK = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };
function office(id: string, city: string, extra: Partial<Office> = {}): Office {
  return {
    id,
    city,
    kind: "office",
    name: `Office ${id}`,
    m2: 120,
    desks: 10,
    cond: 80,
    own: false,
    rent: 2000,
    value: 0,
    deposit: 0,
    since: 0,
    loan: null,
    ...extra,
  };
}
function setup(seed = 304) {
  const s = newGame(seed, "mad", "AskCo", 2012);
  s.savings += 2000;
  registerNow(s, "AskCo", "llc");
  s.cash = 900_000;
  act(s, { t: "bank" });
  const hq = office("of-hq", "mad", { desks: 1 }),
    room = office("of-room", "bcn", { desks: 10 });
  s.offices = [hq, room];
  s.hq = hq.id;
  const me = s.people.find((p) => p.founder)!;
  me.office = hq.id;
  me.mode = "onsite";
  const p = createProduct(s, { name: "Askly", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] });
  p.stage = "live";
  p.launchDay = s.day - 100;
  p.users = 40_000;
  s.teams[0].alloc.push({ target: { kind: "product", id: p.id }, share: 1 });
  for (let i = 0; i < 6; i++) p.features.push({ ...p.features[0], id: "rq" + i, status: "todo", origin: "request" });
  return { s, hq, room };
}

afterEach(() => {
  mem.clear();
});

describe("[#304] quick hiring posts pick a free office", () => {
  it("approving a team ask posts it in an office with room when HQ is full", () => {
    const { s, room } = setup();
    expect(teamLead(s, s.teams[0])).toBeNull();
    const ask = teamAsks(s).find((x) => x.team.id === s.teams[0].id);
    expect(ask?.role).toBe("support");
    const msg = approveHeadcount(s, ask!.role, s.teams[0].id, 1);
    expect(msg, msg).toMatch(/Job posted/);
    expect(s.jobs).toHaveLength(1);
    expect(s.jobs[0]).toMatchObject({ role: "support", remote: "hybrid", office: room.id });
  });

  it("posting a Team Lead job with auto placement also finds room; the warning and button render", () => {
    const { s, room } = setup(305);
    mem.set("sf.deep.team", "hiring");
    const html = renderToStaticMarkup(createElement(Team, { s, go: () => {} } as never));
    expect(html).toContain("doesn&#x27;t have a team lead");
    expect(html).toContain("Post a Support specialist Team Lead job");
    const msg = act(s, {
      t: "postJob",
      role: "support",
      lvl: 3,
      mgr: true,
      auto: true,
      sal: 3000,
      remote: "hybrid",
      lang: "",
      chan: "board",
      team: s.teams[0].id,
    } as never);
    expect(msg, msg).toMatch(/Job posted/);
    expect(s.jobs[0]).toMatchObject({ role: "support", mgr: true, office: room.id });
  });
});
