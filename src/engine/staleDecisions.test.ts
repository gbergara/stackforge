// [#251] Stale decisions expire when their target changes/gone, and resolving a stale choice fails gracefully.
import { act, expireDecisions, feed, genApp, newGame, registerNow } from "../testPlay";
import { describe, expect, it } from "vitest";
import { feedMsg } from "../i18n/messages";

function setup(seed = 251) {
  const s = newGame(seed, "mad", "Decisions", 2012);
  s.savings += 2000;
  registerNow(s, "Decisions", "llc");
  s.cash = 100_000;
  act(s, { t: "bank" });
  return s;
}
describe("[#251] stale decisions", () => {
  it("expires a recruiter candidate decision once the job is closed or candidate gone", () => {
    const s = setup();
    act(s, { t: "postJob", role: "backend", lvl: 2, sal: 3000, remote: "remote", lang: "", chan: "board", team: "t0" });
    const job = s.jobs[0];
    job.apps = [{ ...genApp(s, job), id: "a1", name: "Ana" }];
    const f = feed(s, "decision", feedMsg("Recruiter asks about Ana"), feedMsg("Offer?"), [
      { label: feedMsg("Offer €3000"), action: { t: "hire", job: job.id, app: "a1", salary: 3000 } },
      { label: feedMsg("No, stay within budget"), action: { t: "noop" } },
    ]);
    expireDecisions(s);
    expect(f.done).toBeUndefined();
    s.jobs = [];
    expireDecisions(s);
    expect(f.done).toBe(true);
    expect(f.expired).toBe(true);
    expect(f.read).toBe(true);
    const msg = act(s, { t: "resolve", feed: f.id, choice: 0 });
    expect(msg).toMatch(/no longer available/i);
  });
  it("fails gracefully when clicking a stale headcount decision and closes covered asks", () => {
    const s = setup(252);
    const team = s.teams[0].id;
    const f = feed(s, "decision", feedMsg("Lead asks for a backend"), feedMsg("Approve?"), [
      { label: feedMsg("Approve: post the job"), action: { t: "approveHeadcount", role: "backend", team, lvl: 2 } },
      { label: feedMsg("Not now"), action: { t: "noop" } },
    ]);
    s.jobs.push({
      id: "j2",
      role: "backend",
      lvl: 2,
      sal: 3000,
      remote: "hybrid",
      lang: "",
      chan: "board",
      posted: 0,
      team,
      apps: [],
    } as never);
    const msg = act(s, { t: "resolve", feed: f.id, choice: 0 });
    expect(msg).toMatch(/no longer available.*already posted/i);
    expect(f.done).toBe(true);
    expect(f.expired).toBe(true);
  });
});
