// [#271] Collection history grouped per customer with actors, outcomes and next actions, translated.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame, type GameState } from "../engine";
import { registerNow } from "../engine/incorporation";
import { collectionsPolicy } from "../engine/collectionsPolicy";
import { setLang } from "../i18n";
import { CollectionHistoryByCustomer } from "./CollectionHistory";

const mem = new Map<string, string>();
const store = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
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

function setup(seed = 271): GameState {
  const s = newGame(seed, "mad", "Co", 2012);
  s.savings += 2000;
  registerNow(s, "Co", "llc");
  s.cash = 50_000;
  act(s, { t: "bank" });
  s.day = 100;
  return s;
}
function invoice(s: GameState, id: string, client: string, amt: number, due: number) {
  s.clients[client] ??= {
    cc: "ES",
    city: "mad",
    name: client,
    type: "shop",
    big: false,
    gigs: 1,
    paid: 0,
    days: 1,
    onTime: 0,
    late: 0,
    latePay: 0,
    sat: 60,
    since: 0,
    last: 0,
    lastOffer: 0,
    asked: -999,
    courted: -1,
  };
  s.receivables.push({
    id,
    client,
    title: `Job ${id}`,
    amt,
    issued: 50,
    due,
    pays: 1e9,
    bad: false,
    note: "note",
  });
  return s.receivables.at(-1)!;
}
afterEach(() => setLang("en"));

describe("[#271] collection history grouped by customer UI", () => {
  it("groups steps per customer, names who did them and offers the next action", () => {
    const s = setup();
    collectionsPolicy(s).enabled = false;
    const inv = invoice(s, "i1", "Acme", 400, 80);
    act(s, { t: "remindInvoice", id: inv.id });
    expect(act(s, { t: "chase", id: inv.id, stage: "letter" })).toMatch(/Formal demand/);
    const html = renderToStaticMarkup(createElement(CollectionHistoryByCustomer, { s }));
    for (const text of [
      "Collection history by customer",
      "Acme",
      "Reminder",
      "Formal demand (burofax)",
      "You",
      "Sent",
      "Overdue",
      "Next action for",
      "Remind",
      "Burofax",
      "Court",
      "Agency",
      "data-collection-history-by-customer",
    ])
      expect(html, text).toContain(text);
    setLang("es");
    const es = renderToStaticMarkup(createElement(CollectionHistoryByCustomer, { s }));
    expect(es).toContain("Historial de cobros por cliente");
    expect(es).toContain("Vencida");
    expect(es).toContain("Recordatorio");
  });
});
