// [#116] A former client keeps its place: living in Kraków, a Spanish client's opening is in Spain (on site there, or
// remote), never "on site · Kraków".
import { careerTick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
import { clientPlace } from "./career";
import { cityById } from "./data/offices";
import { CLIENTS } from "./data/gigs";

describe("[#116] former clients hire where they are", () => {
  it("an old save's Spanish client is placed in Spain", () => {
    const s = newGame(3, "krk", undefined, 1999);
    expect(clientPlace(s, { name: CLIENTS[0][1] }).cc).toBe("ES");
  });
  it("living in Kraków, a happy Spanish client's openings are in Spain", () => {
    const s = newGame(3, "krk", undefined, 1999);
    const name = CLIENTS[0][1];
    s.clients[name] = {
      name,
      type: CLIENTS[0][0],
      big: false,
      gigs: 3,
      paid: 3000,
      days: 30,
      onTime: 3,
      late: 0,
      latePay: 0,
      sat: 90,
      since: 0,
      last: 0,
      lastOffer: 0,
      asked: 0,
      courted: 0,
    } as never;
    s.rep = 80;
    for (let i = 0; i < 2000 && !s.jobBoard.some((o) => o.company === name); i++) {
      s.day++;
      careerTick(s);
    }
    const o = s.jobBoard.find((x) => x.company === name);
    expect(o).toBeTruthy();
    expect(cityById(o!.city!).cc).toBe("ES");
  });
});

describe("[#121] offers posted before a move stay where they were posted", () => {
  it("an old save's offer from a Spanish firm, without a city, is placed in Spain on load", async () => {
    const { serialize, deserialize } = await import("./state");
    const s = newGame(3, "krk", undefined, 1999);
    s.jobBoard = [
      {
        id: "op1",
        company: CLIENTS[0][1],
        ctype: CLIENTS[0][0],
        role: "Web designer",
        lvl: 1,
        intern: false,
        track: 1,
        techs: [],
        salary: 12000,
        need: 20,
        expires: s.day + 10,
      },
    ] as never;
    const t = deserialize(serialize(s));
    expect(cityById(t.jobBoard[0].city!).cc).toBe("ES");
  });
  it("a new offer records the city it was posted in", () => {
    const s = newGame(3, "noi", undefined, 1999);
    for (let i = 0; i < 400 && !s.jobBoard.length; i++) {
      s.day++;
      careerTick(s);
    }
    expect(s.jobBoard[0].city).toBeTruthy();
  });
});
