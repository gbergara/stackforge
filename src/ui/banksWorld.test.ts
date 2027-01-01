// [#91] Banks beyond Spain: each country's real banks by year, mergers move your account, and where there's no list the
// high-street bank has a local name. The account header uses the bank's colour.
import { act, newGame } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { banking } from "../engine/banks";
import { BANK_COLOR } from "../engine/data/banks";
import { BankHead } from "./bankAccount";

const myBank = (s: ReturnType<typeof newGame>) => banking(s).mine;
const banksNow = (s: ReturnType<typeof newGame>) => banking(s).personal;

describe("[#91] banks in every country", () => {
  it("a German game banks with a real German bank, shown in its colour", () => {
    const s = newGame(3, "ber", undefined, 2000);
    expect(myBank(s).n).toBe("Deutsche Bank");
    expect(banksNow(s).map((b) => b.n)).toEqual(expect.arrayContaining(["Sparkasse", "Commerzbank", "Dresdner Bank", "comdirect"]));
    expect(renderToStaticMarkup(createElement(BankHead, { s }))).toContain(BANK_COLOR.deutsche);
  });
  it("mergers and renames move your account: Crédit Lyonnais becomes LCL in 2005", () => {
    const s = newGame(4, "par", undefined, 2003);
    expect(act(s, { t: "pickBank", who: "me", id: "credlyon" } as never)).toContain("Crédit Lyonnais");
    expect(myBank(s).n).toBe("Crédit Lyonnais");
    s.day += 3 * 365;
    expect(myBank(s).n).toBe("LCL");
  });
  it("Dresdner Bank isn't on offer after 2009, Monzo not before 2017", () => {
    const de = newGame(5, "ber", undefined, 2012);
    expect(banksNow(de).some((b) => b.id === "dresdner")).toBe(false);
    const gb = newGame(6, "lon", undefined, 2010);
    expect(banksNow(gb).some((b) => b.id === "monzo")).toBe(false);
  });
  it("a country without a list gets a high-street bank with a local name", () => {
    const s = newGame(7, "beg", undefined, 2005);
    expect(myBank(s).id).toBe("local");
    expect(myBank(s).n).not.toBe("A high-street bank");
  });
});
