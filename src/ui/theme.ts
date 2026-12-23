// [M136] Day / night mode: "auto" follows the system setting (prefers-color-scheme), or pick one. Kept in localStorage.
import { useSyncExternalStore } from "react";
export type ThemePref = "auto" | "light" | "dark";
const KEY = "sf.theme";
const subs = new Set<() => void>();
const mq = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: light)") : null;
export function themePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "auto";
  } catch {
    return "auto";
  }
}
export const resolved = (p = themePref()): "light" | "dark" => (p === "auto" ? (mq?.matches ? "light" : "dark") : p);
export function applyTheme() {
  const t = resolved();
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "light" ? "#f3f5f9" : "#0d1220");
  subs.forEach((f) => f());
}
export function setTheme(p: ThemePref) {
  try {
    localStorage.setItem(KEY, p);
  } catch {
    /* private mode */
  }
  applyTheme();
}
mq?.addEventListener?.("change", () => {
  if (themePref() === "auto") applyTheme();
});
export const useTheme = () =>
  useSyncExternalStore((f) => {
    subs.add(f);
    return () => subs.delete(f);
  }, themePref);
