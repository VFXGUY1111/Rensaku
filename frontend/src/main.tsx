import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./tailwind.css";
import "./styles.css";

if (import.meta.env.PROD) {
  const editableSelector =
    'input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="textbox"]';

  document.addEventListener("contextmenu", (event) => {
    const target = event.target;

    if (!(target instanceof Element) || !target.closest(editableSelector)) {
      event.preventDefault();
    }
  });
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
