// [#254] Research groups technologies into subtabs to cut scrolling; only the chosen group is shown.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { TECHS } from "../engine/research";
import { TechLogo } from "./TechLogo";
import { Research } from "./screens/Research";

const view = (tab: string, group?: string) => {
  sessionStorage.setItem("sf.deep.resTab", tab);
  if (group) sessionStorage.setItem("sf.deep.resGroup", group);
  else sessionStorage.removeItem("sf.deep.resGroup");
  return renderToStaticMarkup(createElement(Research, { s: newGame(254, undefined, undefined, 2012), go: () => {} } as never));
};

describe("[#254] research technology subtabs", () => {
  it("has one subtab per technology group", () => {
    const html = view("tech", "backend");
    for (const g of ["Backend", "Frontend", "Client", "Database", "Hosting"]) expect(html).toContain(`>${g}<`);
  });

  it("only renders the selected group's technologies", () => {
    const backend = view("tech", "backend");
    expect(backend).toContain("Python · Django");
    expect(backend).not.toContain(">React<");
    expect(backend).not.toContain(">SQLite<");

    const frontend = view("tech", "frontend");
    expect(frontend).toContain(">React<");
    expect(frontend).not.toContain("Python · Django");

    const database = view("tech", "db");
    expect(database).toContain(">SQLite<");
    expect(database).not.toContain(">React<");

    const hosting = view("tech", "host");
    expect(hosting).toContain("Serverless functions");
    expect(hosting).not.toContain(">React<");
  });

  it("[#1] gives every technology a logo or a monogram", () => {
    for (const t of TECHS) {
      const html = renderToStaticMarkup(createElement(TechLogo, { id: t.id, label: t.o.short }));
      expect(html, t.id).toContain('aria-hidden="true"');
      expect(html, t.id).toMatch(/techlogo/);
      expect(html.includes("<svg") || html.includes("is-mono"), t.id).toBe(true);
    }
    const react = renderToStaticMarkup(createElement(TechLogo, { id: "frontend:react", label: "React" }));
    expect(react).toContain("#61DAFB");
    const vps = renderToStaticMarkup(createElement(TechLogo, { id: "host:vps", label: "VPS" }));
    expect(vps).toContain("VP");
    expect(vps).not.toContain("<svg");
    expect(view("tech", "backend")).toContain('class="techlogo');
  });

  it("keeps Overview separate from the technology catalogue", () => {
    const overview = view("overview");
    expect(overview).toContain("Innovation time");
    expect(overview).not.toContain(">SQLite<");
  });
});
