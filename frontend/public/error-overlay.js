// T3-3: Only show detailed stack traces in development (localhost).
// Production displays a user-friendly message without file paths.
var isDev = location.hostname === "localhost" || location.hostname === "127.0.0.1";
window.onerror = function (msg, src, line, col, err) {
  var el = document.getElementById("error-overlay");
  el.style.display = "block";
  el.textContent = isDev
    ? "JS ERROR:\n" +
      msg +
      "\n\nFile: " +
      src +
      ":" +
      line +
      "\n\n" +
      (err && err.stack ? err.stack : "")
    : "Something went wrong. Please reload the page.";
};
window.addEventListener("unhandledrejection", function (e) {
  var el = document.getElementById("error-overlay");
  el.style.display = "block";
  if (isDev) {
    el.textContent =
      (el.textContent || "") +
      "\n\nUNHANDLED PROMISE:\n" +
      (e.reason && e.reason.stack ? e.reason.stack : String(e.reason));
  } else if (!el.textContent) {
    el.textContent = "Something went wrong. Please reload the page.";
  }
});
