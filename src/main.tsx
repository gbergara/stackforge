import { createRoot } from "react-dom/client";
import "./ui/styles.css";
import { App } from "./ui/App";
import { boot } from "./ui/store";
import { balanceGrids } from "./ui/balance";

boot(() => { createRoot(document.getElementById("root")!).render(<App />); balanceGrids(); });
