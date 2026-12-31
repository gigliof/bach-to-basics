// Anti-flash + boot theme: apply the saved theme to <html> BEFORE first
// paint, mirroring getInitialTheme() in the app exactly (localStorage
// "b2b-theme", else light: new users always start on the light theme).
// React sets the same value on mount, so there's no conflict - this just
// makes the cold-load window (before the JS bundle parses) show the right
// background instead of a white flash. Wrapped in try/catch so a blocked
// localStorage (private mode) can never break boot.
(function () {
  try {
    var t = localStorage.getItem("b2b-theme");
    document.documentElement.dataset.theme = t === "dark" ? "dark" : "light";
  } catch (e) {
    document.documentElement.dataset.theme = "light";
  }
})();
