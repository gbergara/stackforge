// [#221] A freelancer kept on for years can look like an employee: the game says why, counts them on the Freelancer
// card, and asks a month and a week before a contract ends.
import { act, freelanceNotices, newGame } from "../testPlay";
import { describe, expect, it } from "vitest";
import { say } from "../i18n/messages";
import { atRisk, contractOf } from "./employment";

const why = ({ s, f }: ReturnType<typeof withFreelancer>) => contractOf(s, f).why.map(say).join(" ");
const withFreelancer = (years: number) => {
  const s = newGame(1, "mad");
  act(s, { t: "register", name: "Testco", form: "llc" } as never);
  s.day = 2000;
  const me = s.people[0];
  const f = { ...me, id: "f1", founder: false, name: "Ekaterina Vasilieva", cc: "RU", mode: "remote", eng: "freelance" };
  Object.assign(f, { hired: s.day - Math.round(years * 365), until: s.day + 30, track: "ic", level: 2 });
  s.people.push(f as never);
  return { s, f: s.people.find((p) => p.id === "f1")! };
};

describe("[#221] freelancers and inspections", () => {
  it("after a year the reasons say it: freelancing only for you, renewed again and again", () => {
    const long = why(withFreelancer(2));
    expect(long).toContain("renewed again and again");
    expect(long).toContain("over a year");
    expect(why(withFreelancer(0.3))).toContain("under a year");
  });
  it("a month before the end, a mail asks: renew or let it end", () => {
    const { s } = withFreelancer(0.5);
    freelanceNotices(s);
    const m = s.feed.find((x) => x.title.includes("contract ends in 30 days"));
    expect(m?.type).toBe("decision");
    expect(m?.choices?.[0].action).toMatchObject({ t: "renewFreelance", id: "f1" });
    s.day += 1;
    freelanceNotices(s); // not every day
    expect(s.feed.filter((x) => x.title.includes("contract ends in")).length).toBe(1);
  });
  it("a risky freelancer is in the at-risk list", () => {
    const { s, f } = withFreelancer(4);
    f.mode = undefined; // on site, too
    expect(atRisk(s).map((p) => p.id)).toContain("f1");
  });
});
