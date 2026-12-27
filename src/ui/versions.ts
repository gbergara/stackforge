// [#187] Release channels (stable at /, latest at /latest/) and save-version comparison shared by the UI, the
// save guards and the deployment staging script.
export type Channel = "stable" | "latest";
export interface SiteVersions {
  /** version number of the latest release marked stable (stable/vX.Y.Z), or null until one is marked */
  stable: string | null;
  /** newest build published at /latest/ (package.json version) */
  latest: string;
}
export const CHANNEL_KEY = "sf.channel";

declare global {
  interface Window {
    /** injected into the HTML by scripts/stagePages.mjs when publishing GitHub Pages */
    __SF_VERSIONS__?: unknown;
  }
}

const SEMVER = /^\s*v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/;
export function parseVersion(v: unknown): [number, number, number] | null {
  if (typeof v !== "string") return null;
  const m = SEMVER.exec(v);
  return m ? [+m[1], +m[2], +m[3]] : null;
}
/** -1, 0 or 1; versions that don't parse count as equal so an unknown format never blocks a save. */
export function compareVersions(a: unknown, b: unknown): number {
  const pa = parseVersion(a),
    pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  return 0;
}
/** True when a save written by `saved` comes from a newer build than `current` (never overwrite it). */
export function isNewerVersion(saved: unknown, current: unknown): boolean {
  return !!parseVersion(saved) && !!parseVersion(current) && compareVersions(saved, current) > 0;
}

/** Both versions injected at publication, or null in a local/standalone build where no channels exist. */
export function siteVersions(): SiteVersions | null {
  if (typeof window === "undefined") return null;
  const raw = window.__SF_VERSIONS__ as { stable?: unknown; latest?: unknown } | null | undefined;
  if (!raw || typeof raw.latest !== "string" || !parseVersion(raw.latest)) return null;
  const stable = typeof raw.stable === "string" && parseVersion(raw.stable) ? raw.stable : null;
  return { stable, latest: raw.latest };
}
export function storedChannel(): Channel {
  try {
    return localStorage.getItem(CHANNEL_KEY) === "latest" ? "latest" : "stable";
  } catch {
    return "stable";
  }
}
export function setStoredChannel(c: Channel) {
  try {
    localStorage.setItem(CHANNEL_KEY, c);
  } catch {
    /* storage blocked: the choice lasts for this page only */
  }
}
export function isLatestPath(pathname: string): boolean {
  return /\/latest(?:\/index\.html)?\/?$/.test(pathname);
}
/** The site's root path (`/latest/` stripped, `index.html` turned into a directory). */
export function siteRoot(pathname: string): string {
  const p = pathname.replace(/\/index\.html$/, "/").replace(/\/latest\/?$/, "/");
  return p.endsWith("/") ? p : `${p}/`;
}
export function channelUrl(c: Channel, pathname: string, search = "", hash = ""): string {
  const root = siteRoot(pathname);
  return `${root}${c === "latest" ? "latest/" : ""}${search}${hash}`;
}
/** A player who chose latest landed on the stable root: send them to /latest/ before the game boots. */
export function channelRedirect(): string | null {
  const site = siteVersions();
  if (!site?.stable || site.stable === site.latest) return null;
  if (storedChannel() !== "latest") return null;
  if (typeof location === "undefined" || !/^https?:$/.test(location.protocol) || isLatestPath(location.pathname)) return null;
  if (compareVersions(site.latest, site.stable) <= 0) return null;
  return channelUrl("latest", location.pathname, location.search, location.hash);
}
export function switchChannelUrl(target: Channel): string | null {
  return typeof location === "undefined" ? null : channelUrl(target, location.pathname, location.search, location.hash);
}
