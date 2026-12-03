import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App";
// Self-hosted (bundled + cached offline): Alexandria for the interface,
// Aref Ruqaa — the everyday Egyptian handwriting style — for notebook titles.
// static weights, not the variable font: on Windows the variable version
// shows lighter patches where letter strokes overlap
import "@fontsource/alexandria/arabic-400.css";
import "@fontsource/alexandria/arabic-500.css";
import "@fontsource/alexandria/arabic-600.css";
import "@fontsource/alexandria/latin-400.css";
import "@fontsource/alexandria/latin-500.css";
import "@fontsource/alexandria/latin-600.css";
import "@fontsource/alexandria/arabic-700.css";
import "@fontsource/alexandria/latin-700.css";
import "@fontsource/aref-ruqaa/arabic-400.css";
import "@fontsource/aref-ruqaa/arabic-700.css";
import "@fontsource/aref-ruqaa/latin-700.css";
import "./styles.css";

// self-hosted fonts for the canvas (works offline)
(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH =
  import.meta.env.BASE_URL;

registerSW({ immediate: true });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
