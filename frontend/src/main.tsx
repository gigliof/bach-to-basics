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

// StrictMode deliberately double-mounts in dev, which conflicts with Pixi.js's
// async init - Application.destroy() fires before init() resolves.
createRoot(document.getElementById("root")!).render(<App />);

// Reopen the song from the previous visit, if any
restoreLastDocument().catch(console.warn);

watchForUpdates().catch(console.warn);
