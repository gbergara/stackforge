import { act, tick } from "../testPlay";
import { afterEach, expect, it } from "vitest";
import { setLang } from "../i18n/core";
import { deserialize, newGame, serialize } from "./index";
import { activity, activityLabel } from "./activity";
import { activityW, learnTick } from "./people";
import { recKey } from "./work";
import { DOCS } from "./docs";
import type { Activity } from "./types";

afterEach(() => {
  setLang("en");
});

it("translates the founder's work after a save and language switch", () => {
  const s = newGame(7);
  act(s, { t: "setAlloc", team: "t0", alloc: [{ target: { kind: "bizdev" }, share: 1 }] });
  tick(s);
  const loaded = deserialize(serialize(s));
  const me = loaded.people.find((p) => p.founder)!;
  const study = me.activities.find((a) => a.detail?.kind === "teaching")!;
  expect(activityLabel(study)).toBe("Teaching yourself");
  setLang("es");
  expect(activityLabel(study)).toBe("Aprendiendo por tu cuenta");
  expect(DOCS.find((d) => d.id === "alloc")!.live!(loaded)).toContain("Aprendiendo por tu cuenta");
  expect(me.gains["Teaching yourself"]).toBeDefined();
  expect(study.label).toBe("Teaching yourself");
});

it("credits support by kind, even with misleading English text", () => {
  const s = newGame(7);
  const p = s.people[0];
  const a: Activity = {
    ...activity({ kind: "support", product: "Sales: Demo" }),
    target: { kind: "product", id: "p" },
    share: 1,
    label: "Marketing: Demo",
  };
  p.activities = [a];
  p.hours = 8;
  p.care = 0;
  setLang("es");
  expect(activityLabel(a)).toBe("Soporte: Sales: Demo");
  expect(activityLabel(a, true)).toBe("Soporte");
  expect(recKey(a)).toBe("Customer support");
  expect(activityW(a)).toEqual([0.15, 0, 0.15, 0.25]);
  learnTick(s);
  expect(p.care).toBeGreaterThan(0);
});

it("keeps client names literal, distinguishes delivery from account work and reads legacy labels", () => {
  const target = { kind: "contract", id: "c" } as const;
  const account = { ...activity({ kind: "account", client: "Support" }), target, share: 1 };
  const task = { ...activity({ kind: "task", context: { client: "Account management" }, task: "Design", pace: 50 }), target, share: 1 };
  setLang("es");
  expect(activityLabel(account)).toBe("Gestión de cuentas: Support");
  expect(recKey(account)).toBe("Account management");
  expect(recKey(task)).toBe("Client delivery");
  expect(activityLabel(task)).toContain("Diseño · habilidad secundaria");
  expect(activityLabel({ target, label: "Old label", share: 1 })).toBe("Old label");
});
