import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { answerApiOnPhone } from "./api";
import { App } from "./App";
import { applySavedTheme } from "./theme";
import "../../app/palette.css";
import "../../app/controls.css";
import "./app.css";
import "./dialogs.css";

answerApiOnPhone();
applySavedTheme();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
