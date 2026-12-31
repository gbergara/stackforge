// [#89] Clients and employers are named for the country you live and work in, in its language.
import { careerTick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
import { makeOffer } from "./contracts";

import { localFirms } from "./localNames";
import { BIG_CLIENTS, CLIENTS } from "./data/gigs";

const offers = (s: ReturnType<typeof newGame>, n = 40) => {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const o = makeOffer(s, i % 4 ? "gig" : "project");
    if (o) {
      out.push(o.client);
      s.offers.push(o);
    }
  }
  return out;
};
describe("[#89] local names", () => {
  it("in Bucharest, new clients have Romanian names", () => {
    const s = newGame(11, "buh", undefined, 2005);
    const ro = new Set([...localFirms("RO").small, ...localFirms("RO").big].map((x) => x[1]));
    const got = offers(s);
    expect(got.length).toBeGreaterThan(10);
    expect(got.every((n) => ro.has(n))).toBe(true);
    expect(got.some((n) => /Brutăria|Cabinet|Primăria|Banca|Asigurări|Librăria|Florăria|Agenția|Clinica|Hotel/.test(n))).toBe(true);
  });
  it("in Bucharest, local job openings come from Romanian employers", () => {
    const s = newGame(12, "buh", undefined, 2005);
    const ro = new Set([...localFirms("RO").big, ...localFirms("RO").emp].map((x) => x[1]));
    for (let w = 0; w < 30; w++) {
      s.day = w * 7 + 3;
      careerTick(s);
    }
    const local = s.jobBoard.filter((o) => !o.remote || !o.city);
    expect(local.length).toBeGreaterThan(0);
    expect(local.every((o) => ro.has(o.company) || Object.keys(s.clients).includes(o.company))).toBe(true);
  });
  it("Spain keeps its original clients", () => {
    const s = newGame(13, "bcn", undefined, 2005);
    const es = new Set([...CLIENTS, ...BIG_CLIENTS].map((x) => x[1]));
    expect(offers(s, 10).some((n) => es.has(n) || /Forn|Café|Botiga|Advocats|Arquitectes|Gestoria|Hotel|Consulting/.test(n))).toBe(true);
  });
  it("each language has its own words and the local legal suffix; lists are stable", () => {
    expect(localFirms("DE").emp[0][1]).toMatch(/GmbH$/);
    expect(localFirms("US").big.some(([t, n]) => t === "city council" && n.startsWith("City of "))).toBe(true);
    expect(
      localFirms("PL").big.some(([, n]) => n.includes("Warszawa") || n.includes("Kraków") || n.includes("Gdańsk") || n.includes("Wrocław")),
    ).toBe(true);
    expect(localFirms("RO")).toEqual(localFirms("RO"));
    expect(new Set(localFirms("FR").small.map((x) => x[1])).size).toBe(localFirms("FR").small.length);
  });
});
