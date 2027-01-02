import { act, newGame, registerNow, tick } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { deserialize, serialize, type GameState, type Person } from "../engine";
import { person } from "../engine/core";
import { confidence, launchAdvice } from "../engine/productAdvice";
import { ask } from "../engine/ask";
import { setLang } from "../i18n";
import { linkOf } from "./links";
import { Inbox } from "./screens/Inbox";
import { Products } from "./screens/Products";

const notices = (s: GameState) => s.feed.filter((f) => f.titleMsg?.key === "{{name}} is ready to launch");
const products = (s: GameState) => renderToStaticMarkup(createElement(Products, { s, go: () => {} }));

function setup() {
  const s = newGame(246, undefined, undefined, 1999);
  s.savings += 5000;
  registerNow(s, "Testco", "llc");
  s.people[0].gear.pc = "presario";
  expect(
    act(s, {
      t: "newProduct",
      name: "Tax Ledger",
      cat: "saas",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Invoicing"],
      team: "",
    }),
  ).toBe("Tax Ledger is in development.");
  const p = s.products[0];
  const finish = () => {
    for (const t of p.tasks ?? []) t.done = t.total;
    tick(s);
  };
  const finishUsefulFeature = () => {
    const fits = ask<number[]>(s, { q: "fits", id: p.id });
    const feature = p.features.find((f, i) => f.status === "todo" && fits[i] > 0);
    if (!feature) throw new Error("Missing useful backlog feature");
    act(s, { t: "pickFeature", id: p.id, feature: feature.id });
    finish();
  };
  return { s, p, finish, finishUsefulFeature };
}

function leader(s: GameState, id: string, role: Person["role"], skill: number) {
  s.people.push({
    ...s.people[0],
    id,
    role,
    name: id,
    founder: false,
    track: "mgr",
    level: 7,
    lead: skill,
    sk: [skill, skill, skill, skill],
  });
}

it("[#246] notifies once when beta work meets launch metrics, and its linked product advice launches 1.0", () => {
  const { s, p, finish, finishUsefulFeature } = setup();
  leader(s, "Market Lead", "marketer", 90);
  expect(products(s)).toContain("Keep developing: 0 of 1 MVP features");
  finish();
  expect(p.stage).toBe("beta");
  expect(notices(s)).toHaveLength(0);
  expect(products(s)).toContain("Improve market appeal before launch");

  finishUsefulFeature();
  expect(notices(s)).toHaveLength(1);
  expect(notices(s)[0]).toMatchObject({ id: p.launchReadyNotice, title: "Tax Ledger is ready to launch", mail: true });
  expect(linkOf(s, notices(s)[0])).toEqual({ l: "Open Tax Ledger", go: "products", prod: p.id, tabs: { prodtab: "now" } });
  const inbox = renderToStaticMarkup(createElement(Inbox, { s, open: 0 }));
  expect(inbox).toContain("Tax Ledger is ready to launch");
  expect(inbox).toContain("Open Tax Ledger");
  const html = products(s);
  expect(html).toContain("Market Lead recommends (confident)");
  expect(html).toContain("Launch now: shipped feature value meets market expectations");
  expect(html).toContain(">Launch quietly</button>");

  // The persisted marker also suppresses a duplicate after the original notice leaves the feed.
  const reloaded = deserialize(serialize(s));
  reloaded.feed = reloaded.feed.filter((f) => f.id !== p.launchReadyNotice);
  tick(reloaded);
  tick(reloaded);
  expect(notices(reloaded)).toHaveLength(0);
  const recommendation = launchAdvice(reloaded, reloaded.products[0]).ready;
  expect(recommendation?.next).toBe("launch");
  if (!recommendation?.play.act) throw new Error("Missing recommended launch action");
  act(reloaded, recommendation.play.act);
  expect(reloaded.products[0]).toMatchObject({ stage: "live", ver: [1, 0, 0], launchDay: reloaded.day });
  expect(products(reloaded)).not.toContain("Launch readiness");
});

it("[#246] recommends fixing bugs with the relevant executive and respects changes to eligibility", () => {
  const { s, p, finish, finishUsefulFeature } = setup();
  leader(s, "Product Lead", "pm", 90);
  leader(s, "Tech Lead", "backend", 45);
  finish();
  expect(person(s, launchAdvice(s, p).ready?.by ?? "")?.name).toBe("Product Lead");
  p.bugs = 100;
  finishUsefulFeature();
  expect(notices(s)).toHaveLength(0);
  const recommendation = launchAdvice(s, p).ready;
  expect(recommendation).toMatchObject({ next: "quality", by: "Tech Lead" });
  expect(confidence(recommendation?.skill ?? 0)).toBe("a hunch");
  expect(products(s)).toContain("Raise bug-fix priority");
  if (!recommendation?.play.act) throw new Error("Missing recommended bug-fix action");
  act(s, recommendation.play.act);
  expect(p.priorities.bugs).toBe(1);

  act(s, { t: "freeze", id: p.id, on: true });
  p.bugs = 0;
  tick(s);
  expect(notices(s)).toHaveLength(0);
  expect(products(s)).not.toContain(">Launch quietly</button>");
  act(s, { t: "launch", id: p.id });
  expect(p.stage).toBe("beta");
  act(s, { t: "freeze", id: p.id, on: false });
  tick(s);
  expect(notices(s)).toHaveLength(1);
  expect(launchAdvice(s, p).ready?.next).toBe("launch");

  setLang("es");
  try {
    expect(renderToStaticMarkup(createElement(Inbox, { s, open: 0 }))).toContain("Tax Ledger está listo para el lanzamiento");
    expect(products(s)).toContain("Lanza ya: el valor de las funciones publicadas");
  } finally {
    setLang("en");
  }
});
