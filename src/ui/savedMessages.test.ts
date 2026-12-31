import { act, allocateDay, feed, macroTick, newGame, sublet, workloadShares } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it } from "vitest";
import { deserialize, serialize } from "../engine";
import { mailCat } from "../engine/core";
import { displayFeed } from "../engine/feedText";
import { setLang } from "../i18n/core";
import { feedMsg, renderMessage } from "../i18n/messages";
import { Inbox } from "./screens/Inbox";
import { Mail } from "./screens/Mail";

afterEach(() => {
  setLang("en");
});

it("renders saved news and decisions in either language without rewriting the save", () => {
  setLang("en");
  const s = newGame(7);
  const event = feed(s, "decision", feedMsg("Your bank refused a payment"), feedMsg("Annual pay review {{v0}}", { v0: 1996 }), [
    { label: feedMsg("Approve"), action: { t: "noop" } },
  ]);
  setLang("es");
  const loaded = deserialize(serialize(s));
  const before = serialize(loaded);
  const mail = () => renderToStaticMarkup(createElement(Mail, { s: loaded }));
  const inbox = renderToStaticMarkup(createElement(Inbox, { s: loaded, open: 1 }));
  expect(inbox).toContain("Enero de 1996");
  for (const html of [inbox, mail()]) {
    expect(html).toContain("Tu banco rechazó un pago");
    expect(html).toContain("Revisión salarial anual 1996");
    expect(html).toContain("Aprobar");
  }
  expect(mailCat(displayFeed(event))).toBe("Money");
  expect(serialize(loaded)).toEqual(before);
  setLang("en");
  expect(mail()).toContain("Annual pay review 1996");
  act(loaded, { t: "resolve", feed: event.id, choice: 0 });
  expect(loaded.feed.find((f) => f.id === event.id)?.done).toBe(true);
});

it("retains nested translation keys from Spanish and leaves legacy strings intact", () => {
  setLang("es");
  const s = newGame(7);
  const item = feed(
    s,
    "",
    feedMsg("Your {{w}} account is now with {{n}}", {
      w: feedMsg("personal"),
      n: "Test Bank",
    }),
    "literal text",
  );
  const old = feed(s, "", "Legacy title", "Legacy body");
  setLang("en");
  const loaded = deserialize(serialize(s)).feed.map(displayFeed);
  expect(loaded.find((f) => f.id === item.id)?.title).toBe("Your personal account is now with Test Bank");
  expect(loaded.find((f) => f.id === old.id)).toMatchObject({ title: "Legacy title", text: "Legacy body" });
});

it("keeps a follow-up when an offer expires before the language switch", async () => {
  const s = newGame(7);
  const event = feed(s, "decision", feedMsg("Your bank"), feedMsg("Annual pay review {{v0}}", { v0: 1996 }), [
    { label: feedMsg("Approve"), action: { t: "letOffice", id: "office", who: "Tenant", rent: 100, years: 1 } },
  ]);
  s.offices = [
    {
      id: "office",
      city: "noi",
      kind: "office",
      name: "Ours",
      m2: 100,
      desks: 10,
      cond: 70,
      own: true,
      rent: 0,
      value: 1,
      deposit: 0,
      since: 0,
      loan: null,
    },
  ];
  sublet(s, "office", "Tenant", 2, 100, 12, "shared", false);
  setLang("es");
  expect(displayFeed(event).text).toBe("Revisión salarial anual 1996 — Oferta rechazada: Tenant se ha quedado con los puestos libres.");
});

it("replays dated headlines in the selected language after reload", async () => {
  const s = newGame(7);
  s.start = new Date(1999, 0, 1, 12).toISOString();
  macroTick(s);
  expect(s.feed[0].title).toBe("The euro is born");
  setLang("es");
  const news = displayFeed(deserialize(serialize(s)).feed[0]);
  expect(news.title).toBe("Nace el euro");
  expect(news.text).toContain("Los precios siguen en pesetas");
});

it("[#370] shows finished research and a team's split in the language chosen later", async () => {
  const { techOf } = await import("../engine/research");
  const { tx } = await import("../i18n/core");
  const s = newGame(7);
  s.start = "2012-01-08T12:00:00";
  const me = s.people[0];
  Object.assign(me, { hours: 8, rd: true, sk: [80, 20, 20, 20] });
  s.research = { prog: { "client:android": techOf("client:android")!.cost }, done: [], cur: "client:android", auto: false };
  allocateDay(s);
  const team = { id: "t1", name: "Web", color: "#fff", members: [me.id], alloc: [{ target: { kind: "bizdev" as const }, share: 0 }] };
  s.teams = [team];
  workloadShares(s, team);
  const why = (team.alloc[0] as { why?: string }).why;
  expect(why).toBe("finding clients");
  setLang("es");
  const news = displayFeed(deserialize(serialize(s)).feed[0]);
  expect(news.title).toContain("Android");
  expect(news.text).toContain("Productos que la necesitan: Aplicación móvil");
  expect(news.text).not.toMatch(/What you get|Nothing queued|Good:|None of your/);
  expect(tx(why)).toBe("buscando clientes");
  expect(tx("40% keeps the deadline")).toBe("el 40% mantiene el plazo");
  expect(tx("features · the move · bugs")).toBe("funciones · la mudanza · errores");
});

it("[#402] the rules answer in the player's language", () => {
  const s = newGame(7);
  s.people.push({ ...structuredClone(s.people[0]), id: "e1", name: "Ana Ruiz", founder: false, role: "backend", eng: "employee" });
  s.teams[0].members.push("e1");
  setLang("es");
  expect(act(s, { t: "myName", v: "Leo" })).toBe("Eres Leo.");
  expect(act(s, { t: "letGo", id: "e1" })).toBe("Ana se ha ido.");
  // a client's answer has its values already in it
  expect(renderMessage({ key: "“We can give you 5 more days, not more.”" })).toBe("«Podemos darte 5 días más, no más.»");
});
