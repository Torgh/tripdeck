import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { answerApiOnPhone } from "./api";
import { App } from "./App";
import "./app.css";
import "./dialogs.css";

answerApiOnPhone();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
