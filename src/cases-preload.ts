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

// "Cases didn't load" is the app's own page, and only there is this. A link would stop a load that is already on its
// way, even a link the app refuses (measured on Windows), so Try again is not a link.
if (location.protocol === "file:") {
  window.addEventListener("eskew:try", (e) => {
    if (ipcRenderer.sendSync("cases:try", (e as CustomEvent).detail === true)) e.preventDefault();
  });
}

// The page's own alert and question are drawn by the app, which can take them away at Sign out
// (one-shell.ts pageAsks). Its print window is still the browser's: a page that waits unseen for
// somebody who signed out may not open one, and the app is told when it is closed.
const ALERT = "eskew:alert", ASK = "eskew:ask", BOX = "eskew:box", OVER = "eskew:box-over", MIC_OVER = "eskew:mic-over";
for (const name of [ALERT, ASK]) {
  window.addEventListener(name, (e) => {
    if (!ipcRenderer.sendSync("cases:asks", name === ASK, String((e as CustomEvent).detail))) e.preventDefault();
  });
}
window.addEventListener(OVER, () => ipcRenderer.send("cases:box-over"));
window.addEventListener(MIC_OVER, () => ipcRenderer.sendSync("cases:mic-over"));
window.addEventListener(BOX, (e) => {
  if (!ipcRenderer.sendSync("cases:may-box")) e.preventDefault();
});
void webFrame.executeJavaScript(`{
  const says = (name, a) => window.dispatchEvent(new CustomEvent(name, { cancelable: true, detail: a.length ? String(a[0]) : "" }));
  const print = window.print;
  window.alert = (...a) => void says("${ALERT}", a);
  window.confirm = (...a) => says("${ASK}", a);
  window.print = () => {
    if (!says("${BOX}", [])) return;
    try { print.call(window); } finally { says("${OVER}", []); }
  };
  // The app knows when it gives this page the microphone. The page says when all of it is let go: every
  // track it got, and every copy of one, was stopped. Until then the app takes it for recording.
  const held = new WeakSet(), Track = MediaStreamTrack.prototype, stop = Track.stop, get = MediaDevices.prototype.getUserMedia;
  let open = 0;
  const over = () => { if (!--open) says("${MIC_OVER}", []); };
  const hold = (got) => { for (const t of got.getTracks ? got.getTracks() : [got]) { held.add(t); open++; } return got; };
  MediaDevices.prototype.getUserMedia = async function (...a) {
    open++;
    try { return hold(await get.apply(this, a)); } finally { over(); }
  };
  Track.stop = function () { stop.call(this); if (held.delete(this)) over(); };
  for (const of of [Track, MediaStream.prototype]) { const clone = of.clone; of.clone = function () { return hold(clone.call(this)); }; }
  for (const old of ["getUserMedia", "webkitGetUserMedia"]) if (old in Navigator.prototype) Navigator.prototype[old] = function (what, yes, no) { this.mediaDevices.getUserMedia(what).then(yes, no); };
}`);
