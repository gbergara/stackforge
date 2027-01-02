import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { setLang } from "../i18n";
import { AppVersion } from "./versionsUi";

afterEach(() => setLang("en"));

describe("app version", () => {
  it("shows the running build's version visibly, with a translated tooltip", () => {
    const html = renderToStaticMarkup(createElement(AppVersion));
    expect(html).toContain(`v${__APP_VERSION__}`);
    expect(html).toContain('title="Version ');
    setLang("es");
    expect(renderToStaticMarkup(createElement(AppVersion))).toContain('title="Versión ');
  });
});
