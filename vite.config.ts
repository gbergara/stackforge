import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { compactLocale } from "./src/i18n/hash";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

// [#363] Ship each locale with hashed keys and without identity entries; the source files keep their English keys.
const locales = (): Plugin => ({
  name: "compact-locales",
  enforce: "pre",
  apply: "build",
  load(id) {
    if (!/[\\/]src[\\/]i18n[\\/]locales[\\/][^/\\]+\.json$/.test(id)) return null;
    return JSON.stringify(compactLocale(JSON.parse(readFileSync(id, "utf8")) as Record<string, unknown>));
  },
});

// [#321] The rules on the Dzygar kernel, inside the page. Without them the game can be tested, but not built.
const dzygar = (): Plugin => {
  const id = "\0virtual:dzygar",
    web = fileURLToPath(new URL("./dzygar/game/target/web/", import.meta.url)),
    wasm = `${web}stackforge_game.wasm`;
  let building = false;
  return {
    name: "dzygar",
    configResolved: (c) => {
      building = c.command === "build";
    },
    resolveId: (name) => (name === "virtual:dzygar" ? id : null),
    load(name) {
      if (name !== id) return null;
      if (!existsSync(wasm)) {
        if (building) this.error("The game's rules aren't built: npm run build:rules (it needs Rust, https://rustup.rs)");
        return 'export const packed = ""; export const loadDzygar = () => Promise.reject(new Error("not built"));';
      }
      const packed = gzipSync(readFileSync(wasm), { level: 9 }).toString("base64");
      return `export { loadDzygar } from ${JSON.stringify(`${web}dzygar.mjs`)}; export const packed = ${JSON.stringify(packed)};`;
    },
  };
};

// One self-contained HTML file in dist/, so the game can be published as a single artifact page.
export default defineConfig({
  plugins: [locales(), react(), dzygar(), viteSingleFile()],
  // the release workflow sets package.json's version; the game shows it in the sidebar
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: { target: "es2020", assetsInlineLimit: 100_000_000, cssCodeSplit: false },
  // many tests play years of the game: the default 5 s fails them on a busy machine
  test: { include: ["src/**/*.test.ts"], setupFiles: ["./src/testSetup.ts"], testTimeout: 180_000 },
});
