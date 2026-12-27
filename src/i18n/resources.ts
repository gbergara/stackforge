// [M138] Loads every language file in ./locales for the main thread and tests. The simulation worker gets the
// current language's table from the main thread through its init/lang messages instead (#345).
import { initLang, registerLocale, type LocaleFile } from "./core";

const FILES = import.meta.glob<LocaleFile>("./locales/*.json", { eager: true, import: "default" });
for (const [p, d] of Object.entries(FILES)) registerLocale(p.replace(/^.*\/|\.json$/g, ""), d);
initLang();
