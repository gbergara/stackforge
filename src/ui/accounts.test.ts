// [#118] Bank account shows your accounts: open one, it appears with its balance, transfers and what it pays.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { act } from "../engine/actions";
import { openable } from "../engine/accounts";
import { AccountsCard } from "./accountsCard";
import { lineText } from "./bankAccount";

describe("[#118] Your accounts card", () => {
  it("lists the new account, offers transfers and the choice of what it pays; the transfer shows on the statement", () => {
    const s = newGame(5, "noi", undefined, 1999);
    s.home = { ...s.home, city: "krk" };
    s.pbank = "openbank";
    s.savings = 9000;
    let html = renderToStaticMarkup(createElement(AccountsCard, { s }));
    expect(html).toContain("Open account");
    expect(html).not.toContain("What each account pays");
    const pl = openable(s).find((x) => x.cc === "PL")!;
    act(s, { t: "openAcct", bank: pl.banks[0].id, cc: "PL" });
    act(s, { t: "transfer", from: "main", to: s.paccts![0].id, amt: 2000 });
    html = renderToStaticMarkup(createElement(AccountsCard, { s }));
    expect(html).toContain(pl.banks[0].n);
    expect(html).toContain("What each account pays");
    expect(html).toContain("Living costs and the home you live in");
    expect(html).toContain("2,000");
    const line = s.ptx.find((e) => e.k === "xto")!;
    expect(lineText(s, line)).toBe(`Transfer to ${pl.banks[0].n}`);
  });
});
