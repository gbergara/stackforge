// [#104] Applying for a residence permit or a permit to buy: an email on applying with the date to expect an answer, an
// email with the decision, and Countries lists the application and how it went.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { act, newGame } from "../engine/index";
import { tick } from "../engine/tick";
import { residenceInfo } from "../engine/residence";
import { MoveThere } from "./screens/Countries";

describe("[#104] permit applications", () => {
  it("emails on applying and on the decision, and Countries shows applied, expected answer and the decision", () => {
    const s = newGame(11, "mad", undefined, 2015);
    s.people.find((p) => p.founder)!.cc = "US";
    s.savings = 500000;
    // a US citizen living in Spain applies to live in Germany
    const cc = "DE",
      route = residenceInfo(s, cc).routes.find((x) => !x.why)!;
    act(s, { t: "applyResidence", cc, route: route.id });
    const got = s.feed.find((f) => /received your application/.test(f.title));
    expect(got?.mail).toBe(true);
    expect(got?.from).toBe("Immigration office");
    let html = renderToStaticMarkup(createElement(MoveThere, { s, cc, m: (v: number) => String(v) }));
    expect(html).toContain("Your applications");
    expect(html).toContain("expected around");
    const pm = s.permits!.find((p) => p.kind === "stay")!;
    while (s.day <= pm.ready) tick(s);
    const dec = s.feed.find((f) => /residence permit for Germany (came through|was refused)/.test(f.title));
    expect(dec?.mail).toBe(true);
    expect(s.permitLog?.length).toBe(1);
    html = renderToStaticMarkup(createElement(MoveThere, { s, cc, m: (v: number) => String(v) }));
    expect(html).toMatch(/Granted|Refused/);
  });
});
