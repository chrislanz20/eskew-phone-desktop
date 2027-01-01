import { ipcRenderer, webFrame } from "electron";

// The phone site in this app, with or without the one window. A new text or an alert is a notification the page makes
// itself, and clicking one opens it on that page: with the panel closed or the window away, nobody would see it. So the
// app is told of the click. The page is given nothing new, and its own click still does its part.
//
// A second text from the same person replaces the first, by its tag. Electron then closes the first AFTER the page
// listens to the second, under the same name, and with that the second one's click is lost too: pressed, it did nothing
// (Windows, measured Jan 1, and so in 1.0.21). So each gets a tag of its own, and the one before it is closed here.

const CLICKED = "eskew:notification-click";

void webFrame.executeJavaScript(`(() => {
  const Own = window.Notification;
  if (!Own) return;
  const up = new Map(), born = Date.now();
  let n = 0;
  window.Notification = class Notification extends Own {
    constructor(...a) {
      const tag = a[1] && a[1].tag;
      if (tag) a[1] = { ...a[1], tag: tag + " " + born + "." + ++n };
      super(...a);
      if (tag) {
        const before = up.get(tag);
        up.set(tag, this);
        if (before) before.close();
        this.addEventListener("close", () => up.get(tag) === this && up.delete(tag));
      }
      this.addEventListener("click", () => window.dispatchEvent(new Event("${CLICKED}")));
    }
  };
})()`);

window.addEventListener(CLICKED, () => ipcRenderer.send(CLICKED));
