import { createRoot } from "react-dom/client";
import "./fonts/fonts.css";
import "./index.css";
import App from "./App";
import { UI_FONT } from "./utils/uiFont";
import { restoreLastDocument } from "./store/useAppStore";
import { watchForUpdates } from "./utils/appUpdate";

// The text on the keys and notes is drawn once, on a canvas, so the font has to
// be there first; without a network the app starts all the same.
await Promise.race([
  document.fonts.load(`16px ${UI_FONT}`).catch(() => []),
  new Promise((done) => setTimeout(done, 1500)),
]);

// A part of the app that didn't arrive (the page was reloaded halfway, or a new
// version replaced it): start again, but not over and over
window.addEventListener("vite:preloadError", (e) => {
  try {
    const last = Number(sessionStorage.getItem("b2b-reloaded"));
    if (Date.now() - last < 30_000) return;
    sessionStorage.setItem("b2b-reloaded", String(Date.now()));
  } catch {
    return; // can't tell if it has just been done
  }
  e.preventDefault();
  window.location.reload();
});

// StrictMode deliberately double-mounts in dev, which conflicts with Pixi.js's
// async init - Application.destroy() fires before init() resolves.
createRoot(document.getElementById("root")!).render(<App />);

// Reopen the song from the previous visit, if any
restoreLastDocument().catch(console.warn);

watchForUpdates().catch(console.warn);
