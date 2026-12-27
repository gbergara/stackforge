// Languages for the UI: the core (pure, also used by the engine) plus a React hook that re-renders on a change.
import { useSyncExternalStore } from "react";
import i18next from "i18next";
import "./resources";
export * from "./core";
import { t, type Lang } from "./core";
const sub = (f: () => void) => {
  i18next.on("languageChanged", f);
  return () => i18next.off("languageChanged", f);
};
/** In a component: re-renders when the language changes. */
export function useLang() {
  const lang = useSyncExternalStore(
    sub,
    () => i18next.language as Lang,
    () => i18next.language as Lang,
  );
  return { t, lang };
}
