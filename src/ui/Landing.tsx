import { tr, tx } from "../i18n";
// [M137] The first screen on a first visit: the title, New game (your name and where you grow up) or load a save.
import { useEffect, useState } from "react";
import { t } from "../i18n";
import {
  importText,
  startNew,
  leaveLanding,
  landingHasSave,
  savedGames,
  openSaved,
  loadProblem,
  deleteSaved,
  newerSaveBlocked,
  useGame,
} from "./store";
import { VersionPicker } from "./versionsUi";
import { siteVersions } from "./versions";
import { onDbReady } from "./idb";
import { PlacePicker, placeOfCity } from "./place";
import { cityById, HOME_CITY } from "../engine/data/offices";
import { START_YEAR } from "../engine/state";
import roomDay from "./art/room-day.webp";
import roomNight from "./art/room-night.webp";
import { resolved, useTheme } from "./theme";

export function Landing({ pickers }: { pickers: React.ReactNode }) {
  const [step, setStep] = useState<"home" | "new">("home"),
    [name, setName] = useState(""),
    [city, setCity] = useState(HOME_CITY),
    [err, setErr] = useState("");
  const c = cityById(city),
    g = useGame(),
    theme = useTheme();
  const [saves, setSaves] = useState<Awaited<ReturnType<typeof savedGames>> | null>(null),
    [del, setDel] = useState("");
  // biome-ignore lint/correctness/useExhaustiveDependencies: reload the list of saves when another game is loaded or started
  useEffect(() => {
    let alive = true;
    const load = () => {
      void savedGames().then((rows) => {
        if (alive) setSaves(rows);
      });
    };
    load();
    // [#322] a blocked IndexedDB upgrade can finish after the title screen appeared: refresh recovered saves in place
    const off = onDbReady(load);
    return () => {
      alive = false;
      off();
    };
  }, [g.gameId]);
  const has = landingHasSave(),
    cur = g.company?.name ?? g.people.find((p) => p.founder)?.name ?? t("Freelancer");
  const when = (day: number) => {
    const d = new Date(+new Date(g.start) + day * 864e5);
    return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  };
  return (
    <main className="landing" style={{ "--room": `url(${resolved(theme) === "light" ? roomDay : roomNight})` } as React.CSSProperties}>
      <div className="landtop">{pickers}</div>
      <div className="landcard" role="region" aria-labelledby="landh">
        <h1 id="landh">{tr("Stackforge")}</h1>
        <p className="landtag">{t("Start a software company in {{y}} and make it the biggest in the world.", { y: START_YEAR })}</p>
        {step === "home" ? (
          <div className="stack" style={{ gap: 10 }}>
            {has && (
              <button className="btn primary big" onClick={leaveLanding}>
                {t("Continue")}: {cur} · {when(g.day)}
              </button>
            )}
            <button className={"btn big" + (has ? "" : " primary")} onClick={() => setStep("new")}>
              {t("New game")}
            </button>
            <label className="btn big" style={{ cursor: "pointer" }}>
              {t("Load a saved game")}
              <input
                type="file"
                accept=".json,.txt,application/json"
                className="sr-only"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f && !(await importText(await f.text())) && !newerSaveBlocked()) setErr(t("That file isn't a Stackforge save."));
                }}
              />
            </label>
            {err && (
              <p className="bad small" role="alert">
                {err}
              </p>
            )}
            {saves && saves.length > 0 && (
              <section className="landsaves" aria-labelledby="landsv">
                <h2 id="landsv" className="small">
                  {t("Your saved games")}
                </h2>
                <ul>
                  {saves.map((r) => (
                    <li key={r.id} className="row between small">
                      <span>
                        <b>{r.who ?? r.name}</b>
                        {r.who && <> · {r.name === "Freelancer" ? t("Freelancer") : r.name}</>}{" "}
                        <span className="mute">
                          · {r.yr ? `${r.yr} · ` : ""}
                          {t("day {{n}}", { n: r.day })}
                          {r.at
                            ? ` · ${t("saved")} ${new Date(r.at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`
                            : ""}
                        </span>
                      </span>
                      <span className="row" style={{ gap: 6 }}>
                        <button
                          className="btn sm"
                          onClick={() =>
                            void openSaved(r.id).then((ok) => {
                              if (!ok && !newerSaveBlocked()) setErr(loadProblem());
                            })
                          }
                          aria-label={`${t("Load")} ${tx(r.name)}`}
                        >
                          {t("Load")}
                        </button>
                        <button
                          className={"btn sm" + (del === r.id ? " danger" : " ghost")}
                          onClick={() => {
                            if (del === r.id) {
                              setDel("");
                              void deleteSaved(r.id).then(() => savedGames().then(setSaves));
                            } else setDel(r.id);
                          }}
                          onBlur={() => setDel((d) => (d === r.id ? "" : d))}
                          aria-label={
                            del === r.id ? t("Click again to delete {{n}} for good", { n: r.name }) : `${t("Delete")} ${tx(r.name)}`
                          }
                        >
                          {del === r.id ? t("Sure? Delete") : t("Delete")}
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <p className="tiny mute">
              {t("Your game saves itself in this browser. You can also keep a copy in a file from the game menu.")}
            </p>
          </div>
        ) : (
          <form
            className="stack"
            style={{ gap: 14 }}
            onSubmit={(e) => {
              e.preventDefault();
              void startNew(city, name.trim() || undefined);
            }}
          >
            <label className="stack" style={{ gap: 4 }}>
              <span className="small">{t("Your name")}</span>
              <input
                ref={(el) => el?.focus({ preventScroll: true }) /* you chose New game: the first field takes focus */}
                value={name}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("Your name")}
                autoComplete="off"
              />
            </label>
            <div className="stack" style={{ gap: 4 }}>
              <span className="small" id="landplace">
                {t("Where you grow up")}
              </span>
              <div role="group" aria-labelledby="landplace">
                <PlacePicker all={false} value={placeOfCity(city)} onChange={(p) => p.city && setCity(p.city)} />
              </div>
              <span className="tiny mute">
                {t(
                  "{{city}}: salaries and prices about {{p}}% of Spain's. Holidays, taxes, banks and your first offices are local; money is shown in euros.",
                  { city: c.l, p: Math.round(c.pay * 100) },
                )}
              </span>
            </div>
            <p className="small mute">
              {t("January {{y}}. You've just finished school, with no computer and no money. First find a way to earn some.", {
                y: START_YEAR,
              })}
            </p>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn" onClick={() => setStep("home")}>
                {t("Back")}
              </button>
              <button type="submit" className="btn primary big" style={{ flex: 1 }}>
                {t("Start")}
              </button>
            </div>
          </form>
        )}
      </div>
      <footer className="landfoot small mute">
        {siteVersions()?.stable && siteVersions()?.stable !== siteVersions()?.latest ? (
          <VersionPicker />
        ) : (
          <a href={`https://github.com/gbergara/stackforge/releases/tag/v${__APP_VERSION__}`} target="_blank" rel="noopener noreferrer">
            {t("Version {{v}}", { v: __APP_VERSION__ })}
          </a>
        )}
        {" · "}
        <a href="https://github.com/gbergara/stackforge/releases" target="_blank" rel="noopener noreferrer">
          {t("What's new")}
        </a>
        {" · "}
        <a href="https://github.com/gbergara/stackforge/issues" target="_blank" rel="noopener noreferrer">
          {t("Report a bug")}
        </a>
      </footer>
    </main>
  );
}
