// Reported while playing: with overdue invoices from freelancing and then a job, Client work listed the invoices
// but had no way to chase them (the steps lived only on Finance). Client work → Clients and invoices now has them.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { Work } from "./screens/Work";

const mem = new Map<string, string>();
const store = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
} as Storage;
globalThis.localStorage ??= store;
globalThis.sessionStorage ??= store;
globalThis.location ??= { hash: "" } as Location;

describe("chasing a freelance invoice from Client work, while employed", () => {
  it("shows the overdue invoice with its chase steps, and a formal demand goes out", () => {
    const s = newGame(1, "mad");
    s.age0 = 25;
    s.day = 200;
    s.savings = 5000;
    s.receivables.push({
      id: "rv1",
      client: "Café Sol",
      title: "Website",
      note: "Website",
      amt: 900,
      issued: 120,
      due: 150,
      pays: 900,
      bad: false,
    } as never);
    s.employment = { client: "Acme", salary: 2000, since: 199, sideShare: 0, raiseAt: 560 } as never;
    sessionStorage.setItem("sf.deep.work", "clients");
    const html = renderToStaticMarkup(createElement(Work, { s } as never));
    expect(html).toContain("Café Sol");
    expect(html).toContain("Formal demand");
    expect(act(s, { t: "chase", id: "rv1", stage: "letter" } as never)).not.toBe("");
    expect(s.receivables[0].stage).toBe("letter");
  });
});
