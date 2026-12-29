import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

// One self-contained HTML file in dist/, so the game can be published as a single artifact page.
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  // the release workflow sets package.json's version; the game shows it in the sidebar
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: { target: "es2020", assetsInlineLimit: 100_000_000, cssCodeSplit: false },
  // many tests play years of the game: the default 5 s fails them on a busy machine
  test: { include: ["src/**/*.test.ts"], setupFiles: ["./src/testSetup.ts"], testTimeout: 30_000 },
});
