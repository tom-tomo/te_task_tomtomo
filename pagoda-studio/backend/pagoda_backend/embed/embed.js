// Pagoda Studio bridge for KLA6 inside the API module: downloads and new windows go to the
// parent window, which uses the native save dialog and the system browser.
(function () {
  if (window.parent === window) return;
  var send = function (msg) { window.parent.postMessage(Object.assign({ source: 'kla6' }, msg), '*'); };
  window.open = function (url) { send({ type: 'open', url: new URL(url, location.href).href }); return null; };
  App.download = function (filename, content, mime) {
    send({ type: 'download', filename: filename, content: String(content), mime: mime });
  };
})();
