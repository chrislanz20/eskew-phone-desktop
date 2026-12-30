import { ipcRenderer, webFrame } from "electron";

// The phone site inside the one-window app only. A new text or an alert is a
// notification the page makes itself, and clicking one opens it on that page: with
// the panel closed or the window away, nobody would see it. So the app is told of
// the click. The page is given nothing new, and its own click still does its part.

const CLICKED = "eskew:notification-click";

void webFrame.executeJavaScript(`(() => {
  const Own = window.Notification;
  if (!Own) return;
  window.Notification = class Notification extends Own {
    constructor(...a) {
      super(...a);
      this.addEventListener("click", () => window.dispatchEvent(new Event("${CLICKED}")));
    }
  };
})()`);

window.addEventListener(CLICKED, () => ipcRenderer.send(CLICKED));
