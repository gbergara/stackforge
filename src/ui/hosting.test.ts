// [#99] Hosting bills follow the kind of hosting and the year; the hosting picker compares them.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { createProduct } from "../engine/products";
import { hostingNow, hostingOf } from "../engine/ledger";
import { hostBill } from "../engine/hosting";
import { migrationOptions } from "../engine/migration";
import { HostPicker } from "./screens/Products";

const site = (s: ReturnType<typeof newGame>, host: string) => {
  const p = createProduct(s, {
    name: "Site",
    cat: "website",
    model: "ads",
    features: ["Articles"],
    stack: { backend: "php", frontend: "none", client: "none", db: "postgres", host },
  });
  p.stage = "live";
  p.users = 300;
  return p;
};
describe("[#99] hosting bills", () => {
  it("in 1997 an office server needs a leased line; shared hosting is cheap", () => {
    const s = newGame(31, "mad", undefined, 1997);
    const p = site(s, "closet");
    expect(hostingOf(p, s)).toBeGreaterThan(200);
    expect(hostingNow(s)).toBe(hostingOf(p, s));
    expect(hostBill(p, 1997, "shared").total).toBeLessThan(40);
    // after ADSL the office server gets cheap
    expect(hostBill(p, 2003, "closet").total).toBeLessThan(80);
  });
  it("cloud bills grow with traffic; Oracle adds its licence", () => {
    const big = {
      stack: { backend: "php", frontend: "none", client: "none", db: "postgres", host: "cloud" },
      users: 50000,
      cat: "website",
    } as never;
    expect(hostBill(big, 2024).total).toBeGreaterThan(hostBill({ ...(big as object), users: 300 } as never, 2024).total * 5);
    const ora = {
      stack: { backend: "php", frontend: "none", client: "none", db: "oracle", host: "vps" },
      users: 300,
      cat: "website",
    } as never;
    expect(hostBill(ora, 2010).licence).toBeGreaterThan(200);
  });
  it("the picker lists the options open that year with their bills, including shared hosting in 1997", () => {
    const s = newGame(32, "mad", undefined, 1997);
    const p = site(s, "closet");
    const opts = migrationOptions(s, p, "host");
    expect(opts.map((o) => o.v)).toContain("shared");
    expect(opts.map((o) => o.v)).not.toContain("vps");
    const html = renderToStaticMarkup(createElement(HostPicker, { s, p, opts, to: "", setTo: () => {} }));
    expect(html).toContain("Shared web hosting");
    expect(html).toContain(`€${hostBill(p, 1997, "shared").total}`);
  });
});
