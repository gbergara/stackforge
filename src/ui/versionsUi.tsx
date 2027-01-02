// [#187] Version setting (stable / latest channels) and the newer-save prompt.
import { t, tr, useLang } from "../i18n";
import { Backdrop } from "./kit";
import { dismissNewerSave, loadNewerCopy, switchToLatestBuild, useNewerSave } from "./store";
import { compareVersions, isLatestPath, setStoredChannel, siteVersions, switchChannelUrl, type Channel } from "./versions";

/** Always-visible build version in the HUD, so a reload shows right away if the build changed. */
export function AppVersion() {
  useLang();
  const v = `v${__APP_VERSION__}`;
  return (
    <span className="appver" title={tr("Version {{v}}", { v })}>
      {v}
    </span>
  );
}

/** `Version: stable vX.Y.Z / latest vA.B.C`, remembered in this browser. Hidden until a hosted page injects versions. */
export function VersionPicker() {
  useLang();
  const site = siteVersions();
  if (!site)
    return (
      <span className="verpick small">
        <span className="mute">{t("Version")}</span>
        <span>{`v${__APP_VERSION__}`}</span>
      </span>
    );
  if (!site.stable)
    return (
      <span className="verpick small">
        <span className="mute">{t("Version")}</span>
        <span>{tr("Latest {{v}} (no stable release yet)", { v: `v${site.latest}` })}</span>
      </span>
    );
  if (site.stable === site.latest)
    return (
      <span className="verpick small">
        <span className="mute">{t("Version")}</span>
        <span>{tr("Stable and latest {{v}}", { v: `v${site.latest}` })}</span>
      </span>
    );
  const active: Channel = isLatestPath(location.pathname) ? "latest" : "stable";
  const choose = (c: Channel) => {
    setStoredChannel(c);
    if (c === active) return;
    const url = switchChannelUrl(c);
    if (url) location.assign(url);
  };
  return (
    <span className="verpick small">
      <span className="mute">{t("Version")}</span>
      <span className="seg" role="group" aria-label={t("Version")}>
        <button
          type="button"
          aria-pressed={active === "stable"}
          onClick={() => choose("stable")}
          title={tr("Play the stable release {{v}}", { v: `v${site.stable}` })}
        >
          {tr("stable {{v}}", { v: `v${site.stable}` })}
        </button>
        <button
          type="button"
          aria-pressed={active === "latest"}
          onClick={() => choose("latest")}
          title={tr("Play the latest release {{v}}", { v: `v${site.latest}` })}
        >
          {tr("latest {{v}}", { v: `v${site.latest}` })}
        </button>
      </span>
    </span>
  );
}

/** [#187] A save from a newer build was found: it was left untouched; switch to latest or open a copy. */
export function NewerSaveModal() {
  useLang();
  const blocked = useNewerSave();
  if (!blocked) return null;
  const site = siteVersions(),
    canSwitch =
      !!site?.stable &&
      site.stable !== site.latest &&
      !isLatestPath(location.pathname) &&
      compareVersions(site.latest, __APP_VERSION__) > 0;
  return (
    <Backdrop close={dismissNewerSave}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="newer-save-title">
        <h2 id="newer-save-title">{t("Save from a newer version")}</h2>
        <p>
          {tr(
            "This save was written by v{{v}} and this build is v{{current}}. It was left untouched, because opening it here could overwrite it.",
            {
              v: blocked.app,
              current: __APP_VERSION__,
            },
          )}
        </p>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          {canSwitch && (
            <button type="button" className="btn primary" onClick={() => switchToLatestBuild()}>
              {tr("Switch to latest ({{v}})", { v: `v${site.latest}` })}
            </button>
          )}
          <button type="button" className={canSwitch ? "btn" : "btn primary"} onClick={() => loadNewerCopy()}>
            {t("Load a copy as a new game")}
          </button>
          <button type="button" className="btn ghost" onClick={dismissNewerSave}>
            {t("Not now")}
          </button>
        </div>
      </div>
    </Backdrop>
  );
}
