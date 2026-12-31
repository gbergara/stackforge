import { act, tick } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it } from "vitest";
import { deserialize, newGame, serialize, type GameState } from "../engine";
import { dateOf, fmt$, mailCat } from "../engine/core";
import { displayFeed } from "../engine/feedText";
import { genApp, makePerson } from "../engine/hiring";
import { replaceCeo } from "../engine/board";
import { turnover } from "../engine/exits";
import { registerNow } from "../engine/incorporation";
import { setLang } from "../i18n/core";
import { linkOf } from "./links";
import { Inbox } from "./screens/Inbox";
import { Leavers } from "./screens/Leavers";
import { Mail } from "./screens/Mail";

afterEach(() => setLang("en"));

function company() {
  const s = newGame(243, "bcn", undefined, 2012);
  registerNow(s, "Testco", "llc");
  s.cash = 1_000_000;
  act(s, { t: "bank" });
  return s;
}

const mail = (s: GameState) => renderToStaticMarkup(createElement(Mail, { s }));
const inbox = (s: GameState) => renderToStaticMarkup(createElement(Inbox, { s, open: 0 }));

it("announces a hire's actual management title, team and agreed pay, then explains their dismissal", () => {
  const s = company();
  const team = s.teams[0];
  act(s, { t: "postJob", role: "backend", mgr: true, lvl: 4, sal: 5000, remote: "remote", lang: "", chan: "board", team: team.id });
  const job = s.jobs[0];
  const candidate = genApp(s, job);
  candidate.cc = "ES";
  job.apps.push(candidate);
  const salary = 8000;
  expect(act(s, { t: "hire", job: job.id, app: candidate.id, salary })).toBe("");
  const p = s.people.find((p) => p.name === candidate.name)!;
  expect(team.members).toContain(p.id);
  const hire = s.feed.find((f) => f.title === `${candidate.name} joined`)!;
  expect(hire).toMatchObject({ mail: true, from: "People team" });
  expect(mailCat(hire)).toBe("People");
  for (const html of [mail(s), inbox(s)]) {
    expect(html).toContain(`${candidate.name} joined`);
    expect(html).toContain(`Engineering Manager. Team: ${team.name}. Monthly pay: ${fmt$(salary)}.`);
  }
  setLang("es");
  const loaded = deserialize(serialize(s));
  expect(mail(loaded)).toContain(`${candidate.name} se ha unido`);
  expect(mail(loaded)).toContain("Engineering Manager. Equipo: Equipo fundador. Sueldo mensual:");
  setLang("en");

  p.hired = s.day - 365;
  act(s, { t: "letGo", id: p.id });
  expect(s.people).not.toContain(p);
  expect(s.exits?.at(-1)).toMatchObject({ id: p.id, kind: "let go" });
  const departure = s.feed.find((f) => f.title === `${p.name} has left`)!;
  expect(departure).toMatchObject({ mail: true, from: "People team" });
  expect(linkOf(s, departure)).toMatchObject({ go: "team", tabs: { team: "leavers" } });
  for (const html of [mail(s), inbox(s)]) {
    expect(html).toContain(`${p.name} has left`);
    expect(html).toContain("They were let go. Severance paid:");
    expect(html).toContain("Open leavers");
  }
  expect(renderToStaticMarkup(createElement(Leavers, { s }))).toContain(p.name);
});

it("announces an inbound intern and shows resignation in Mail after accepting their notice", () => {
  const s = company();
  const team = s.teams[0];
  const role = "backend";
  const candidate = genApp(s, {
    id: "",
    role,
    lvl: 0,
    sal: 0,
    remote: "remote",
    lang: "",
    chan: "board",
    team: team.id,
    posted: s.day,
    apps: [],
  });
  s.inbound.push({ ...candidate, cc: "ES", role, intern: true, exp: s.day + 21, arr: s.day, note: "" });
  expect(act(s, { t: "hireInbound", id: candidate.id, team: team.id, salary: 3000, mode: "remote" })).toBe("");
  expect(mail(s)).toContain(`${candidate.name} joined`);
  expect(mail(s)).toContain("Intern · Backend dev");
  const p = s.people.find((p) => p.name === candidate.name)!;
  p.notice = s.day + 14;
  act(s, { t: "acceptResignation", id: p.id });
  setLang("es");
  expect(mail(s)).toContain(`${p.name} se ha ido`);
  expect(mail(s)).toContain("Presentó su dimisión.");
  expect(mail(s)).toContain("Abrir bajas");
});

it("announces a permit hire only once they actually join", () => {
  const s = company();
  act(s, { t: "cowork" });
  act(s, { t: "setDesks", id: s.offices[0].id, n: 12 });
  act(s, { t: "postJob", role: "backend", lvl: 1, sal: 3000, remote: "onsite", lang: "", chan: "board", team: s.teams[0].id });
  const job = s.jobs[0];
  const candidate = genApp(s, job);
  candidate.cc = "IN";
  job.apps.push(candidate);
  const salary = 9000;
  act(s, { t: "hire", job: job.id, app: candidate.id, salary });
  const permit = s.permits![0];
  const announcement = () => s.feed.filter((f) => f.title === `${candidate.name} joined`);
  expect(announcement()).toHaveLength(0);
  expect(s.people.some((p) => p.name === candidate.name)).toBe(false);
  permit.refuse = 0;
  while (s.day < permit.ready) tick(s);
  expect(announcement()).toHaveLength(1);
  expect(displayFeed(announcement()[0]).text).toContain(`Monthly pay: ${fmt$(salary)}.`);
  expect(inbox(s)).toContain(`${candidate.name} joined`);
});

it("reports an expired freelance contract as the reason for leaving", () => {
  const s = company();
  const p = makePerson(s, { name: "Test Freelancer", cc: "ES", sk: [60, 40, 40, 60], techs: [], trait: "Calm" }, "backend", 3500);
  p.eng = "freelance";
  p.mode = "remote";
  s.people.push(p);
  s.teams[0].members.push(p.id);
  while (dateOf(s, s.day + 1).getDate() !== 1) s.day++;
  p.until = s.day + 1;
  tick(s);
  expect(s.people).not.toContain(p);
  expect(s.exits?.at(-1)).toMatchObject({ id: p.id, kind: "contract ended" });
  expect(turnover(s).at(-1)?.quit).toBe(0);
  const departure = s.feed.find((f) => f.title === `${p.name} has left`)!;
  expect(departure).toMatchObject({ mail: true, from: "People team" });
  expect(departure.text).toContain("Their contract ended.");
  expect(linkOf(s, departure)).toMatchObject({ go: "team", tabs: { team: "leavers" } });
  const leavers = renderToStaticMarkup(createElement(Leavers, { s }));
  expect(leavers).toContain(p.name);
  expect(leavers).toContain("Contract ended");
  setLang("es");
  expect(renderToStaticMarkup(createElement(Leavers, { s }))).toContain("Contrato finalizado");
});

it("records a CEO the board replaces as a departure and links to Leavers", () => {
  const s = company();
  const old = makePerson(s, { name: "Old Ceo", cc: "ES", sk: [60, 60, 60, 60], techs: [], trait: "Calm" }, "ceo", 9000);
  old.hired = s.day - 600;
  s.people.push(old);
  s.board = { conf: 20, seats: [], hist: [], since: 0 } as never;
  const before = s.exits?.length ?? 0;
  replaceCeo(s, { yes: 1, no: 3 });
  expect(s.people.some((p) => p.id === old.id)).toBe(false);
  expect(s.exits?.length).toBe(before + 1);
  expect(s.exits?.at(-1)).toMatchObject({ id: old.id, name: old.name, kind: "let go" });
  const departure = s.feed.find((f) => f.title === `${old.name} has left` && f.text.includes("board replaced"))!;
  expect(departure).toMatchObject({ mail: true, from: "People team" });
  expect(departure.text).toContain("The board replaced them as CEO.");
  expect(linkOf(s, departure)).toMatchObject({ go: "team", tabs: { team: "leavers" } });
  expect(renderToStaticMarkup(createElement(Leavers, { s }))).toContain(old.name);
});
