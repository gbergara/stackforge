// [#400] The game can't run here: say what does, and let the player take their game along.
import { tr, useLang } from "../i18n";
import { landingHasSave, saveToFile } from "./store";

export function OldBrowser() {
  useLang();
  return (
    <main className="stack" style={{ maxWidth: 560, margin: "12vh auto", padding: 20, gap: 14 }}>
      <h1>{tr("Your browser is too old for Stackforge")}</h1>
      <p>
        {tr("The game needs Chrome or Edge 91, Firefox 113, Safari 16.4, or anything newer. Update your browser and open this page again.")}
      </p>
      {landingHasSave() && (
        <>
          <p>
            {tr("Your saved game is safe in this browser. To play it on another one, download it here and import it there (Game menu).")}
          </p>
          <div>
            <button type="button" className="btn primary" onClick={() => void saveToFile()}>
              {tr("Download your save")}
            </button>
          </div>
        </>
      )}
    </main>
  );
}
