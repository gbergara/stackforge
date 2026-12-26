import { t, useLang, setLang, LANGS, tx } from "../i18n";
import { useTheme, setTheme, type ThemePref } from "./theme";

/** [M133] Language: a flag for each, in the sidebar and the game menu. */
export function LangPicker() {
  const { lang } = useLang();
  return (
    <span className="langpick" role="group" aria-label={t("Language")}>
      {LANGS.map((l) => (
        <button key={l.id} className="linkbtn" aria-pressed={lang === l.id} title={l.name} onClick={() => setLang(l.id)}>
          <span aria-hidden="true">{l.flag}</span> {tx(l.name)}
        </button>
      ))}
    </span>
  );
}
/** [M136] Day / night / follow the system: three icon buttons, each with a name for screen readers. */
export function ThemePicker() {
  const cur = useTheme();
  const opts: [ThemePref, string, string][] = [
    ["auto", "◐", t("Automatic (follows your system)")],
    ["light", "☀", t("Day mode")],
    ["dark", "☾", t("Night mode")],
  ];
  return (
    <div className="seg themepick" role="group" aria-label={t("Theme")}>
      {opts.map(([v, ic, l]) => (
        <button key={v} aria-pressed={cur === v} aria-label={l} title={l} onClick={() => setTheme(v)}>
          <span aria-hidden="true">{ic}</span>
        </button>
      ))}
    </div>
  );
}
