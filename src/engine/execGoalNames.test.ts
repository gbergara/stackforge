import { proposals, planFor } from "../testPlay";
// [#316] Quarterly plan goals must name the product they measure, not say "the main product".
import { plain } from "../i18n/messages";
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
import { registerNow } from "./incorporation";
import { createProduct } from "./products";
import { makePerson } from "./hiring";

const STACK = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };

describe("[#316] plan goals name their product", () => {
  it("names the product in the rating goal and in the PM hiring step", () => {
    const s = newGame(316, "mad", "Names", 2012);
    s.savings += 2000;
    registerNow(s, "Names", "llc");
    s.cash = 500_000;
    const a = createProduct(s, { name: "Atlas", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never);
    a.stage = "live";
    a.users = 3000;
    a.rating = 3.1;
    a.bugs = 0;
    const b = createProduct(s, { name: "Bolt", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never);
    b.stage = "live";
    b.users = 500;
    b.rating = 4.5;
    b.bugs = 0;
    const cto = makePerson(s, { name: "Cti O", cc: "ES", sk: [60, 40, 40, 60], techs: ["PHP"], trait: "Calm" }, "backend", 5000);
    Object.assign(cto, { track: "mgr", level: 7, lead: 80 });
    s.people.push(cto);
    const rating = proposals(s).find((o) => o.kind === "rating" && o.seat === "CTO");
    expect(plain(rating?.title)).toContain("Atlas");
    expect(plain(rating?.title)).toContain("3.1");
    expect(plain(rating?.title)).toContain("3.3");
    expect(plain(rating?.title)).not.toContain("main product");
    expect(plain(rating?.why)).toContain("Atlas");
    const pms = planFor(s, { id: "x", who: "y", seat: "CTO", title: "", why: "", kind: "pms", base: 0, target: 1, dir: 1 } as never);
    expect(plain(pms.find((x) => x.key === "job:pm:0")?.why)).toContain("Atlas");
  });
});
