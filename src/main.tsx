import { Suspense } from "react";
import { createRoot } from "react-dom/client";
import "@xyflow/react/dist/style.css";
import "./ui/styles.css";
import "./ui/shell.css";
import "./ui/live.css";
import { App } from "./ui/App";
import { OldBrowser } from "./ui/OldBrowser";
import { boot } from "./ui/store";
import { balanceGrids } from "./ui/balance";
import { applyTheme } from "./ui/theme";
import { channelRedirect } from "./ui/versions";
applyTheme(); // before the first paint, so day mode never flashes dark

const redirect = channelRedirect();
if (redirect) {
  // [#187] a player who chose the latest release landed on the stable root: open /latest/
  location.replace(redirect);
} else {
  boot((canPlay) => {
    createRoot(document.getElementById("root")!).render(
      canPlay ? (
        // empty for the moment it takes the rules to start again, if they stop
        <Suspense fallback={null}>
          <App />
        </Suspense>
      ) : (
        <OldBrowser />
      ),
    );
    balanceGrids();
  });
}
