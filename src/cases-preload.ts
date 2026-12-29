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

// Somebody starts typing. If the app is just then opening another page here, it
// stops, so the words are not lost under it.
window.addEventListener(
  "beforeinput",
  (e) => {
    const el = e.target as HTMLElement | null;
    if (!e.isTrusted || !el) return;
    if (el.isContentEditable || el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !/^(search|password)$/.test((el as HTMLInputElement).type))) {
      ipcRenderer.send("cases:typing");
    }
  },
  true
);

// page-watch.ts, started before the last picture is in. It lives in its own world:
// the page can not see it.
ipcRenderer.on("cases:keep-track", (_e, world: number, code: string) => {
  webFrame.executeJavaScriptInIsolatedWorld(world, [{ code }]).catch(() => undefined);
});

ipcRenderer.on("cases:calls-to-file", () => {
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
