// [#100] The CV says where each job was: the employer's city and country, remote or on site.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { upgrade } from "../engine/state";
import { CV } from "./screens/Work";

describe("[#100] CV locations", () => {
  it("a job taken in Kraków, on site, shows there on the CV", () => {
    const s = newGame(7, "noi", undefined, 2005);
    s.jobOffer = {
      id: "j",
      client: "Acme",
      ctype: "insurer",
      salary: 2500,
      expires: s.day + 10,
      sideShare: 0.2,
      lvl: 1,
      city: "krk",
    } as never;
    act(s, { t: "acceptJob" });
    const j = s.cv[s.cv.length - 1];
    expect(j.city).toBe(s.employment!.city);
    expect(j.remote).toBe(false);
    const html = renderToStaticMarkup(createElement(CV, { s }));
    expect(html).toContain("on site");
  });
  it("an older save's current job gets its place on load", () => {
    const s = newGame(7, "noi", undefined, 2005);
    s.jobOffer = { id: "j", client: "Acme", ctype: "insurer", salary: 2500, expires: s.day + 10, sideShare: 0.2, lvl: 1 } as never;
    act(s, { t: "acceptJob" });
    delete s.cv[0].city;
    delete s.cv[0].remote;
    const t = upgrade(JSON.parse(JSON.stringify(s)));
    expect(t.cv[0].city).toBe(s.employment!.city);
  });
});
