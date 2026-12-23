// [#94] Your job says whether it's remote or on site, and where.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { act } from "../engine/actions";
import { MyJob } from "./screens/Work";

describe("[#94] remote or on site", () => {
  it("an accepted on-site job shows its city; a remote one says remote; old saves show on site where you live", () => {
    const s = newGame(9, "mad", undefined, 2001);
    s.jobOffer = { id: "j", client: "Pixel Norte", ctype: "games studio", salary: 1800, expires: s.day + 10, sideShare: 0.2, lvl: 1 };
    act(s, { t: "acceptJob" });
    expect(renderToStaticMarkup(createElement(MyJob, { s }))).toContain("On site · Madrid");
    s.employment!.remote = true;
    expect(renderToStaticMarkup(createElement(MyJob, { s }))).toContain("Remote");
    delete s.employment!.remote;
    delete s.employment!.city;
    expect(renderToStaticMarkup(createElement(MyJob, { s }))).toContain("On site · Madrid");
  });
});
