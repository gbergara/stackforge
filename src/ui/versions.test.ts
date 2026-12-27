// [#187] Release channels and save-version comparison helpers.
import { afterEach, describe, expect, it } from "vitest";
import {
  channelRedirect,
  channelUrl,
  compareVersions,
  isLatestPath,
  isNewerVersion,
  siteRoot,
  siteVersions,
  storedChannel,
} from "./versions";

const origWindow = globalThis.window,
  origLocation = globalThis.location,
  origLocalStorage = globalThis.localStorage;
function setup(site: unknown, path: string, protocol = "https:", channel?: string) {
  const store = new Map<string, string>(channel ? [["sf.channel", channel]] : []);
  const win = { __SF_VERSIONS__: site };
  const loc = { pathname: path, search: "?fresh", hash: "#overview", protocol };
  Object.defineProperty(globalThis, "window", { value: win, configurable: true });
  Object.defineProperty(globalThis, "location", { value: loc, configurable: true });
  Object.defineProperty(globalThis, "localStorage", {
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
    configurable: true,
  });
}
afterEach(() => {
  Object.defineProperty(globalThis, "window", { value: origWindow, configurable: true });
  Object.defineProperty(globalThis, "location", { value: origLocation, configurable: true });
  Object.defineProperty(globalThis, "localStorage", { value: origLocalStorage, configurable: true });
});

describe("[#187] versions and channels", () => {
  it("compares versions numerically and treats missing/unparseable saves as old", () => {
    expect(compareVersions("0.130.2", "0.130.10")).toBe(-1);
    expect(compareVersions("1.0.0", "0.9.9")).toBe(1);
    expect(compareVersions("v0.130.2", "0.130.2")).toBe(0);
    expect(isNewerVersion("0.131.0", "0.130.2")).toBe(true);
    expect(isNewerVersion("0.130.2", "0.130.2")).toBe(false);
    expect(isNewerVersion("0.130.1", "0.130.2")).toBe(false);
    expect(isNewerVersion(undefined, "0.130.2")).toBe(false);
    expect(isNewerVersion("garbage", "0.130.2")).toBe(false);
  });

  it("reads injected site versions and validates them", () => {
    setup({ stable: "0.130.2", latest: "0.131.0" }, "/stackforge/");
    expect(siteVersions()).toEqual({ stable: "0.130.2", latest: "0.131.0" });
    setup({ latest: "0.131.0" }, "/stackforge/");
    expect(siteVersions()).toEqual({ stable: null, latest: "0.131.0" });
    setup(undefined, "/stackforge/");
    expect(siteVersions()).toBeNull();
  });

  it("builds stable and latest URLs from the site root", () => {
    expect(isLatestPath("/stackforge/latest/")).toBe(true);
    expect(isLatestPath("/stackforge/latest/index.html")).toBe(true);
    expect(isLatestPath("/stackforge/")).toBe(false);
    expect(siteRoot("/stackforge/latest/index.html")).toBe("/stackforge/");
    expect(channelUrl("stable", "/stackforge/latest/", "?fresh", "#overview")).toBe("/stackforge/?fresh#overview");
    expect(channelUrl("latest", "/stackforge/", "?debug", "#team")).toBe("/stackforge/latest/?debug#team");
    expect(channelUrl("stable", "/", "", "")).toBe("/");
    expect(channelUrl("latest", "/", "", "")).toBe("/latest/");
  });

  it("only the stable root redirects a player who chose latest, and only when both versions exist", () => {
    setup({ stable: "0.130.2", latest: "0.131.0" }, "/stackforge/", "https:", "latest");
    expect(channelRedirect()).toBe("/stackforge/latest/?fresh#overview");
    expect(storedChannel()).toBe("latest");
    setup({ stable: "0.130.2", latest: "0.131.0" }, "/stackforge/latest/", "https:", "latest");
    expect(channelRedirect()).toBeNull();
    setup({ stable: "0.130.2", latest: "0.131.0" }, "/stackforge/", "https:", "stable");
    expect(channelRedirect()).toBeNull();
    setup({ stable: null, latest: "0.131.0" }, "/stackforge/", "https:", "latest");
    expect(channelRedirect()).toBeNull();
    setup({ stable: "0.131.0", latest: "0.131.0" }, "/stackforge/", "https:", "latest");
    expect(channelRedirect()).toBeNull();
    setup({ stable: "0.130.2", latest: "0.131.0" }, "/stackforge/", "file:", "latest");
    expect(channelRedirect()).toBeNull();
  });
});
