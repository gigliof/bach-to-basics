import { useAppStore } from "../../store/useAppStore";
import { appFile } from "../../utils/site";

/** The demo piece bundled with the app (public domain; see NOTICE) */
const DEMO_URL = appFile("demo.musicxml");
const DEMO_NAME = "Minuet in G major, BWV Anh. 114.musicxml";

/** Open the bundled demo piece through the normal import */
export async function openDemo(onImport: (file: File) => void) {
  try {
    const res = await fetch(DEMO_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    useAppStore.getState().setAppMode("practice");
    onImport(new File([blob], DEMO_NAME, { type: "application/vnd.recordare.musicxml+xml" }));
  } catch {
    useAppStore.setState({ loadError: "Couldn't open the demo piece. Check your connection." });
  }
}
