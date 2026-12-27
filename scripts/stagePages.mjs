// [#187] Stage the GitHub Pages artifact: the latest release marked stable at / and the newest build at /latest/.
// Run after `npm run build`: STABLE_TAG=v0.130.2 STABLE_HTML=/path/stable.html node scripts/stagePages.mjs
// Without a stable tag, the root serves the latest build (until a release is marked stable).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Inject both channel versions into a built single-file game (before its module script runs). */
export function injectVersions(html, versions) {
  const json = JSON.stringify(versions).replace(/</g, "\\u003c");
  if (!/<head>/i.test(html)) throw new Error("Built game has no <head> to inject the versions into");
  return html.replace(/<head>/i, `<head>\n    <script>window.__SF_VERSIONS__=${json};</script>`);
}

/** Channel switching and the save-version guard need the build to understand __SF_VERSIONS__. Older releases
 *  marked stable before #187 (e.g. v0.83.0) predate it: keep them out of `/` until a newer release is marked stable. */
export function supportsChannels(html) {
  return html.includes("__SF_VERSIONS__") || html.includes("sf.channel");
}

export function stagePages({ latestHtml, stableHtml, stable = null, latest, outDir = "dist-pages" }) {
  const usableStable = stable && stableHtml && supportsChannels(stableHtml) ? stable : null;
  if (stable && !usableStable)
    console.warn(
      `stable ${stable} predates version switching: serving the latest build (${latest}) at / until a newer release is marked stable`,
    );
  const versions = { stable: usableStable, latest };
  const root = resolve(outDir);
  mkdirSync(resolve(root, "latest"), { recursive: true });
  writeFileSync(resolve(root, "index.html"), injectVersions(usableStable ? stableHtml : latestHtml, versions));
  writeFileSync(resolve(root, "latest/index.html"), injectVersions(latestHtml, versions));
  return versions;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  const stable = (process.env.STABLE_TAG || "").replace(/^v/, "") || null;
  const latest = pkg.version;
  const latestHtml = readFileSync(resolve("dist/index.html"), "utf8");
  const stableHtml = stable ? readFileSync(resolve(process.env.STABLE_HTML || "dist/index.html"), "utf8") : latestHtml;
  const versions = stagePages({ latestHtml, stableHtml, stable, latest, outDir: process.env.PAGES_OUT || "dist-pages" });
  console.log(`staged dist-pages: stable=${versions.stable ?? "latest"} latest=${versions.latest}`);
}
