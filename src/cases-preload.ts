import { ipcRenderer, webFrame } from "electron";

// The case site gets NOTHING from this file: no functions, no names on its
// window. It only notices the person pressing "Phone" in the case site's own
// left menu, so the app can open the phone panel instead of leaving the page.
//
// The page behind that menu item (/phone-notes) holds the calls waiting to be
// filed. The panel's "Calls to file" button presses the same menu item for real,
// so the case site moves there its own way, with its own unsaved-work question.

const PHONE_ITEM = 'nav a[href="/phone-notes"]';
let letThrough = false;

window.addEventListener(
  "click",
  (e) => {
    if (letThrough || !e.isTrusted || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (!(e.target as Element | null)?.closest?.(PHONE_ITEM)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    ipcRenderer.send("cases:phone-item");
  },
  true
);

// Call and "Open phone app" links. Left alone, the browser first asks a page with
// unsaved typing whether it may be left, though nothing is being left. Handed to
// the app instead, after the page's own code has seen the click. It is still the
// phone site that asks "Call ...?" and dials.
window.addEventListener("click", (e) => {
  if (!e.isTrusted || e.defaultPrevented || e.button !== 0) return;
  const link = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!link) return;
  if (!/^(eskewphone|tel):/i.test(link.href)) {
    // A page with unsaved typing is asked before the app hears where the person
    // was going. Say so now, so "Leave" can take them there.
    ipcRenderer.send("cases:going-to", link.href);
    return;
  }
  e.preventDefault();
  ipcRenderer.send("cases:call-link", link.href);
});

ipcRenderer.on("cases:calls-to-file", async () => {
  if (!(await ipcRenderer.invoke("cases:may-file"))) return;
  const item = document.querySelector<HTMLAnchorElement>(PHONE_ITEM);
  if (!item) {
    ipcRenderer.send("cases:no-phone-item");
    return;
  }
  letThrough = true;
  try {
    item.click();
  } finally {
    letThrough = false;
  }
});

// The page's own alert, question and print window are boxes over the app's window. A page
// that waits unseen for somebody who signed out may not open one: the app says so. And it is
// told when the box is closed: one still open at Sign out is nobody else's to answer.
const BOX = "eskew:box", OVER = "eskew:box-over";
window.addEventListener(OVER, () => ipcRenderer.send("cases:box-over"));
window.addEventListener(BOX, (e) => {
  if (!ipcRenderer.sendSync("cases:may-box")) e.preventDefault();
});
void webFrame.executeJavaScript(`for (const name of ["alert", "confirm", "print"]) {
  const own = window[name];
  window[name] = (...a) => {
    if (!window.dispatchEvent(new Event("${BOX}", { cancelable: true }))) return name === "confirm" ? false : undefined;
    try { return own.apply(window, a); } finally { window.dispatchEvent(new Event("${OVER}")); }
  };
}`);
