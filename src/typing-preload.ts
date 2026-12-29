import { ipcRenderer } from "electron";

// "Is there something on this page that isn't saved?" In the phone page and every
// case page of the one-window app, from before the page's own code runs. The page can
// not see it, and it changes nothing. It notes each box the person types in, with what
// the box held before. Unsaved is any such box still on the page with other words in
// it, OR a page that itself asks before leaving, as it would in a browser: only the page
// knows about a switch. Search boxes and passwords are not work and are skipped. The
// words stay here: the app only hears how many times something was typed (and, where the
// page itself asks, pressed), so anything done after a question makes a new answer.

const boxes = new Map<HTMLElement, string>();
let times = 0;
let presses = 0;
const read = (el: HTMLElement): string => (el.isContentEditable ? el.innerText : (el as HTMLInputElement).value ?? "");

function box(t: EventTarget | undefined): HTMLElement | null {
  const n = t as Node | null;
  let el = (n?.nodeType === 1 ? n : n?.parentElement) as HTMLElement | null;
  if (!el) return null;
  if (el.isContentEditable) {
    while (el.parentElement?.isContentEditable) el = el.parentElement;
    return el;
  }
  if (el.tagName === "TEXTAREA") return el;
  const plain = el.tagName === "INPUT" && /^(text|email|tel|url|number|)$/.test((el as HTMLInputElement).type) && el.getAttribute("role") !== "combobox";
  return plain ? el : null;
}

const note = (e: Event): void => {
  if (!e.isTrusted) return;
  times++;
  const el = e.type === "beforeinput" ? box(e.composedPath()[0]) : null;
  if (el && !boxes.has(el)) boxes.set(el, read(el));
};
window.addEventListener("beforeinput", note, true);
window.addEventListener("input", note, true); // lists, ticks and dates have only this one
for (const what of ["click", "pointerup", "drop"]) window.addEventListener(what, (e) => e.isTrusted && presses++, true);

ipcRenderer.on("typing:look", (_e, answerTo: string) => {
  let typed = false;
  for (const [el, before] of boxes) {
    if (!el.isConnected) boxes.delete(el);
    else if (read(el).trim() !== "" && read(el) !== before) typed = true;
  }
  // The browser's own kind of event: a page may answer by words alone (a live call does).
  const leaving = document.createEvent("BeforeUnloadEvent");
  leaving.initEvent("beforeunload", false, true);
  window.dispatchEvent(leaving);
  const asks = leaving.defaultPrevented || leaving.returnValue !== "";
  ipcRenderer.send(answerTo, typed || asks ? `${performance.timeOrigin} ${times}${asks ? ` ${presses}` : ""}` : "");
});
