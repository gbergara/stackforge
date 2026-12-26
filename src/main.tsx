import { createRoot } from "react-dom/client";
import "@xyflow/react/dist/style.css";
import "./ui/styles.css";
import { App } from "./ui/App";
import { boot } from "./ui/store";
import { balanceGrids } from "./ui/balance";
import { applyTheme } from "./ui/theme";
applyTheme(); // before the first paint, so day mode never flashes dark

boot(() => {
  createRoot(document.getElementById("root")!).render(<App />);
  balanceGrids();
});
